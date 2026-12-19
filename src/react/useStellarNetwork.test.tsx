// @vitest-environment happy-dom
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Horizon, Networks, rpc } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';
import { getNetwork } from '../network';
import { StellarProvider, useStellarContext, useStellarNetwork } from './index';
import type { StellarContextValue, StellarProviderProps, UseStellarNetworkResult } from './index';

function createWrapper(props: Omit<StellarProviderProps, 'children'> = {}) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <StellarProvider {...props}>{children}</StellarProvider>;
  };
}

function useNetworkAndContext() {
  return {
    network: useStellarNetwork(),
    context: useStellarContext(),
  };
}

interface ProbeSnapshot {
  network: UseStellarNetworkResult;
  context: StellarContextValue;
}

function Probe({ onValue }: { onValue: (value: ProbeSnapshot) => void }) {
  const network = useStellarNetwork();
  const context = useStellarContext();
  onValue({ network, context });
  return null;
}

describe('useStellarNetwork', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('throws a clear developer error outside StellarProvider', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useStellarNetwork())).toThrow(
      /useStellarContext must be used within a <StellarProvider>/,
    );
    expect(() => renderHook(() => useStellarContext())).toThrow(/StellarProvider/);
    consoleError.mockRestore();
  });

  it('exposes the default testnet configuration and available networks', () => {
    const { result } = renderHook(useNetworkAndContext, { wrapper: createWrapper() });

    expect(result.current.network.network).toBe('testnet');
    expect(result.current.network.config).toEqual(getNetwork('testnet'));
    expect([...result.current.network.availableNetworks]).toEqual([
      'mainnet',
      'testnet',
      'futurenet',
    ]);
    expect(result.current.network.walletNetwork).toBeNull();
    expect(result.current.network.isNetworkMismatch).toBe(false);
    expect(result.current.network.walletNetworkError).toBeNull();
    expect(result.current.context.horizonServer).toBeInstanceOf(Horizon.Server);
    expect(result.current.context.sorobanServer).toBeInstanceOf(rpc.Server);
    expect(result.current.context.horizonServer.serverURL.origin).toBe(
      'https://horizon-testnet.stellar.org',
    );
    expect(result.current.context.sorobanServer.serverURL.origin).toBe(
      'https://soroban-testnet.stellar.org',
    );
  });

  it('updates network config and both server instances atomically on setNetwork()', () => {
    const onNetworkChange = vi.fn();
    const { result } = renderHook(useNetworkAndContext, {
      wrapper: createWrapper({ onNetworkChange }),
    });

    const initialHorizon = result.current.context.horizonServer;
    const initialSoroban = result.current.context.sorobanServer;

    act(() => {
      result.current.network.setNetwork('mainnet');
    });

    expect(result.current.network.network).toBe('mainnet');
    expect(result.current.network.config).toEqual(getNetwork('mainnet'));
    expect(result.current.context.network).toBe('mainnet');
    expect(result.current.context.config).toEqual(getNetwork('mainnet'));
    expect(result.current.context.horizonServer).not.toBe(initialHorizon);
    expect(result.current.context.sorobanServer).not.toBe(initialSoroban);
    expect(result.current.context.horizonServer.serverURL.origin).toBe(
      'https://horizon.stellar.org',
    );
    expect(result.current.context.sorobanServer.serverURL.origin).toBe(
      'https://mainnet.sorobanrpc.com',
    );
    expect(onNetworkChange).toHaveBeenCalledTimes(1);
    expect(onNetworkChange).toHaveBeenCalledWith('mainnet', getNetwork('mainnet'));
  });

  it('supports custom endpoint overrides and allows explicit local HTTP endpoints', () => {
    const overrides = {
      testnet: {
        url: 'https://horizon-testnet.internal.example',
        rpcUrl: 'https://rpc-testnet.internal.example',
      },
      futurenet: {
        url: 'http://localhost:8000',
        rpcUrl: 'http://localhost:8001',
        allowHttp: true,
      },
      mainnet: {
        url: 'http://insecure-horizon.internal.example',
      },
    };
    const { result } = renderHook(useNetworkAndContext, {
      wrapper: createWrapper({ defaultNetwork: 'testnet', networkOverrides: overrides }),
    });

    expect(result.current.network.config).toEqual(getNetwork('testnet', overrides.testnet));
    expect(result.current.context.horizonServer.serverURL.origin).toBe(
      'https://horizon-testnet.internal.example',
    );
    expect(result.current.context.sorobanServer.serverURL.origin).toBe(
      'https://rpc-testnet.internal.example',
    );

    act(() => {
      result.current.network.setNetwork('futurenet');
    });
    expect(result.current.network.network).toBe('futurenet');
    expect(result.current.network.config.url).toBe('http://localhost:8000');
    expect(result.current.context.horizonServer.serverURL.origin).toBe('http://localhost:8000');
    expect(result.current.context.sorobanServer.serverURL.origin).toBe('http://localhost:8001');

    const futurenetHorizon = result.current.context.horizonServer;
    const futurenetSoroban = result.current.context.sorobanServer;
    let caught: unknown;
    try {
      act(() => {
        result.current.network.setNetwork('mainnet');
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(StellarKitError);
    expect((caught as StellarKitError).code).toBe(StellarErrorCode.UNKNOWN_ERROR);
    expect((caught as Error).message).toMatch(/HTTPS/);
    expect(result.current.network.network).toBe('futurenet');
    expect(result.current.context.horizonServer).toBe(futurenetHorizon);
    expect(result.current.context.sorobanServer).toBe(futurenetSoroban);
  });

  it('detects wallet mismatch from diverging passphrases and matches canonical names', async () => {
    const wallet = {
      getNetwork: vi.fn().mockResolvedValue({
        network: 'PUBLIC',
        networkPassphrase: Networks.PUBLIC,
      }),
    };
    const { result } = renderHook(() => useStellarNetwork(), {
      wrapper: createWrapper({ defaultNetwork: 'testnet', activeWallet: wallet }),
    });

    await waitFor(() => {
      expect(result.current.walletNetwork).toBe(Networks.PUBLIC);
    });
    expect(result.current.isNetworkMismatch).toBe(true);

    wallet.getNetwork.mockResolvedValue({ network: 'TESTNET' });
    act(() => {
      result.current.refreshWalletNetwork();
    });
    await waitFor(() => {
      expect(result.current.walletNetwork).toBe(Networks.TESTNET);
    });
    expect(result.current.isNetworkMismatch).toBe(false);
  });

  it('treats custom wallet passphrases that differ from the dApp network as a mismatch', async () => {
    const wallet = {
      getNetwork: vi.fn().mockResolvedValue('Standalone Network ; February 2017'),
    };
    const { result } = renderHook(() => useStellarNetwork(), {
      wrapper: createWrapper({ activeWallet: wallet }),
    });

    await waitFor(() => {
      expect(result.current.walletNetwork).toBe('Standalone Network ; February 2017');
    });
    expect(result.current.isNetworkMismatch).toBe(true);
  });

  it('re-checks the wallet network when the dApp network changes', async () => {
    const wallet = {
      getNetwork: vi.fn().mockResolvedValue(Networks.TESTNET),
    };
    const { result } = renderHook(() => useStellarNetwork(), {
      wrapper: createWrapper({ activeWallet: wallet }),
    });
    await waitFor(() => {
      expect(result.current.walletNetwork).toBe(Networks.TESTNET);
    });
    expect(result.current.isNetworkMismatch).toBe(false);

    wallet.getNetwork.mockResolvedValue(Networks.PUBLIC);
    act(() => {
      result.current.setNetwork('mainnet');
    });

    await waitFor(() => {
      expect(wallet.getNetwork).toHaveBeenCalledTimes(2);
      expect(result.current.walletNetwork).toBe(Networks.PUBLIC);
    });
    expect(result.current.isNetworkMismatch).toBe(false);

    wallet.getNetwork.mockResolvedValue(Networks.PUBLIC);
    act(() => {
      result.current.setNetwork('testnet');
    });
    await waitFor(() => {
      expect(wallet.getNetwork).toHaveBeenCalledTimes(3);
      expect(result.current.walletNetwork).toBe(Networks.PUBLIC);
    });
    expect(result.current.isNetworkMismatch).toBe(true);
  });

  it('re-checks the wallet network when the active wallet changes', async () => {
    const walletA = {
      getNetwork: vi.fn().mockResolvedValue({ networkPassphrase: Networks.TESTNET }),
    };
    const walletB = {
      getNetwork: vi.fn().mockResolvedValue({ networkPassphrase: Networks.PUBLIC }),
    };
    const { result } = renderHook(useNetworkAndContext, {
      wrapper: createWrapper({ activeWallet: walletA }),
    });
    await waitFor(() => {
      expect(result.current.network.walletNetwork).toBe(Networks.TESTNET);
    });

    act(() => {
      result.current.context.setActiveWallet(walletB);
    });
    await waitFor(() => {
      expect(result.current.network.walletNetwork).toBe(Networks.PUBLIC);
    });
    expect(result.current.network.isNetworkMismatch).toBe(true);
    expect(walletA.getNetwork).toHaveBeenCalledTimes(1);
    expect(walletB.getNetwork).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.context.setActiveWallet(null);
    });
    expect(result.current.network.walletNetwork).toBeNull();
    expect(result.current.network.isNetworkMismatch).toBe(false);
  });

  it('re-checks when provider network and active wallet props update', async () => {
    const walletA = {
      getNetwork: vi.fn().mockResolvedValue(Networks.TESTNET),
    };
    const walletB = {
      getNetwork: vi.fn().mockResolvedValue(Networks.PUBLIC),
    };
    let latest: ProbeSnapshot | undefined;
    const onValue = (value: ProbeSnapshot) => {
      latest = value;
    };
    const { rerender } = render(
      <StellarProvider network="testnet" activeWallet={walletA}>
        <Probe onValue={onValue} />
      </StellarProvider>,
    );
    await waitFor(() => {
      expect(latest?.network.walletNetwork).toBe(Networks.TESTNET);
    });

    rerender(
      <StellarProvider network="futurenet" activeWallet={walletB}>
        <Probe onValue={onValue} />
      </StellarProvider>,
    );
    await waitFor(() => {
      expect(latest?.network.network).toBe('futurenet');
      expect(latest?.network.walletNetwork).toBe(Networks.PUBLIC);
    });
    expect(latest?.network.isNetworkMismatch).toBe(true);
    expect(walletB.getNetwork).toHaveBeenCalled();
  });

  it('supports an explicit walletNetwork prop without querying the adapter', async () => {
    const wallet = {
      getNetwork: vi.fn().mockResolvedValue(Networks.TESTNET),
    };
    let latest: ProbeSnapshot | undefined;
    const onValue = (value: ProbeSnapshot) => {
      latest = value;
    };
    const { rerender } = render(
      <StellarProvider activeWallet={wallet} walletNetwork="mainnet">
        <Probe onValue={onValue} />
      </StellarProvider>,
    );

    await waitFor(() => {
      expect(latest?.network.walletNetwork).toBe(Networks.PUBLIC);
    });
    expect(latest?.network.isNetworkMismatch).toBe(true);
    expect(wallet.getNetwork).not.toHaveBeenCalled();

    rerender(
      <StellarProvider activeWallet={wallet} walletNetwork="testnet">
        <Probe onValue={onValue} />
      </StellarProvider>,
    );
    await waitFor(() => {
      expect(latest?.network.walletNetwork).toBe(Networks.TESTNET);
    });
    expect(latest?.network.isNetworkMismatch).toBe(false);

    rerender(
      <StellarProvider activeWallet={wallet} walletNetwork={null}>
        <Probe onValue={onValue} />
      </StellarProvider>,
    );
    await waitFor(() => {
      expect(latest?.network.walletNetwork).toBeNull();
    });
    expect(latest?.network.isNetworkMismatch).toBe(false);
  });

  it('supports a custom wallet network resolver', async () => {
    const wallet = {
      getNetwork: vi.fn().mockResolvedValue(Networks.TESTNET),
    };
    const getWalletNetwork = vi.fn().mockResolvedValue({
      networkDetails: { networkPassphrase: Networks.PUBLIC },
    });
    const { result } = renderHook(() => useStellarNetwork(), {
      wrapper: createWrapper({ activeWallet: wallet, getWalletNetwork }),
    });

    await waitFor(() => {
      expect(result.current.walletNetwork).toBe(Networks.PUBLIC);
    });
    expect(getWalletNetwork).toHaveBeenCalledWith(wallet);
    expect(wallet.getNetwork).not.toHaveBeenCalled();
    expect(result.current.isNetworkMismatch).toBe(true);
  });

  it('maps wallet network errors to StellarKitError without crashing', async () => {
    const rejectedWallet = {
      getNetwork: vi.fn().mockRejectedValue(new Error('User rejected network access')),
    };
    const first = renderHook(() => useStellarNetwork(), {
      wrapper: createWrapper({ activeWallet: rejectedWallet }),
    });
    await waitFor(() => {
      expect(first.result.current.walletNetworkError).toBeInstanceOf(StellarKitError);
    });
    expect(first.result.current.walletNetworkError?.code).toBe(StellarErrorCode.USER_REJECTED);
    expect(first.result.current.walletNetwork).toBeNull();
    expect(first.result.current.isNetworkMismatch).toBe(false);
    first.unmount();

    const errorPayloadWallet = {
      getNetwork: vi.fn().mockResolvedValue({
        error: 'Freighter extension is not installed',
      }),
    };
    const second = renderHook(() => useStellarNetwork(), {
      wrapper: createWrapper({ activeWallet: errorPayloadWallet }),
    });
    await waitFor(() => {
      expect(second.result.current.walletNetworkError).toBeInstanceOf(StellarKitError);
    });
    expect(second.result.current.walletNetworkError?.code).toBe(
      StellarErrorCode.WALLET_NOT_INSTALLED,
    );

    const customResolver = vi.fn().mockRejectedValue({ error: 'HostError: budget exceeded' });
    const third = renderHook(() => useStellarNetwork(), {
      wrapper: createWrapper({ activeWallet: rejectedWallet, getWalletNetwork: customResolver }),
    });
    await waitFor(() => {
      expect(third.result.current.walletNetworkError).toBeInstanceOf(StellarKitError);
    });
    expect(third.result.current.walletNetworkError?.code).toBe(StellarErrorCode.RESOURCE_EXHAUSTED);
  });

  it('ignores stale wallet responses after wallet switches or unmount', async () => {
    let resolveFirst!: (value: string) => void;
    let resolveUnmounted!: (value: string) => void;
    const slowWallet = {
      getNetwork: vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveFirst = resolve;
          }),
      ),
    };
    const fastWallet = {
      getNetwork: vi.fn().mockResolvedValue(Networks.TESTNET),
    };
    const { result, unmount } = renderHook(useNetworkAndContext, {
      wrapper: createWrapper({ activeWallet: slowWallet }),
    });

    act(() => {
      result.current.context.setActiveWallet(fastWallet);
    });
    await waitFor(() => {
      expect(result.current.network.walletNetwork).toBe(Networks.TESTNET);
    });

    await act(async () => {
      resolveFirst(Networks.PUBLIC);
      await Promise.resolve();
    });
    expect(result.current.network.walletNetwork).toBe(Networks.TESTNET);
    expect(result.current.network.isNetworkMismatch).toBe(false);

    const lateWallet = {
      getNetwork: vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveUnmounted = resolve;
          }),
      ),
    };
    act(() => {
      result.current.context.setActiveWallet(lateWallet);
    });
    unmount();
    await act(async () => {
      resolveUnmounted(Networks.PUBLIC);
      await Promise.resolve();
    });
  });

  it('keeps wallet state null for adapters without network detection', async () => {
    const legacyAdapter = {
      connect: vi.fn(),
      getPublicKey: vi.fn(),
      signTransaction: vi.fn(),
      isConnected: vi.fn(),
    };
    const { result } = renderHook(() => useStellarNetwork(), {
      wrapper: createWrapper({ activeWallet: legacyAdapter }),
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.walletNetwork).toBeNull();
    expect(result.current.isNetworkMismatch).toBe(false);
    expect(result.current.walletNetworkError).toBeNull();
  });

  it('returns a stable memoized hook value until dependencies change', async () => {
    const { result, rerender } = renderHook(() => useStellarNetwork(), {
      wrapper: createWrapper(),
    });
    const initialValue: UseStellarNetworkResult = result.current;
    rerender();
    expect(result.current).toBe(initialValue);
  });
});
