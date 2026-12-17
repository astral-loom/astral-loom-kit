import {
  TransactionBuilder,
  Transaction,
  Asset,
  Operation,
  Account,
  MuxedAccount,
  StrKey,
  BASE_FEE,
  Memo,
} from '@stellar/stellar-sdk';
import { getNetwork, NetworkName } from '../network';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import type { WalletAdapter } from '../wallets/adapters';
import { verifyTransactionNetwork } from './validation';

/** Default transaction timeout in seconds (3 minutes). Pass `0` explicitly for no expiration. */
export const DEFAULT_TX_TIMEOUT = 180;

/** Maximum number of operations Stellar allows in a single transaction. */
export const MAX_OPERATIONS_PER_TX = 100;

/** Maximum fractional decimal places supported by Stellar amounts (1 stroop = 10^-7). */
export const MAX_STELLAR_DECIMALS = 7;

/** Maximum signed 64-bit stroop amount supported by Stellar (`2^63 - 1`). */
export const MAX_STELLAR_STROOPS = 9_223_372_036_854_775_807n;

const STRICT_STELLAR_AMOUNT_RE = /^\d+(?:\.\d{1,7})?$/;

export interface ValidateStellarAmountOptions {
  /** Allow exact zero amounts (`'0'`, `'0.0'`, etc.), e.g. for trustline removal. Defaults to `false`. */
  allowZero?: boolean;
  /** Parameter name included in validation error messages. Defaults to `'amount'`. */
  fieldName?: string;
}

/**
 * Validates a Stellar amount string against strict decimal formatting and stroop
 * bounds. Rejects non-strings, whitespace-padded strings, scientific notation,
 * `NaN`, `Infinity`, negative values, zero (unless `allowZero: true`), and
 * values with more than 7 decimal places.
 */
export function validateStellarAmount(
  amount: string,
  options: ValidateStellarAmountOptions = {},
): string {
  const { allowZero = false, fieldName = 'amount' } = options;

  if (typeof amount !== 'string' || amount.length === 0) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid ${fieldName}: expected a non-empty decimal string.`,
    );
  }

  if (amount !== amount.trim() || /\s/.test(amount)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid ${fieldName} "${amount}": amount must not contain whitespace.`,
    );
  }

  if (/^(?:[+-]?nan|[+-]?infinity)$/i.test(amount)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid ${fieldName} "${amount}": non-finite values are not allowed.`,
    );
  }

  if (/[eE]/.test(amount)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid ${fieldName} "${amount}": scientific notation is not allowed.`,
    );
  }

  if (amount.startsWith('-')) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid ${fieldName} "${amount}": negative amounts are not allowed.`,
    );
  }

  if (amount.includes('.')) {
    const parts = amount.split('.');
    if (parts.length === 2 && parts[1].length > MAX_STELLAR_DECIMALS) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        `Invalid ${fieldName} "${amount}": Stellar supports at most ${MAX_STELLAR_DECIMALS} decimal places.`,
      );
    }
  }

  if (!STRICT_STELLAR_AMOUNT_RE.test(amount)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid ${fieldName} "${amount}": expected a positive decimal string with up to ${MAX_STELLAR_DECIMALS} decimal places.`,
    );
  }

  const [intPart, fracPart = ''] = amount.split('.');
  const stroops = BigInt(intPart) * 10_000_000n + BigInt(fracPart.padEnd(7, '0'));

  if (stroops === 0n && !allowZero) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid ${fieldName} "${amount}": amount must be greater than zero.`,
    );
  }

  if (stroops > MAX_STELLAR_STROOPS) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid ${fieldName} "${amount}": exceeds the maximum Stellar int64 stroop amount.`,
    );
  }

  return amount;
}

function assertValidSourceAddress(source: string, fieldName = 'source'): void {
  if (
    typeof source !== 'string' ||
    (!StrKey.isValidEd25519PublicKey(source) && !StrKey.isValidMed25519PublicKey(source))
  ) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid ${fieldName} address "${String(source)}": expected a valid Stellar G... or M... StrKey.`,
    );
  }
}

function assertValidDestinationAddress(
  destination: string,
  allowMuxed: boolean,
  fieldName = 'destination',
): void {
  const valid =
    typeof destination === 'string' &&
    (StrKey.isValidEd25519PublicKey(destination) ||
      (allowMuxed && StrKey.isValidMed25519PublicKey(destination)));

  if (!valid) {
    const expected = allowMuxed
      ? 'a valid Stellar G... or M... StrKey'
      : 'a valid Stellar G... Ed25519 public key';
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid ${fieldName} address "${String(destination)}": expected ${expected}.`,
    );
  }
}

function assertValidAssetIssuer(assetIssuer: string, fieldName = 'assetIssuer'): void {
  if (typeof assetIssuer !== 'string' || !StrKey.isValidEd25519PublicKey(assetIssuer)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid ${fieldName} address "${String(assetIssuer)}": expected a valid Stellar G... Ed25519 public key.`,
    );
  }
}

function createSourceAccount(source: string, sourceSequence: string): Account | MuxedAccount {
  if (StrKey.isValidMed25519PublicKey(source)) {
    return MuxedAccount.fromAddress(source, sourceSequence);
  }
  return new Account(source, sourceSequence);
}

function resolveAsset(
  assetCode: string,
  assetIssuer?: string,
  issuerFieldName = 'assetIssuer',
): Asset {
  if (typeof assetCode !== 'string' || !assetCode.trim()) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Asset code must be a non-empty string.',
    );
  }
  const normalized = assetCode.trim();
  if (
    (normalized.toUpperCase() === 'XLM' || normalized.toLowerCase() === 'native') &&
    assetIssuer === undefined
  ) {
    return Asset.native();
  }
  if (assetIssuer === undefined || assetIssuer === '') {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Asset issuer (${issuerFieldName}) is required for non-native asset "${assetCode}".`,
    );
  }
  assertValidAssetIssuer(assetIssuer, issuerFieldName);
  return new Asset(normalized, assetIssuer);
}

function applyTimeoutAndMemo(
  builder: TransactionBuilder,
  timeout?: number,
  memo?: Memo,
): Transaction {
  if (memo) {
    builder.addMemo(memo);
  }
  return builder.setTimeout(timeout ?? DEFAULT_TX_TIMEOUT).build();
}

export interface CommonTxParams {
  source: string;
  sourceSequence: string;
  network: NetworkName;
  fee?: string;
  /** Transaction timeout in seconds. Defaults to 180s. Pass 0 for infinite timeout. */
  timeout?: number;
  /** Optional Stellar transaction memo. */
  memo?: Memo;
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

    assertValidSourceAddress(source, 'source');
    assertValidDestinationAddress(destination, true, 'destination');
    validateStellarAmount(amount, { fieldName: 'amount' });

    const networkConfig = getNetwork(network);
    const asset = resolveAsset(assetCode, assetIssuer, 'assetIssuer');
    const account = createSourceAccount(source, sourceSequence);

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

    return applyTimeoutAndMemo(builder, timeout, memo);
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

    assertValidSourceAddress(source, 'source');
    assertValidDestinationAddress(destination, false, 'destination');
    validateStellarAmount(startingBalance, { fieldName: 'startingBalance' });

    const networkConfig = getNetwork(network);
    const account = createSourceAccount(source, sourceSequence);

    const builder = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    }).addOperation(
      Operation.createAccount({
        destination,
        startingBalance,
      }),
    );

    return applyTimeoutAndMemo(builder, timeout, memo);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildTrustlineParams extends CommonTxParams {
  assetCode: string;
  assetIssuer: string;
  limit?: string;
}

export function buildTrustline(params: BuildTrustlineParams): Transaction {
  try {
    const { source, sourceSequence, assetCode, assetIssuer, limit, network, fee, timeout, memo } =
      params;

    assertValidSourceAddress(source, 'source');
    assertValidAssetIssuer(assetIssuer, 'assetIssuer');
    if (limit !== undefined) {
      validateStellarAmount(limit, { allowZero: true, fieldName: 'limit' });
    }

    const networkConfig = getNetwork(network);
    const asset = new Asset(assetCode, assetIssuer);
    const account = createSourceAccount(source, sourceSequence);

    const builder = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    }).addOperation(
      Operation.changeTrust({
        asset,
        limit,
      }),
    );

    return applyTimeoutAndMemo(builder, timeout, memo);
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
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Batch payment requires at least one destination.',
      );
    }
    if (destinations.length > MAX_OPERATIONS_PER_TX) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        `Batch payment supports at most ${MAX_OPERATIONS_PER_TX} destinations per transaction (received ${destinations.length}).`,
      );
    }

    assertValidSourceAddress(source, 'source');

    for (let i = 0; i < destinations.length; i++) {
      const dest = destinations[i];
      assertValidDestinationAddress(dest?.destination, true, `destinations[${i}].destination`);
      validateStellarAmount(dest?.amount, { fieldName: `destinations[${i}].amount` });
    }

    const networkConfig = getNetwork(network);
    const asset = resolveAsset(assetCode, assetIssuer, 'assetIssuer');
    const account = createSourceAccount(source, sourceSequence);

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

    return applyTimeoutAndMemo(builder, timeout, memo);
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

    assertValidSourceAddress(source, 'source');
    assertValidDestinationAddress(destination, true, 'destination');
    validateStellarAmount(sendMax, { fieldName: 'sendMax' });
    validateStellarAmount(destAmount, { fieldName: 'destAmount' });

    const networkConfig = getNetwork(network);
    const sendAsset = resolveAsset(sendAssetCode, sendAssetIssuer, 'sendAssetIssuer');
    const destAsset = resolveAsset(destAssetCode, destAssetIssuer, 'destAssetIssuer');
    const account = createSourceAccount(source, sourceSequence);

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

    return applyTimeoutAndMemo(builder, timeout, memo);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildAndSignTransactionParams {
  /** Builder callback returning an unsigned Stellar Transaction or base64 XDR string. */
  build: () => Transaction | string | Promise<Transaction | string>;
  /** Wallet adapter used to sign the built transaction. */
  adapter: WalletAdapter;
  /** Target Stellar network for signing. */
  network: NetworkName;
}

export interface BuildAndSignResult {
  transaction: Transaction;
  signedXdr: string;
}

/**
 * Convenience helper that builds a transaction, verifies its network passphrase
 * against `network`, and signs it with the provided wallet adapter in a single call.
 */
export async function buildAndSignTransaction(
  params: BuildAndSignTransactionParams,
): Promise<BuildAndSignResult> {
  try {
    const { build, adapter, network } = params;
    // Validate network upfront before invoking builder or wallet prompt
    getNetwork(network);
    const built = await build();
    const transaction = verifyTransactionNetwork(built, network) as Transaction;
    const signedXdr = await adapter.signTransaction(transaction, network);
    return { transaction, signedXdr };
  } catch (error) {
    throw mapStellarError(error);
  }
}
