import type { Horizon } from '@stellar/stellar-sdk';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors/mapper';
import type { NetworkName } from '../network/config';
import { assertValidPublicKey } from '../utils/validators';
import {
  assertValidLimit,
  formatHorizonAsset,
  isHorizonNotFound,
  resolveHorizonServer,
} from './shared';

/** Operation types that `fetchTransactionHistory` classifies. */
export type HistoryOperationType =
  | 'payment'
  | 'path_payment_strict_receive'
  | 'path_payment_strict_send'
  | 'create_account'
  | 'invoke_host_function'
  | 'change_trust';

export const HISTORY_OPERATION_TYPES: readonly HistoryOperationType[] = [
  'payment',
  'path_payment_strict_receive',
  'path_payment_strict_send',
  'create_account',
  'invoke_host_function',
  'change_trust',
];

/** Direction of value relative to the queried account. */
export type OperationDirection = 'in' | 'out' | 'neutral';

export interface NormalizedOperationRecord {
  /** Horizon operation ID. */
  id: string;
  /** Opaque cursor for this record; pass it as `cursor` to resume after it. */
  pagingToken: string;
  type: HistoryOperationType;
  txHash: string;
  direction: OperationDirection;
  /** `native` or `CODE:ISSUER`, or `null` when the operation moves no asset. */
  asset: string | null;
  /** Decimal amount as returned by Horizon, or `null` when not applicable. */
  amount: string | null;
  /** The other account or contract involved, or `null` when there is none. */
  counterparty: string | null;
  /** ISO-8601 ledger close time. */
  createdAt: string;
  /** Whether the parent transaction succeeded. */
  successful: boolean;
}

export interface FetchTransactionHistoryOptions {
  publicKey: string;
  network: NetworkName;
  /** Page size sent to Horizon (1 to 200, default 20). */
  limit?: number;
  /** Resume after this paging token (from `nextCursor` or a record's `pagingToken`). */
  cursor?: string;
  /** Sort order, default `desc` (newest first). */
  order?: 'asc' | 'desc';
  /**
   * Operation types to keep. Defaults to all classified types. Filtering happens
   * after the page is fetched, so a page can hold fewer than `limit` records.
   */
  types?: HistoryOperationType[];
  /** Include operations from failed transactions. Default `false`. */
  includeFailed?: boolean;
  /** Custom Horizon URL used when `server` is not given. */
  horizonUrl?: string;
  server?: Horizon.Server;
}

export interface TransactionHistoryPage {
  records: NormalizedOperationRecord[];
  /** Cursor for the next page, or `null` when this page was empty. */
  nextCursor: string | null;
  /** `true` when Horizon returned a full page, so more records may follow. */
  hasMore: boolean;
  /** Fetches the following page with the same options. Resolves to an empty page when done. */
  fetchNext: () => Promise<TransactionHistoryPage>;
}

interface RawAssetBalanceChange {
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
  type?: string;
  from?: string;
  to?: string;
  amount?: string;
}

interface RawOperationRecord {
  id: string;
  paging_token: string;
  type: string;
  source_account?: string;
  transaction_hash: string;
  transaction_successful?: boolean;
  created_at: string;
  from?: string;
  to?: string;
  amount?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
  source_amount?: string;
  source_asset_type?: string;
  source_asset_code?: string;
  source_asset_issuer?: string;
  funder?: string;
  account?: string;
  starting_balance?: string;
  trustee?: string;
  asset_balance_changes?: RawAssetBalanceChange[] | null;
}

type Classified = Pick<
  NormalizedOperationRecord,
  'direction' | 'asset' | 'amount' | 'counterparty'
>;

function classifyPayment(op: RawOperationRecord, publicKey: string): Classified {
  const isPath = op.type !== 'payment';
  const receivedAsset = formatHorizonAsset(op.asset_type, op.asset_code, op.asset_issuer);
  const sentAsset = isPath
    ? formatHorizonAsset(op.source_asset_type, op.source_asset_code, op.source_asset_issuer)
    : receivedAsset;
  const sentAmount = isPath ? (op.source_amount ?? null) : (op.amount ?? null);

  const isSender = op.from === publicKey;
  const isReceiver = op.to === publicKey;

  if (isReceiver && !isSender) {
    return {
      direction: 'in',
      asset: receivedAsset,
      amount: op.amount ?? null,
      counterparty: op.from ?? null,
    };
  }
  if (isSender && !isReceiver) {
    return { direction: 'out', asset: sentAsset, amount: sentAmount, counterparty: op.to ?? null };
  }
  return {
    direction: 'neutral',
    asset: receivedAsset,
    amount: op.amount ?? null,
    counterparty: op.to ?? null,
  };
}

function classifyCreateAccount(op: RawOperationRecord, publicKey: string): Classified {
  const amount = op.starting_balance ?? null;
  if (op.account === publicKey && op.funder !== publicKey) {
    return { direction: 'in', asset: 'native', amount, counterparty: op.funder ?? null };
  }
  if (op.funder === publicKey && op.account !== publicKey) {
    return { direction: 'out', asset: 'native', amount, counterparty: op.account ?? null };
  }
  return { direction: 'neutral', asset: 'native', amount, counterparty: op.account ?? null };
}

function classifyInvokeHostFunction(op: RawOperationRecord, publicKey: string): Classified {
  const changes = op.asset_balance_changes ?? [];
  const incoming = changes.find((c) => c.to === publicKey && c.from !== publicKey);
  if (incoming) {
    return {
      direction: 'in',
      asset: formatHorizonAsset(incoming.asset_type, incoming.asset_code, incoming.asset_issuer),
      amount: incoming.amount ?? null,
      counterparty: incoming.from ?? null,
    };
  }
  const outgoing = changes.find((c) => c.from === publicKey && c.to !== publicKey);
  if (outgoing) {
    return {
      direction: 'out',
      asset: formatHorizonAsset(outgoing.asset_type, outgoing.asset_code, outgoing.asset_issuer),
      amount: outgoing.amount ?? null,
      counterparty: outgoing.to ?? null,
    };
  }
  return { direction: 'neutral', asset: null, amount: null, counterparty: null };
}

function classifyChangeTrust(op: RawOperationRecord): Classified {
  return {
    direction: 'neutral',
    asset: formatHorizonAsset(op.asset_type, op.asset_code, op.asset_issuer),
    amount: null,
    counterparty: op.trustee ?? op.asset_issuer ?? null,
  };
}

function normalizeOperation(
  op: RawOperationRecord,
  publicKey: string,
): NormalizedOperationRecord | null {
  let classified: Classified;
  switch (op.type) {
    case 'payment':
    case 'path_payment_strict_receive':
    case 'path_payment_strict_send':
      classified = classifyPayment(op, publicKey);
      break;
    case 'create_account':
      classified = classifyCreateAccount(op, publicKey);
      break;
    case 'invoke_host_function':
      classified = classifyInvokeHostFunction(op, publicKey);
      break;
    case 'change_trust':
      classified = classifyChangeTrust(op);
      break;
    default:
      return null;
  }
  return {
    id: op.id,
    pagingToken: op.paging_token,
    type: op.type as HistoryOperationType,
    txHash: op.transaction_hash,
    ...classified,
    createdAt: op.created_at,
    successful: op.transaction_successful !== false,
  };
}

function emptyPage(cursor: string | null): TransactionHistoryPage {
  const page: TransactionHistoryPage = {
    records: [],
    nextCursor: cursor,
    hasMore: false,
    fetchNext: async () => page,
  };
  return page;
}

/**
 * Fetches an account's operation history from Horizon and normalizes payments,
 * path payments, account creations, Soroban invocations and trustline changes into
 * `NormalizedOperationRecord` items with an `in` / `out` / `neutral` direction.
 *
 * Pagination uses opaque paging tokens: pass `nextCursor` back as `cursor`, or call
 * `fetchNext()`. Operation types outside `types` are skipped but still advance the cursor.
 */
export async function fetchTransactionHistory(
  options: FetchTransactionHistoryOptions,
): Promise<TransactionHistoryPage> {
  const {
    network,
    limit = 20,
    cursor,
    order = 'desc',
    types = HISTORY_OPERATION_TYPES,
    includeFailed = false,
    horizonUrl,
    server,
  } = options;

  const publicKey = assertValidPublicKey(options.publicKey, 'publicKey');
  assertValidLimit(limit);
  if (order !== 'asc' && order !== 'desc') {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `order must be "asc" or "desc" (received ${String(order)}).`,
    );
  }
  for (const type of types) {
    if (!HISTORY_OPERATION_TYPES.includes(type)) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        `Unsupported history operation type: ${String(type)}.`,
      );
    }
  }
  if (cursor !== undefined && (typeof cursor !== 'string' || !cursor.trim())) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'cursor must be a non-empty string.');
  }

  let rawRecords: RawOperationRecord[];
  try {
    const horizonServer = resolveHorizonServer(network, server, horizonUrl);
    let builder = horizonServer.operations().forAccount(publicKey).limit(limit).order(order);
    if (cursor !== undefined) {
      builder = builder.cursor(cursor);
    }
    const response = (await builder.includeFailed(includeFailed).call()) as unknown as {
      records?: RawOperationRecord[];
    };
    rawRecords = response.records ?? [];
  } catch (error) {
    if (isHorizonNotFound(error)) {
      return emptyPage(cursor ?? null);
    }
    throw mapStellarError(error);
  }

  if (rawRecords.length === 0) {
    return emptyPage(cursor ?? null);
  }

  const wanted = new Set<string>(types);
  const records: NormalizedOperationRecord[] = [];
  for (const raw of rawRecords) {
    if (!wanted.has(raw.type)) {
      continue;
    }
    const normalized = normalizeOperation(raw, publicKey);
    if (normalized) {
      records.push(normalized);
    }
  }

  const nextCursor = rawRecords[rawRecords.length - 1]!.paging_token;
  const hasMore = rawRecords.length === limit;

  return {
    records,
    nextCursor,
    hasMore,
    fetchNext: () =>
      hasMore
        ? fetchTransactionHistory({ ...options, cursor: nextCursor })
        : Promise.resolve(emptyPage(nextCursor)),
  };
}
