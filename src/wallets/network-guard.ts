import { Networks } from '@stellar/stellar-sdk';
import { CustomNetworkName, getNetwork } from '../network';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';
import type { WalletAdapter } from './adapters';

/**
 * Names wallets use for the standard networks, mapped to their passphrases. Freighter says
 * `PUBLIC` and `TESTNET`; this kit says `mainnet` and `testnet`. Matching is case-insensitive.
 */
const WALLET_NETWORK_NAMES: Record<string, string> = {
  public: Networks.PUBLIC,
  pubnet: Networks.PUBLIC,
  mainnet: Networks.PUBLIC,
  testnet: Networks.TESTNET,
  futurenet: Networks.FUTURENET,
  standalone: Networks.STANDALONE,
};

/**
 * The passphrase for what a wallet reported: a known network name is mapped to its passphrase,
 * anything else is taken as a passphrase. An empty report is `null` (unknown).
 */
export function walletNetworkPassphrase(reported: string): string | null {
  const value = reported.trim();
  if (!value) return null;
  return WALLET_NETWORK_NAMES[value.toLowerCase()] ?? value;
}

export interface WalletNetworkCheck {
  /** `false` when the adapter has no `getNetwork()` or could not tell, so nothing was compared. */
  checked: boolean;
  /** The passphrase the wallet reported, when it reported one. */
  walletNetworkPassphrase: string | null;
}

/**
 * Throws `StellarKitError` with `StellarErrorCode.NETWORK_MISMATCH` when the wallet reports a
 * network whose passphrase differs from `expectedNetwork`'s. An adapter without `getNetwork()`,
 * or one that returns `null`, is not refused: the result says the check did not run.
 */
export async function assertWalletNetworkMatch(
  adapter: WalletAdapter,
  expectedNetwork: CustomNetworkName,
): Promise<WalletNetworkCheck> {
  let expected: string;
  try {
    expected = getNetwork(expectedNetwork).networkPassphrase;
  } catch (error) {
    throw mapStellarError(error);
  }
  if (typeof adapter.getNetwork !== 'function') {
    return { checked: false, walletNetworkPassphrase: null };
  }
  const reported = await adapter.getNetwork();
  const actual =
    reported === null || reported === undefined ? null : walletNetworkPassphrase(String(reported));
  if (actual === null) {
    return { checked: false, walletNetworkPassphrase: null };
  }
  if (actual !== expected) {
    throw new StellarKitError(
      StellarErrorCode.NETWORK_MISMATCH,
      `The wallet is on "${actual}" but this request targets "${expected}". Switch the wallet's network before signing.`,
    );
  }
  return { checked: true, walletNetworkPassphrase: actual };
}
