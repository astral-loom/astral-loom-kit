import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type { Horizon, rpc } from '@stellar/stellar-sdk';
import { mapStellarError } from '../errors';
import type { StellarKitError } from '../errors';
import type { NetworkConfig, NetworkName } from '../network';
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

export interface StellarProviderProps {
  children?: ReactNode;
  /** Active dApp network. Can be used as the initial network or updated externally. */
  network?: NetworkName;
  /** Initial network when `network` is not provided. Defaults to `testnet`. */
  defaultNetwork?: NetworkName;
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
}

const StellarContext = createContext<StellarContextValue | null>(null);

interface WalletNetworkState {
  network: string | null;
  error: StellarKitError | null;
}

const EMPTY_WALLET_NETWORK_STATE: WalletNetworkState = { network: null, error: null };

export function StellarProvider({
  children,
  network,
  defaultNetwork = 'testnet',
  onNetworkChange,
  networkOverrides,
  activeWallet,
  wallet,
  walletNetwork: explicitWalletNetwork,
  getWalletNetwork,
}: StellarProviderProps) {
  const initialNetwork = network ?? defaultNetwork;
  const overridesRef = useRef(networkOverrides);
  overridesRef.current = networkOverrides;
  const onNetworkChangeRef = useRef(onNetworkChange);
  onNetworkChangeRef.current = onNetworkChange;
  const getWalletNetworkRef = useRef(getWalletNetwork);
  getWalletNetworkRef.current = getWalletNetwork;

  const [snapshot, setSnapshot] = useState<NetworkSnapshot>(() =>
    createNetworkSnapshot(initialNetwork, networkOverrides),
  );
  const lastNetworkPropRef = useRef(network);
  useEffect(() => {
    if (network === undefined || lastNetworkPropRef.current === network) {
      return;
    }
    lastNetworkPropRef.current = network;
    setSnapshot(createNetworkSnapshot(network, overridesRef.current));
  }, [network]);

  const setNetwork = useCallback((nextNetwork: NetworkName) => {
    const nextSnapshot = createNetworkSnapshot(nextNetwork, overridesRef.current);
    lastNetworkPropRef.current = nextNetwork;
    setSnapshot(nextSnapshot);
    onNetworkChangeRef.current?.(nextSnapshot.network, nextSnapshot.config);
  }, []);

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
    ],
  );

  return <StellarContext.Provider value={contextValue}>{children}</StellarContext.Provider>;
}

/**
 * Returns the active Stellar context. Must be called inside `<StellarProvider />`.
 */
export function useStellarContext(): StellarContextValue {
  const context = useContext(StellarContext);
  if (!context) {
    throw new Error('useStellarContext must be used within a <StellarProvider>.');
  }
  return context;
}
