import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import type { ReactNode } from 'react';
import type { Horizon, rpc } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import type { NetworkConfig, NetworkName, NetworkOverrides } from '../network';
import type { WalletAdapter } from '../wallets';
import {
  AVAILABLE_NETWORKS,
  createNetworkSnapshot,
  normalizeWalletNetwork,
  resolveWalletNetwork,
} from './network';
import type {
  NetworkOverridesMap,
  NetworkSnapshot,
  WalletNetworkResolver,
  WalletNetworkSource,
} from './network';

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
  config: NetworkConfig;
  horizonServer: Horizon.Server;
  sorobanServer: rpc.Server;
  setNetwork: (network: NetworkName) => void;
  availableNetworks: readonly NetworkName[];
  activeWallet: WalletNetworkSource | null;
  setActiveWallet: (wallet: WalletNetworkSource | null) => void;
  walletNetwork: string | null;
  walletNetworkError: StellarKitError | null;
  isNetworkMismatch: boolean;
  refreshWalletNetwork: () => void;
  walletManager: WalletManagerLike | null;
}

export interface StellarProviderProps {
  children?: ReactNode;
  /** Active dApp network. Can be used as the initial network or updated externally. */
  network?: NetworkName;
  /** Initial network when `network` is not provided. Defaults to `testnet`. */
  defaultNetwork?: NetworkName;
  /** Optional custom Horizon server URL override. */
  horizonUrl?: string;
  /** Optional custom Soroban RPC URL override. */
  rpcUrl?: string;
  /** Opt in to plain HTTP endpoints for local development. */
  allowHttp?: boolean;
  /** Called after `setNetwork()` successfully switches the dApp network. */
  onNetworkChange?: (network: NetworkName, config: NetworkConfig) => void;
  /** Per-network custom Horizon and Soroban RPC endpoints. */
  networkOverrides?: NetworkOverridesMap;
  /** Wallet adapter used to detect the wallet's selected network. */
  activeWallet?: WalletNetworkSource | null;
  /** Alias for `activeWallet`. */
  wallet?: WalletNetworkSource | null;
  /**
   * Explicit wallet network name or passphrase. When provided (including
   * `null`), adapter network detection is skipped.
   */
  walletNetwork?: string | null;
  /** Custom resolver for wallets that do not expose a network method. */
  getWalletNetwork?: WalletNetworkResolver;
  /** Optional WalletManager instance to share across the component tree. */
  walletManager?: WalletManagerLike | null;
  /** Optional listener attached to `walletManager.subscribe` if supported. */
  onWalletEvent?: (event: unknown) => void;
}

interface WalletNetworkState {
  network: string | null;
  error: StellarKitError | null;
}

interface DirectNetworkOverrides {
  horizonUrl?: string;
  rpcUrl?: string;
  allowHttp?: boolean;
}

const EMPTY_WALLET_NETWORK_STATE: WalletNetworkState = { network: null, error: null };

function resolveSnapshot(
  network: NetworkName,
  networkOverrides: NetworkOverridesMap | undefined,
  direct: DirectNetworkOverrides,
): NetworkSnapshot {
  const hasDirect =
    direct.horizonUrl !== undefined ||
    direct.rpcUrl !== undefined ||
    direct.allowHttp !== undefined;
  if (!hasDirect) {
    return createNetworkSnapshot(network, networkOverrides);
  }
  const override: NetworkOverrides = { ...networkOverrides?.[network] };
  if (direct.horizonUrl !== undefined) override.url = direct.horizonUrl;
  if (direct.rpcUrl !== undefined) override.rpcUrl = direct.rpcUrl;
  if (direct.allowHttp !== undefined) override.allowHttp = direct.allowHttp;
  return createNetworkSnapshot(network, { ...networkOverrides, [network]: override });
}

export const StellarContext = createContext<StellarContextValue | null>(null);
StellarContext.displayName = 'StellarContext';

export function StellarProvider({
  children,
  network,
  defaultNetwork = 'testnet',
  horizonUrl,
  rpcUrl,
  allowHttp,
  onNetworkChange,
  networkOverrides,
  activeWallet,
  wallet,
  walletNetwork: explicitWalletNetwork,
  getWalletNetwork,
  walletManager = null,
  onWalletEvent,
}: StellarProviderProps): ReactElement {
  const initialNetwork = network ?? defaultNetwork;
  const overridesRef = useRef(networkOverrides);
  overridesRef.current = networkOverrides;
  const directRef = useRef<DirectNetworkOverrides>({});
  const directOverrides: DirectNetworkOverrides = {};
  if (horizonUrl !== undefined) directOverrides.horizonUrl = horizonUrl;
  if (rpcUrl !== undefined) directOverrides.rpcUrl = rpcUrl;
  if (allowHttp !== undefined) directOverrides.allowHttp = allowHttp;
  directRef.current = directOverrides;
  const onNetworkChangeRef = useRef(onNetworkChange);
  onNetworkChangeRef.current = onNetworkChange;
  const getWalletNetworkRef = useRef(getWalletNetwork);
  getWalletNetworkRef.current = getWalletNetwork;
  const walletManagerRef = useRef(walletManager);
  walletManagerRef.current = walletManager;

  const [snapshot, setSnapshot] = useState<NetworkSnapshot>(() =>
    resolveSnapshot(initialNetwork, networkOverrides, directRef.current),
  );
  const lastNetworkPropRef = useRef(network);
  useEffect(() => {
    if (network === undefined || lastNetworkPropRef.current === network) {
      return;
    }
    lastNetworkPropRef.current = network;
    setSnapshot(resolveSnapshot(network, overridesRef.current, directRef.current));
  }, [network]);

  const setNetwork = useCallback((nextNetwork: NetworkName) => {
    const nextSnapshot = resolveSnapshot(nextNetwork, overridesRef.current, directRef.current);
    lastNetworkPropRef.current = nextNetwork;
    setSnapshot(nextSnapshot);
    walletManagerRef.current?.onNetworkChange?.(nextSnapshot.network);
    onNetworkChangeRef.current?.(nextSnapshot.network, nextSnapshot.config);
  }, []);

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

  const walletProp = activeWallet !== undefined ? activeWallet : wallet;
  const hasWalletProp = activeWallet !== undefined || wallet !== undefined;
  const [activeWalletState, setActiveWalletState] = useState<WalletNetworkSource | null>(
    walletProp ?? null,
  );
  const lastWalletPropRef = useRef(walletProp);
  useEffect(() => {
    if (!hasWalletProp || lastWalletPropRef.current === walletProp) {
      return;
    }
    lastWalletPropRef.current = walletProp;
    setActiveWalletState(walletProp ?? null);
  }, [hasWalletProp, walletProp]);

  const setActiveWallet = useCallback((nextWallet: WalletNetworkSource | null) => {
    lastWalletPropRef.current = nextWallet;
    setActiveWalletState(nextWallet);
  }, []);

  const [walletNetworkState, setWalletNetworkState] = useState<WalletNetworkState>(
    EMPTY_WALLET_NETWORK_STATE,
  );
  const [refreshVersion, setRefreshVersion] = useState(0);
  const refreshWalletNetwork = useCallback(() => {
    setRefreshVersion((version) => version + 1);
  }, []);

  const hasExplicitWalletNetwork = explicitWalletNetwork !== undefined;
  useEffect(() => {
    let cancelled = false;
    const resetState = () => {
      setWalletNetworkState((current) =>
        current.network === null && current.error === null ? current : EMPTY_WALLET_NETWORK_STATE,
      );
    };

    if (hasExplicitWalletNetwork) {
      let normalized: string | null = null;
      let mappedError: StellarKitError | null = null;
      try {
        normalized = normalizeWalletNetwork(explicitWalletNetwork);
      } catch (error) {
        mappedError = mapStellarError(error);
      }
      setWalletNetworkState({ network: normalized, error: mappedError });
      return;
    }

    if (!activeWalletState) {
      resetState();
      return;
    }

    resetState();
    const walletToCheck = activeWalletState;
    const resolver = getWalletNetworkRef.current;
    void (async () => {
      try {
        const walletNetwork = await resolveWalletNetwork(walletToCheck, resolver);
        if (!cancelled) {
          setWalletNetworkState({ network: walletNetwork, error: null });
        }
      } catch (error) {
        if (!cancelled) {
          setWalletNetworkState({
            network: null,
            error: mapStellarError(error),
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    activeWalletState,
    explicitWalletNetwork,
    hasExplicitWalletNetwork,
    refreshVersion,
    snapshot.config.networkPassphrase,
    snapshot.network,
  ]);

  const walletNetwork = walletNetworkState.network;
  const isNetworkMismatch =
    walletNetwork !== null && walletNetwork !== snapshot.config.networkPassphrase;

  const contextValue = useMemo<StellarContextValue>(
    () => ({
      network: snapshot.network,
      config: snapshot.config,
      horizonServer: snapshot.horizonServer,
      sorobanServer: snapshot.sorobanServer,
      setNetwork,
      availableNetworks: AVAILABLE_NETWORKS,
      activeWallet: activeWalletState,
      setActiveWallet,
      walletNetwork,
      walletNetworkError: walletNetworkState.error,
      isNetworkMismatch,
      refreshWalletNetwork,
      walletManager,
    }),
    [
      snapshot,
      setNetwork,
      activeWalletState,
      setActiveWallet,
      walletNetwork,
      walletNetworkState.error,
      isNetworkMismatch,
      refreshWalletNetwork,
      walletManager,
    ],
  );

  return createElement(StellarContext.Provider, { value: contextValue }, children);
}

/**
 * Returns the active Stellar context. Must be called inside `<StellarProvider />`.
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
