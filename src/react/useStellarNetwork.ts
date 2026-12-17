import { useMemo } from 'react';
import type { StellarKitError } from '../errors';
import type { NetworkConfig, NetworkName } from '../network';
import { useStellarContext } from './StellarProvider';

export interface UseStellarNetworkResult {
  /** Currently selected dApp network. */
  network: NetworkName;
  /** Resolved configuration, including any custom endpoint overrides. */
  config: NetworkConfig;
  /** Switches the dApp network and updates Horizon/Soroban servers atomically. */
  setNetwork: (network: NetworkName) => void;
  /** Canonical passphrase of the active wallet's network, or `null` if unknown. */
  walletNetwork: string | null;
  /** True when both networks are known and their passphrases differ. */
  isNetworkMismatch: boolean;
  /** Network names supported by the provider. */
  availableNetworks: readonly NetworkName[];
  /** Mapped error from the most recent wallet network check, if any. */
  walletNetworkError: StellarKitError | null;
  /** Re-checks the active wallet's network without changing the dApp network. */
  refreshWalletNetwork: () => void;
}

/**
 * React hook exposing the active Stellar network, custom configuration,
 * network switching, and wallet network mismatch detection from `StellarProvider`.
 */
export function useStellarNetwork(): UseStellarNetworkResult {
  const {
    network,
    config,
    setNetwork,
    walletNetwork,
    isNetworkMismatch,
    availableNetworks,
    walletNetworkError,
    refreshWalletNetwork,
  } = useStellarContext();

  return useMemo(
    () => ({
      network,
      config,
      setNetwork,
      walletNetwork,
      isNetworkMismatch,
      availableNetworks,
      walletNetworkError,
      refreshWalletNetwork,
    }),
    [
      network,
      config,
      setNetwork,
      walletNetwork,
      isNetworkMismatch,
      availableNetworks,
      walletNetworkError,
      refreshWalletNetwork,
    ],
  );
}
