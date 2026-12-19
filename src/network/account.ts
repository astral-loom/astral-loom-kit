import { StrKey } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { CustomNetworkName, getNetwork } from './config';

const BASE_RESERVE_XLM = 0.5;

export interface AccountBalance {
  assetType: string;
  assetCode: string;
  assetIssuer?: string;
  balance: string;
  limit?: string;
  buyingLiabilities?: string;
  sellingLiabilities?: string;
}

export interface AccountBalanceSummary {
  publicKey: string;
  sequence: string;
  subentryCount: number;
  numSponsoring: number;
  numSponsored: number;
  /** Minimum required XLM reserve in XLM (formatted to 7 decimal places). */
  minReserveXlm: string;
  /** Total native XLM balance. */
  nativeBalance: string;
  /** Spendable native XLM balance (total - reserve - selling liabilities, floored at 0). */
  availableNativeBalance: string;
  balances: AccountBalance[];
}

export interface FetchAccountBalanceSummaryParams {
  publicKey: string;
  network?: CustomNetworkName;
  horizonUrl?: string;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
}

interface RawHorizonBalance {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  balance: string;
  limit?: string;
  buying_liabilities?: string;
  selling_liabilities?: string;
}

interface RawHorizonAccount {
  id: string;
  sequence: string;
  subentry_count: number;
  num_sponsoring?: number;
  num_sponsored?: number;
  balances: RawHorizonBalance[];
}

/**
 * Fetches an account's balances and calculates its minimum XLM reserve from Horizon.
 * Supports `AbortSignal` for clean request cancellation.
 */
export async function fetchAccountBalanceSummary(
  params: FetchAccountBalanceSummaryParams,
): Promise<AccountBalanceSummary> {
  const { publicKey, network = 'testnet', horizonUrl, signal, fetchFn = fetch } = params;

  if (!publicKey || !StrKey.isValidEd25519PublicKey(publicKey)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid Stellar public key: ${String(publicKey)}`,
    );
  }

  try {
    const config = getNetwork(network, horizonUrl ? { url: horizonUrl } : undefined);
    const baseUrl = config.url.replace(/\/+$/, '');
    const response = await fetchFn(`${baseUrl}/accounts/${encodeURIComponent(publicKey)}`, {
      ...(signal !== undefined ? { signal } : {}),
    });

    if (response.status === 404) {
      throw new StellarKitError(
        StellarErrorCode.NO_DESTINATION,
        `Account ${publicKey} does not exist on ${network}.`,
        { status: 404 },
      );
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => response.statusText);
      throw new StellarKitError(
        StellarErrorCode.UNKNOWN_ERROR,
        `Failed to fetch account summary (${response.status}): ${detail || response.statusText}`,
        { status: response.status, detail },
      );
    }

    const raw = (await response.json()) as RawHorizonAccount;
    const subentryCount = raw.subentry_count ?? 0;
    const numSponsoring = raw.num_sponsoring ?? 0;
    const numSponsored = raw.num_sponsored ?? 0;

    const minReserve =
      Math.max(0, 2 + subentryCount + numSponsoring - numSponsored) * BASE_RESERVE_XLM;

    const balances: AccountBalance[] = (raw.balances ?? []).map((b) => ({
      assetType: b.asset_type,
      assetCode: b.asset_type === 'native' ? 'XLM' : (b.asset_code ?? 'UNKNOWN'),
      ...(b.asset_issuer ? { assetIssuer: b.asset_issuer } : {}),
      balance: b.balance,
      ...(b.limit !== undefined ? { limit: b.limit } : {}),
      ...(b.buying_liabilities !== undefined ? { buyingLiabilities: b.buying_liabilities } : {}),
      ...(b.selling_liabilities !== undefined ? { sellingLiabilities: b.selling_liabilities } : {}),
    }));

    const nativeEntry = balances.find((b) => b.assetType === 'native');
    const nativeBalanceNum = nativeEntry ? Number.parseFloat(nativeEntry.balance) : 0;
    const sellingLiabilitiesNum = nativeEntry?.sellingLiabilities
      ? Number.parseFloat(nativeEntry.sellingLiabilities)
      : 0;
    const availableNum = Math.max(0, nativeBalanceNum - minReserve - sellingLiabilitiesNum);

    return {
      publicKey: raw.id ?? publicKey,
      sequence: raw.sequence,
      subentryCount,
      numSponsoring,
      numSponsored,
      minReserveXlm: minReserve.toFixed(7),
      nativeBalance: nativeEntry ? nativeEntry.balance : '0.0000000',
      availableNativeBalance: availableNum.toFixed(7),
      balances,
    };
  } catch (error) {
    throw mapStellarError(error);
  }
}
