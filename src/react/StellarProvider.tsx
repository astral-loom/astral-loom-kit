import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Horizon, rpc } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';
import { NetworkName, createSorobanServer, switchNetwork } from '../network';
import type { WalletAdapter } from '../wallets';

/**
 * Structural interface compatible with WalletManager implementations and WalletAdapters.
 */
export interface WalletManagerLike {
  connect?: () => Promise<string>;
  disconnect?: () => Promise<void> | void;
  getPublicKey?: () => Promise<string | null>;
  getActiveAdapter?: () => WalletAdapter | null;
  subscribe?: (listener: (event: unknown) => void) => () => void;
  onNetworkChange?: (network: NetworkName) => void;
}

export interface StellarContextValue {
  network: NetworkName;
  setNetwork: (network: NetworkName) => void;
  horizonServer: Horizon.Server;
  sorobanServer: rpc.Server;
  walletManager: WalletManagerLike | null;
}

export interface StellarProviderProps {
  /** Initial or controlled Stellar network. Defaults to `'testnet'`. */
  network?: NetworkName;
  /** Optional custom Horizon server URL override. */
  horizonUrl?: string;
  /** Optional custom Soroban RPC URL override. */
  rpcUrl?: string;
  /** Opt in to plain HTTP endpoints for local development. */
  allowHttp?: boolean;
  /** Optional WalletManager instance to share across the component tree. */
  walletManager?: WalletManagerLike | null;
  /** Optional callback invoked whenever the active network changes. */
  onNetworkChange?: (network: NetworkName) => void;
  /** Optional listener attached to `walletManager.subscribe` if supported. */
  onWalletEvent?: (event: unknown) => void;
  children?: ReactNode;
}

export const StellarContext = createContext<StellarContextValue | null>(null);
StellarContext.displayName = 'StellarContext';

/**
 * React Context provider sharing `network`, `horizonServer`, `sorobanServer`,
 * and `walletManager` across a dApp component tree.
 */
export function StellarProvider({
  network: initialNetwork = 'testnet',
  horizonUrl,
  rpcUrl,
  allowHttp = false,
  walletManager = null,
  onNetworkChange,
  onWalletEvent,
  children,
}: StellarProviderProps): ReactElement {
  const [network, setNetworkState] = useState<NetworkName>(initialNetwork);

  useEffect(() => {
    setNetworkState(initialNetwork);
  }, [initialNetwork]);

  const setNetwork = useCallback(
    (nextNetwork: NetworkName) => {
      setNetworkState(nextNetwork);
      walletManager?.onNetworkChange?.(nextNetwork);
      onNetworkChange?.(nextNetwork);
    },
    [walletManager, onNetworkChange],
  );

  useEffect(() => {
    if (!walletManager?.subscribe || !onWalletEvent) {
      return undefined;
    }
    const unsubscribe = walletManager.subscribe(onWalletEvent);
    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, [walletManager, onWalletEvent]);

  const horizonServer = useMemo(
    () => switchNetwork(network, horizonUrl, allowHttp),
    [network, horizonUrl, allowHttp],
  );

  const sorobanServer = useMemo(
    () => createSorobanServer(network, rpcUrl, allowHttp),
    [network, rpcUrl, allowHttp],
  );

  const contextValue = useMemo<StellarContextValue>(
    () => ({
      network,
      setNetwork,
      horizonServer,
      sorobanServer,
      walletManager,
    }),
    [network, setNetwork, horizonServer, sorobanServer, walletManager],
  );

  return createElement(StellarContext.Provider, { value: contextValue }, children);
}

/**
 * Returns the active Stellar context (`network`, `setNetwork`, `horizonServer`,
 * `sorobanServer`, `walletManager`). Must be called within `<StellarProvider />`.
 */
export function useStellarContext(): StellarContextValue {
  const context = useContext(StellarContext);
  if (!context) {
    throw new StellarKitError(
      StellarErrorCode.UNKNOWN_ERROR,
      'useStellarContext must be used within a <StellarProvider>.',
    );
  }
  return context;
}
