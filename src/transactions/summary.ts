import {
  Address,
  BASE_FEE,
  FeeBumpTransaction,
  Transaction,
  TransactionBuilder,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { getNetwork, type CustomNetworkName } from '../network';

export type SigningRiskSeverity = 'info' | 'warning' | 'critical';

/** Structured risk flag raised while summarizing a transaction for signing. */
export interface SigningRisk {
  code: string;
  severity: SigningRiskSeverity;
  message: string;
  operationIndex?: number;
}

/** Human-readable Soroban invocation details extracted from an invokeHostFunction op. */
export interface SorobanInvocationSummary {
  contractId: string;
  method: string;
  args: unknown[];
  estimatedResourceFee: string;
  estimatedResourceFeeStroops: string;
}

/** Human-readable summary of a single operation. */
export interface TransactionSummaryOperation {
  index: number;
  type: string;
  description: string;
  source?: string;
  destination?: string;
  asset?: string;
  amount?: string;
  details: Record<string, unknown>;
  soroban?: SorobanInvocationSummary;
}

/** Strongly typed clear-signing summary for a Stellar transaction. */
export interface TransactionSummary {
  network: string;
  sourceAccount: string;
  sequence: string;
  fee: string;
  feeStroops: string;
  isFeeBump: boolean;
  feePayer?: string;
  feeBumpFee?: string;
  memo?: string;
  timeBounds?: {
    minTime: string;
    maxTime: string;
  };
  expiration?: string;
  operations: TransactionSummaryOperation[];
  risks: SigningRisk[];
  warnings: SigningRisk[];
}

const STROOPS_PER_XLM = 10_000_000n;
const AUTH_IMMUTABLE_FLAG = 4;

function formatXlm(stroops: bigint): string {
  const negative = stroops < 0n;
  const abs = negative ? -stroops : stroops;
  const whole = abs / STROOPS_PER_XLM;
  const frac = (abs % STROOPS_PER_XLM).toString().padStart(7, '0').replace(/0+$/, '');
  const value = frac ? `${whole}.${frac}` : whole.toString();
  return negative ? `-${value}` : value;
}

function toJsonSafe(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Uint8Array) {
    return Buffer.from(value).toString('hex');
  }
  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((entry) => toJsonSafe(entry, seen));
  }
  if (xdr.ScVal.is(value)) {
    try {
      return toJsonSafe(scValToNative(value), seen);
    } catch {
      return String(value);
    }
  }
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'function') continue;
    result[key] = toJsonSafe(entry, seen);
  }
  return result;
}

function formatAsset(asset: unknown): string | undefined {
  if (!asset) return undefined;
  if (typeof asset === 'string') return asset;
  if (typeof asset === 'object') {
    const record = asset as { code?: string; issuer?: string; isNative?: () => boolean };
    if (typeof record.isNative === 'function' && record.isNative()) return 'XLM';
    const code = record.code;
    if (code === 'XLM' || (code === undefined && !record.issuer)) return 'XLM';
    if (typeof code === 'string') {
      return record.issuer ? `${code}:${record.issuer}` : code;
    }
  }
  return undefined;
}

function stringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  if (value === undefined || value === null) return undefined;
  return typeof value === 'bigint' ? value.toString() : String(value);
}

function assetField(record: Record<string, unknown>, key: string): string | undefined {
  return formatAsset(record[key]);
}

function contractIdFromValue(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    if (value instanceof Address) return value.toString();
    if (xdr.ScAddress.is(value)) return Address.fromScAddress(value).toString();
  } catch {
    // Fall through to string conversion.
  }
  return String(value);
}

function summarizeSorobanOp(
  op: Record<string, unknown>,
  feeBudgetStroops: bigint,
): SorobanInvocationSummary | undefined {
  const func = op.func as Record<string, unknown> | undefined;
  if (!func) return undefined;
  const funcType = typeof func.type === 'string' ? func.type : '';
  if (!funcType.includes('InvokeContract')) return undefined;
  const invoke = (func.invokeContract ?? func.invoke_contract) as
    Record<string, unknown> | undefined;
  if (!invoke) {
    return {
      contractId: '',
      method: 'hostFunction',
      args: [],
      estimatedResourceFee: formatXlm(feeBudgetStroops),
      estimatedResourceFeeStroops: feeBudgetStroops.toString(),
    };
  }
  const rawArgs = Array.isArray(invoke.args) ? invoke.args : [];
  return {
    contractId: contractIdFromValue(invoke.contractAddress ?? invoke.contract_address),
    method: stringField(invoke, 'functionName') ?? stringField(invoke, 'function_name') ?? '',
    args: rawArgs.map((arg) => toJsonSafe(arg)),
    estimatedResourceFee: formatXlm(feeBudgetStroops),
    estimatedResourceFeeStroops: feeBudgetStroops.toString(),
  };
}

function describeOperation(
  op: Record<string, unknown>,
  soroban?: SorobanInvocationSummary,
): string {
  const type = stringField(op, 'type') ?? 'unknown';
  const destination = stringField(op, 'destination');
  const asset = assetField(op, 'asset');
  const amount = stringField(op, 'amount');
  switch (type) {
    case 'payment': {
      const assetLabel = asset ?? 'asset';
      return `Send ${amount ?? '?'} ${assetLabel}${destination ? ` to ${destination}` : ''}`;
    }
    case 'createAccount':
      return `Create account ${destination ?? '?'} with ${stringField(op, 'startingBalance') ?? '?'} XLM`;
    case 'changeTrust': {
      const line = formatAsset(op.line) ?? asset ?? 'asset';
      return `Trust ${line} (limit ${stringField(op, 'limit') ?? '?'})`;
    }
    case 'pathPaymentStrictReceive':
    case 'pathPaymentStrictSend': {
      const sendAsset = assetField(op, 'sendAsset') ?? '?';
      const destAsset = assetField(op, 'destAsset') ?? '?';
      const sendAmount = stringField(op, 'sendAmount') ?? stringField(op, 'destAmount') ?? '?';
      return `Path payment ${sendAmount} ${sendAsset} to ${destination ?? '?'} as ${destAsset}`;
    }
    case 'accountMerge':
      return `Merge account into ${destination ?? '?'}`;
    case 'setOptions': {
      const parts: string[] = [];
      const masterWeight = stringField(op, 'masterWeight');
      if (masterWeight !== undefined) parts.push(`masterWeight=${masterWeight}`);
      const setFlags = stringField(op, 'setFlags');
      if (setFlags !== undefined) parts.push(`setFlags=${setFlags}`);
      const clearFlags = stringField(op, 'clearFlags');
      if (clearFlags !== undefined) parts.push(`clearFlags=${clearFlags}`);
      if (stringField(op, 'homeDomain')) parts.push(`homeDomain=${stringField(op, 'homeDomain')}`);
      if (op.signer) parts.push('update signer');
      return `Set account options${parts.length ? ` (${parts.join(', ')})` : ''}`;
    }
    case 'manageSellOffer':
    case 'manageBuyOffer':
    case 'createPassiveSellOffer': {
      const selling = assetField(op, 'selling') ?? '?';
      const buying = assetField(op, 'buying') ?? '?';
      return `Offer ${stringField(op, 'amount') ?? '?'} ${selling} for ${buying} at ${stringField(op, 'price') ?? '?'}`;
    }
    case 'invokeHostFunction':
      if (soroban) {
        return `Invoke ${soroban.method || 'contract'} on ${soroban.contractId || 'contract'}`;
      }
      return 'Invoke host function';
    default:
      return type;
  }
}

function collectRisks(
  operations: TransactionSummaryOperation[],
  rawOperations: Array<Record<string, unknown>>,
  feeStroops: bigint,
  timeBounds: { minTime: string; maxTime: string } | undefined,
): SigningRisk[] {
  const risks: SigningRisk[] = [];

  if (feeStroops > STROOPS_PER_XLM) {
    risks.push({
      code: 'HIGH_FEE',
      severity: 'warning',
      message: `Transaction fee is ${formatXlm(feeStroops)} XLM, which is above 1 XLM.`,
    });
  }

  const hasInfiniteTimeout =
    !timeBounds ||
    (timeBounds.maxTime === '0' && timeBounds.minTime === '0') ||
    timeBounds.maxTime === '0';
  if (hasInfiniteTimeout) {
    risks.push({
      code: 'INFINITE_TIMEOUT',
      severity: 'warning',
      message: 'Transaction has no expiration time bound (infinite timeout).',
    });
  }

  rawOperations.forEach((op, index) => {
    const type = stringField(op, 'type');
    if (type === 'accountMerge') {
      risks.push({
        code: 'ACCOUNT_MERGE',
        severity: 'critical',
        message: 'This transaction merges and deletes the source account.',
        operationIndex: index,
      });
    }
    if (type === 'setOptions') {
      const masterWeight = stringField(op, 'masterWeight');
      if (masterWeight !== undefined && BigInt(masterWeight) === 0n) {
        risks.push({
          code: 'MASTER_WEIGHT_ZERO',
          severity: 'critical',
          message: 'This transaction sets the master key weight to 0, which can lock the account.',
          operationIndex: index,
        });
      }
      const setFlags = stringField(op, 'setFlags');
      if (setFlags !== undefined && (Number(setFlags) & AUTH_IMMUTABLE_FLAG) !== 0) {
        risks.push({
          code: 'AUTH_IMMUTABLE',
          severity: 'critical',
          message: 'This transaction makes account authorization flags immutable.',
          operationIndex: index,
        });
      }
    }
    if (type === 'invokeHostFunction') {
      risks.push({
        code: 'CONTRACT_INVOCATION',
        severity: 'info',
        message: 'This transaction invokes a Soroban smart contract.',
        operationIndex: index,
      });
    }
  });

  void operations;
  return risks;
}

/**
 * Builds a human-readable clear-signing summary for a Stellar transaction
 * before it is handed to a wallet adapter.
 *
 * @param txOrXdr - A `Transaction`, `FeeBumpTransaction`, or base64 XDR string.
 * @param network - Network name used for XDR decoding and config lookup.
 * @returns A strongly typed summary with decoded operations and risk flags.
 */
export function summarizeTransactionForSigning(
  txOrXdr: Transaction | FeeBumpTransaction | string,
  network: CustomNetworkName,
): TransactionSummary {
  try {
    const networkConfig = getNetwork(network);
    let parsed: Transaction | FeeBumpTransaction;
    if (typeof txOrXdr === 'string') {
      parsed = TransactionBuilder.fromXDR(txOrXdr, networkConfig.networkPassphrase);
    } else if (txOrXdr && typeof txOrXdr === 'object' && 'operations' in txOrXdr) {
      parsed = txOrXdr;
    } else {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Expected a Transaction, FeeBumpTransaction, or base64 transaction XDR string.',
      );
    }

    const isFeeBump = 'innerTransaction' in parsed && parsed.innerTransaction != null;
    const feeBump = isFeeBump ? (parsed as FeeBumpTransaction) : undefined;
    const inner = feeBump ? feeBump.innerTransaction : (parsed as Transaction);

    const feeStroops = BigInt(feeBump ? feeBump.fee : (parsed as Transaction).fee);
    const rawOperations = inner.operations as unknown as Array<Record<string, unknown>>;
    const operationFeeBudget =
      rawOperations.length > 0
        ? (feeStroops - BigInt(BASE_FEE) * BigInt(rawOperations.length)) /
          BigInt(rawOperations.length)
        : feeStroops;
    const resourceBudget = operationFeeBudget > 0n ? operationFeeBudget : 0n;

    const operations: TransactionSummaryOperation[] = rawOperations.map((rawOp, index) => {
      const type = stringField(rawOp, 'type') ?? 'unknown';
      const soroban =
        type === 'invokeHostFunction' ? summarizeSorobanOp(rawOp, resourceBudget) : undefined;
      const details = toJsonSafe(rawOp) as Record<string, unknown>;
      const summary: TransactionSummaryOperation = {
        index,
        type,
        description: describeOperation(rawOp, soroban),
        details: details ?? {},
      };
      const source = stringField(rawOp, 'source');
      if (source) summary.source = source;
      const destination = stringField(rawOp, 'destination');
      if (destination) summary.destination = destination;
      const asset =
        assetField(rawOp, 'asset') ??
        assetField(rawOp, 'sendAsset') ??
        assetField(rawOp, 'selling') ??
        (type === 'changeTrust' ? formatAsset(rawOp.line) : undefined);
      if (asset) summary.asset = asset;
      const amount =
        stringField(rawOp, 'amount') ??
        stringField(rawOp, 'startingBalance') ??
        stringField(rawOp, 'sendAmount') ??
        stringField(rawOp, 'destAmount');
      if (amount) summary.amount = amount;
      if (soroban) summary.soroban = soroban;
      return summary;
    });

    const tb = inner.timeBounds;
    const minTime = tb?.minTime !== undefined ? String(tb.minTime) : undefined;
    const maxTime = tb?.maxTime !== undefined ? String(tb.maxTime) : undefined;
    const timeBounds =
      minTime !== undefined && maxTime !== undefined ? { minTime, maxTime } : undefined;

    const risks = collectRisks(operations, rawOperations, feeStroops, timeBounds);
    const warnings = risks.filter((risk) => risk.severity !== 'info');

    const summary: TransactionSummary = {
      network: String(network),
      sourceAccount: inner.source,
      sequence: inner.sequence,
      fee: formatXlm(feeStroops),
      feeStroops: feeStroops.toString(),
      isFeeBump,
      operations,
      risks,
      warnings,
    };

    if (feeBump) {
      summary.feePayer = feeBump.feeSource;
      summary.feeBumpFee = formatXlm(feeStroops);
    }
    const memo = inner.memo;
    if (memo && (memo.value !== undefined || memo.type)) {
      summary.memo =
        memo.value !== undefined && memo.value !== null ? String(memo.value) : String(memo.type);
    }
    if (timeBounds) {
      summary.timeBounds = timeBounds;
      summary.expiration = timeBounds.maxTime === '0' ? 'none' : timeBounds.maxTime;
    } else {
      summary.expiration = 'none';
    }

    return summary;
  } catch (error) {
    throw mapStellarError(error);
  }
}
