import { StrKey } from '@stellar/stellar-sdk';
import type { Horizon } from '@stellar/stellar-sdk';
import { getNetwork, switchNetwork, type NetworkName } from '../network/config';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';
import { xlmToStroops } from '../utils/amounts';

type HorizonAccount = Awaited<ReturnType<Horizon.Server['loadAccount']>>;
export interface AccountSummaryOptions {
  publicKey: string;
  network: NetworkName;
  horizonUrl?: string;
  server?: Horizon.Server;
  /** Defaults to 5,000,000 stroops (0.5 XLM). Override if the network reserve changes. */
  baseReserveStroops?: bigint;
}
export interface AccountSummary {
  publicKey: string;
  sequence: string;
  /** All four XLM accounting values are exact integer STROOPS. */
  totalXlm: bigint;
  minimumReserveXlm: bigint;
  sellingLiabilitiesXlm: bigint;
  spendableXlm: bigint;
  balances: HorizonAccount['balances'];
  signers: HorizonAccount['signers'];
  thresholds: HorizonAccount['thresholds'];
  flags: HorizonAccount['flags'];
  reserve: {
    baseReserveStroops: bigint;
    subentries: number;
    sponsoring: number;
    sponsored: number;
    reserveUnits: bigint;
  };
}

function notFound(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { status?: unknown; response?: { status?: unknown } };
  return e.status === 404 || e.response?.status === 404;
}

export async function fetchAccountSummary(options: AccountSummaryOptions): Promise<AccountSummary> {
  try {
    if (!StrKey.isValidEd25519PublicKey(options.publicKey))
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'publicKey must be a valid Stellar Ed25519 account.',
      );
    getNetwork(options.network);
    const base = options.baseReserveStroops ?? 5_000_000n;
    if (typeof base !== 'bigint' || base <= 0n)
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'baseReserveStroops must be a positive bigint.',
      );
    const server = options.server ?? switchNetwork(options.network, options.horizonUrl);
    let account: HorizonAccount;
    try {
      account = await server.loadAccount(options.publicKey);
    } catch (error) {
      if (notFound(error))
        throw new StellarKitError(
          StellarErrorCode.NO_DESTINATION,
          'Account is not funded on the selected network.',
          error,
        );
      throw error;
    }
    const subentries = account.subentry_count,
      sponsoring = account.num_sponsoring ?? 0,
      sponsored = account.num_sponsored ?? 0;
    if (![subentries, sponsoring, sponsored].every((n) => Number.isSafeInteger(n) && n >= 0))
      throw new StellarKitError(
        StellarErrorCode.RPC_ERROR,
        'Horizon returned invalid reserve counts.',
      );
    const reserveUnits = 2n + BigInt(subentries) + BigInt(sponsoring) - BigInt(sponsored);

    if (reserveUnits < 0n) {
      throw new StellarKitError(
        StellarErrorCode.RPC_ERROR,
        'Horizon returned inconsistent sponsorship counts.',
      );
    }

    const nativeBalances = account.balances.filter((balance) => balance.asset_type === 'native');

    if (nativeBalances.length !== 1) {
      throw new StellarKitError(
        StellarErrorCode.RPC_ERROR,
        'Horizon must return exactly one native XLM balance.',
      );
    }

    const native = nativeBalances[0];

    if (!native) {
      throw new StellarKitError(
        StellarErrorCode.RPC_ERROR,
        'Horizon must return exactly one native XLM balance.',
      );
    }

    const totalXlm = xlmToStroops(native.balance);
    const sellingLiabilitiesXlm = xlmToStroops(native.selling_liabilities ?? '0');
    if (totalXlm < 0n || sellingLiabilitiesXlm < 0n || !/^\d+$/.test(account.sequence))
      throw new StellarKitError(
        StellarErrorCode.RPC_ERROR,
        'Horizon returned negative balances or an invalid sequence.',
      );
    const minimumReserveXlm = reserveUnits * base;
    const remainder = totalXlm - minimumReserveXlm - sellingLiabilitiesXlm;
    return {
      publicKey: options.publicKey,
      sequence: account.sequence,
      totalXlm,
      minimumReserveXlm,
      sellingLiabilitiesXlm,
      spendableXlm: remainder < 0n ? 0n : remainder,
      balances: account.balances,
      signers: account.signers,
      thresholds: account.thresholds,
      flags: account.flags,
      reserve: { baseReserveStroops: base, subentries, sponsoring, sponsored, reserveUnits },
    };
  } catch (error) {
    throw mapStellarError(error);
  }
}
