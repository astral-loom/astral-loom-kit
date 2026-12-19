import {
  TransactionBuilder,
  Transaction,
  Asset,
  Operation,
  Account,
  BASE_FEE,
  Memo,
  StrKey,
} from '@stellar/stellar-sdk';
import { getNetwork, CustomNetworkName } from '../network';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';
import { stroopsToXlm, xlmToStroops } from '../utils/amounts';
import { invokeHookSafely, type StellarKitHooks } from '../observability/hooks';
import type { WalletAdapter } from '../wallets/adapters';
import { assertWalletNetworkMatch } from '../wallets/network-guard';

/** Default transaction timeout in seconds (3 minutes). Pass `0` explicitly for no expiration. */
export const DEFAULT_TX_TIMEOUT = 180;

/** Maximum number of operations Stellar allows in a single transaction. */
export const MAX_OPERATIONS_PER_TX = 100;

function resolveAsset(assetCode: string, assetIssuer?: string): Asset {
  const normalized = assetCode.trim();
  if (
    (normalized.toUpperCase() === 'XLM' || normalized.toLowerCase() === 'native') &&
    !assetIssuer
  ) {
    return Asset.native();
  }
  if (!assetIssuer) {
    throw new Error(`Asset issuer is required for non-native asset "${assetCode}".`);
  }
  return new Asset(normalized, assetIssuer);
}

function applyTimeoutAndMemo(
  builder: TransactionBuilder,
  timeout?: number,
  memo?: Memo,
  preconditions?: TransactionPreconditionsInput,
): Transaction {
  if (memo) {
    builder.addMemo(memo);
  }
  return applyPreconditions(builder, preconditions, timeout).build();
}

export interface TransactionPreconditionsInput {
  ledgerBounds?: { minLedger: number; maxLedger: number } | undefined;
  minAccountSequence?: string | undefined;
  minAccountSequenceAge?: number | bigint | undefined;
  minAccountSequenceLedgerGap?: number | undefined;
  extraSigners?: string[] | undefined;
}

/** Apply CAP-21 constraints while preserving the existing 180-second timeout default. */
export function applyPreconditions(
  builder: TransactionBuilder,
  preconditions?: TransactionPreconditionsInput,
  timeout?: number,
): TransactionBuilder {
  try {
    const invalid = (message: string): never => {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, message);
    };
    const uint32 = (value: number, label: string): void => {
      if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff)
        invalid(`${label} must be a non-negative uint32.`);
    };
    const p = preconditions;
    if (p?.ledgerBounds !== undefined) {
      const { minLedger, maxLedger } = p.ledgerBounds;
      uint32(minLedger, 'minLedger');
      uint32(maxLedger, 'maxLedger');
      // Stellar reserves maxLedger=0 for an unbounded upper ledger.
      if (maxLedger !== 0 && minLedger > maxLedger) invalid('minLedger must not exceed maxLedger.');
    }
    if (
      p?.minAccountSequence !== undefined &&
      (typeof p.minAccountSequence !== 'string' ||
        !/^\d+$/.test(p.minAccountSequence) ||
        BigInt(p.minAccountSequence) > (1n << 63n) - 1n)
    )
      invalid('minAccountSequence must be a non-negative int64 decimal string.');
    if (p?.minAccountSequenceAge !== undefined) {
      const age = p.minAccountSequenceAge;
      if (
        (typeof age !== 'number' && typeof age !== 'bigint') ||
        (typeof age === 'number' && !Number.isSafeInteger(age)) ||
        age < 0 ||
        BigInt(age) > (1n << 64n) - 1n
      )
        invalid('minAccountSequenceAge must be a non-negative uint64 bigint or safe integer.');
    }
    if (p?.minAccountSequenceLedgerGap !== undefined)
      uint32(p.minAccountSequenceLedgerGap, 'minAccountSequenceLedgerGap');
    if (p?.extraSigners !== undefined) {
      if (
        !Array.isArray(p.extraSigners) ||
        p.extraSigners.length > 2 ||
        new Set(p.extraSigners).size !== p.extraSigners.length
      )
        invalid('extraSigners must contain at most two distinct signer keys.');
      for (const signer of p.extraSigners) {
        if (!StrKey.isValidEd25519PublicKey(signer) && !StrKey.isValidSignedPayload(signer))
          invalid('extraSigners must be valid G... or P... signer keys.');
      }
    }
    if (p?.ledgerBounds)
      builder.setLedgerbounds(p.ledgerBounds.minLedger, p.ledgerBounds.maxLedger);
    if (p?.minAccountSequence !== undefined) builder.setMinAccountSequence(p.minAccountSequence);
    if (p?.minAccountSequenceAge !== undefined)
      builder.setMinAccountSequenceAge(BigInt(p.minAccountSequenceAge));
    if (p?.minAccountSequenceLedgerGap !== undefined)
      builder.setMinAccountSequenceLedgerGap(p.minAccountSequenceLedgerGap);
    if (p?.extraSigners !== undefined) builder.setExtraSigners([...p.extraSigners]);
    return builder.setTimeout(timeout ?? DEFAULT_TX_TIMEOUT);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface CommonTxParams {
  source: string;
  sourceSequence: string;
  network: CustomNetworkName;
  fee?: string;
  /** Transaction timeout in seconds. Defaults to 180s. Pass 0 for infinite timeout. */
  timeout?: number;
  /** Optional Stellar transaction memo. */
  memo?: Memo;
  /** Optional CAP-21 transaction preconditions. */
  preconditions?: TransactionPreconditionsInput | undefined;
}

export interface BuildPaymentParams extends CommonTxParams {
  destination: string;
  assetCode: string;
  assetIssuer?: string;
  amount: string;
}

export function buildPayment(params: BuildPaymentParams): Transaction {
  try {
    const {
      source,
      sourceSequence,
      destination,
      assetCode,
      assetIssuer,
      amount,
      network,
      fee,
      timeout,
      memo,
    } = params;
    const networkConfig = getNetwork(network);
    const asset = resolveAsset(assetCode, assetIssuer);
    const account = new Account(source, sourceSequence);

    const builder = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    }).addOperation(
      Operation.payment({
        destination,
        asset,
        amount,
      }),
    );

    return applyTimeoutAndMemo(builder, timeout, memo, params.preconditions);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildCreateAccountParams extends CommonTxParams {
  destination: string;
  startingBalance: string;
}

/**
 * Builds a transaction containing a `createAccount` operation to fund and initialize
 * a new Stellar account on the ledger.
 */
export function buildCreateAccount(params: BuildCreateAccountParams): Transaction {
  try {
    const { source, sourceSequence, destination, startingBalance, network, fee, timeout, memo } =
      params;
    const networkConfig = getNetwork(network);
    const account = new Account(source, sourceSequence);

    const builder = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    }).addOperation(
      Operation.createAccount({
        destination,
        startingBalance,
      }),
    );

    return applyTimeoutAndMemo(builder, timeout, memo, params.preconditions);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildTrustlineParams extends CommonTxParams {
  assetCode: string;
  assetIssuer: string;
  limit?: string | undefined;
}

export function buildTrustline(params: BuildTrustlineParams): Transaction {
  try {
    const { source, sourceSequence, assetCode, assetIssuer, limit, network, fee, timeout, memo } =
      params;
    const networkConfig = getNetwork(network);

    const asset = new Asset(assetCode, assetIssuer);
    const account = new Account(source, sourceSequence);

    const builder = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    }).addOperation(
      Operation.changeTrust({
        asset,
        ...(limit !== undefined ? { limit } : {}),
      }),
    );

    return applyTimeoutAndMemo(builder, timeout, memo, params.preconditions);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BatchPaymentDestination {
  destination: string;
  amount: string;
}

export interface BuildBatchPaymentParams extends CommonTxParams {
  assetCode: string;
  assetIssuer?: string;
  destinations: BatchPaymentDestination[];
}

export function buildBatchPayment(params: BuildBatchPaymentParams): Transaction {
  try {
    const {
      source,
      sourceSequence,
      assetCode,
      assetIssuer,
      destinations,
      network,
      fee,
      timeout,
      memo,
    } = params;

    if (!Array.isArray(destinations) || destinations.length === 0) {
      throw new Error('Batch payment requires at least one destination.');
    }
    if (destinations.length > MAX_OPERATIONS_PER_TX) {
      throw new Error(
        `Batch payment supports at most ${MAX_OPERATIONS_PER_TX} destinations per transaction (received ${destinations.length}).`,
      );
    }

    const networkConfig = getNetwork(network);
    const asset = resolveAsset(assetCode, assetIssuer);
    const account = new Account(source, sourceSequence);

    const builder = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    });

    for (const dest of destinations) {
      builder.addOperation(
        Operation.payment({
          destination: dest.destination,
          asset,
          amount: dest.amount,
        }),
      );
    }

    return applyTimeoutAndMemo(builder, timeout, memo, params.preconditions);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildBatchPaymentChunkedParams extends BuildBatchPaymentParams {
  /** Operations per transaction, from 1 to 100. Defaults to 100. */
  chunkSize?: number;
}

export interface ChunkedBatchPayment {
  transactions: Transaction[];
  totalOperations: number;
  totalAmountStroops: bigint;
}

/** Build sequential chunks without submitting; sourceSequence is the current on-chain value. */
export function buildBatchPaymentChunked(
  params: BuildBatchPaymentChunkedParams,
): ChunkedBatchPayment {
  try {
    const chunkSize = params.chunkSize ?? MAX_OPERATIONS_PER_TX;
    if (!Number.isInteger(chunkSize) || chunkSize < 1 || chunkSize > MAX_OPERATIONS_PER_TX)
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'chunkSize must be an integer from 1 to 100.',
      );
    if (!Array.isArray(params.destinations) || params.destinations.length === 0)
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Chunked batch payment requires at least one destination.',
      );
    if (typeof params.sourceSequence !== 'string' || !/^\d+$/.test(params.sourceSequence))
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'sourceSequence must be a non-negative decimal string.',
      );
    const sequence = BigInt(params.sourceSequence);
    const count = Math.ceil(params.destinations.length / chunkSize);
    if (sequence + BigInt(count) > (1n << 63n) - 1n)
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Chunked transaction sequence exceeds int64.',
      );
    let totalAmountStroops = 0n;
    for (const destination of params.destinations) {
      const amount = xlmToStroops(destination.amount);
      if (amount <= 0n)
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'Payment amounts must be positive.',
        );
      totalAmountStroops += amount;
    }
    const transactions: Transaction[] = [];
    for (
      let offset = 0, index = 0;
      offset < params.destinations.length;
      offset += chunkSize, index++
    ) {
      transactions.push(
        buildBatchPayment({
          ...params,
          sourceSequence: (sequence + BigInt(index)).toString(),
          destinations: params.destinations.slice(offset, offset + chunkSize),
        }),
      );
    }
    return { transactions, totalOperations: params.destinations.length, totalAmountStroops };
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildPathPaymentParams extends CommonTxParams {
  sendAssetCode: string;
  sendAssetIssuer?: string;
  sendMax: string;
  destination: string;
  destAssetCode: string;
  destAssetIssuer?: string;
  destAmount: string;
  path?: Asset[];
}

export function buildPathPayment(params: BuildPathPaymentParams): Transaction {
  try {
    const {
      source,
      sourceSequence,
      sendAssetCode,
      sendAssetIssuer,
      sendMax,
      destination,
      destAssetCode,
      destAssetIssuer,
      destAmount,
      path,
      network,
      fee,
      timeout,
      memo,
    } = params;

    const networkConfig = getNetwork(network);
    const sendAsset = resolveAsset(sendAssetCode, sendAssetIssuer);
    const destAsset = resolveAsset(destAssetCode, destAssetIssuer);
    const account = new Account(source, sourceSequence);

    const builder = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    }).addOperation(
      Operation.pathPaymentStrictReceive({
        sendAsset,
        sendMax,
        destination,
        destAsset,
        destAmount,
        path: path || [],
      }),
    );

    return applyTimeoutAndMemo(builder, timeout, memo, params.preconditions);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildPathPaymentStrictSendParams extends CommonTxParams {
  sendAssetCode: string;
  sendAssetIssuer?: string;
  sendAmount: string;
  destination: string;
  destAssetCode: string;
  destAssetIssuer?: string;
  destMin: string;
  path?: Asset[];
}

/**
 * Builds a path payment transaction that sends an exact source amount and
 * requires at least `destMin` of the destination asset.
 */
export function buildPathPaymentStrictSend(params: BuildPathPaymentStrictSendParams): Transaction {
  try {
    const {
      source,
      sourceSequence,
      sendAssetCode,
      sendAssetIssuer,
      sendAmount,
      destination,
      destAssetCode,
      destAssetIssuer,
      destMin,
      path,
      network,
      fee,
      timeout,
      memo,
    } = params;

    if (xlmToStroops(sendAmount) <= 0n) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'sendAmount must be positive.');
    }
    if (xlmToStroops(destMin) <= 0n) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'destMin must be positive.');
    }

    const networkConfig = getNetwork(network);
    const sendAsset = resolveAsset(sendAssetCode, sendAssetIssuer);
    const destAsset = resolveAsset(destAssetCode, destAssetIssuer);
    const account = new Account(source, sourceSequence);

    const builder = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    }).addOperation(
      Operation.pathPaymentStrictSend({
        sendAsset,
        sendAmount,
        destination,
        destAsset,
        destMin,
        path: path || [],
      }),
    );

    return applyTimeoutAndMemo(builder, timeout, memo, params.preconditions);
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * Calculates a BigInt-exact slippage boundary for a quoted 7-decimal amount.
 * `min` floors the result; `max` rounds up.
 */
export function calculateSlippageBound(
  quotedAmount: string,
  slippageBps: number,
  mode: 'min' | 'max',
): string {
  try {
    if (mode !== 'min' && mode !== 'max') {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'mode must be "min" or "max".');
    }
    if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 10000) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'slippageBps must be an integer from 0 to 10000.',
      );
    }
    const quotedStroops = xlmToStroops(quotedAmount);
    if (quotedStroops <= 0n) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'quotedAmount must be positive.');
    }
    const denominator = 10000n;
    const bps = BigInt(slippageBps);
    const numerator = quotedStroops * (mode === 'min' ? denominator - bps : denominator + bps);
    const bound =
      mode === 'min' ? numerator / denominator : (numerator + denominator - 1n) / denominator;
    return stroopsToXlm(bound);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildAndSignTransactionParams {
  /** Builder callback returning an unsigned Stellar Transaction. */
  build: () => Transaction | Promise<Transaction>;
  /** Wallet adapter used to sign the built transaction. */
  adapter: WalletAdapter;
  /** Target Stellar network for signing. */
  network: CustomNetworkName;
  /** Optional observability lifecycle hooks. */
  hooks?: StellarKitHooks;
  /**
   * Ask the wallet which network it is on before anything is built or signed, and refuse with
   * `NETWORK_MISMATCH` when it differs from `network`. An adapter that cannot report its network
   * is not refused. Defaults to `false`.
   */
  strictNetworkCheck?: boolean;
}

export interface BuildAndSignResult {
  transaction: Transaction;
  signedXdr: string;
}

/**
 * Convenience helper that builds a transaction and signs it with the provided
 * wallet adapter in a single call.
 */
export async function buildAndSignTransaction(
  params: BuildAndSignTransactionParams,
): Promise<BuildAndSignResult> {
  const { hooks } = params;
  const startTime = hooks ? Date.now() : 0;
  try {
    const { build, adapter, network } = params;
    // Validate network upfront before invoking builder or wallet prompt
    getNetwork(network);
    if (params.strictNetworkCheck) {
      await assertWalletNetworkMatch(adapter, network);
    }
    const transaction = await build();
    const signedXdr = await adapter.signTransaction(transaction, network);
    return { transaction, signedXdr };
  } catch (error) {
    const mapped = mapStellarError(error);
    if (hooks?.onError) {
      invokeHookSafely(hooks.onError, {
        network: params.network,
        operation: 'buildAndSignTransaction',
        error: mapped,
        durationMs: Date.now() - startTime,
      });
    }
    throw mapped;
  }
}
