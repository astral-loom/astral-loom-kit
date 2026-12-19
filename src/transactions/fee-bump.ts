import {
  BASE_FEE,
  FeeBumpTransaction,
  StrKey,
  Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { NetworkName, getNetwork } from '../network';

export interface BuildFeeBumpTransactionParams {
  /** Account that pays the fee bump transaction fee. */
  feeSource: string;
  /** Maximum fee per operation in stroops. */
  maxFee: string | number | bigint;
  /** Signed inner transaction or its base64 XDR encoding. */
  innerTransaction: Transaction | FeeBumpTransaction | string;
  /** Stellar network passphrase to use. */
  network: NetworkName;
}

function parseFee(value: string | number | bigint): bigint {
  if (typeof value === 'bigint') {
    if (value < 0n) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'maxFee must be non-negative.');
    }
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'maxFee must be a non-negative safe integer.',
      );
    }
    return BigInt(value);
  }
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'maxFee must be a non-negative integer string.',
    );
  }
  return BigInt(value.trim());
}

/**
 * Wraps a signed inner transaction in a fee bump transaction paid by `feeSource`.
 * Rejects malformed or already fee-bumped inner envelopes and fees below the
 * Stellar minimum per-operation fee.
 */
export function buildFeeBumpTransaction(params: BuildFeeBumpTransactionParams): FeeBumpTransaction {
  try {
    const { feeSource, maxFee, innerTransaction, network } = params;
    if (!StrKey.isValidEd25519PublicKey(feeSource)) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'feeSource must be a valid Ed25519 public key.',
      );
    }
    const fee = parseFee(maxFee);
    if (fee < BigInt(BASE_FEE)) {
      throw new StellarKitError(
        StellarErrorCode.INSUFFICIENT_FEE,
        `maxFee must be at least ${BASE_FEE} stroops per operation.`,
      );
    }

    const networkConfig = getNetwork(network);
    let inner: Transaction | FeeBumpTransaction;
    if (typeof innerTransaction === 'string') {
      try {
        inner = TransactionBuilder.fromXDR(innerTransaction, networkConfig.networkPassphrase);
      } catch (error) {
        throw new StellarKitError(
          StellarErrorCode.TRANSACTION_MALFORMED,
          'innerTransaction XDR could not be decoded.',
          error,
        );
      }
    } else {
      inner = innerTransaction;
    }

    if (inner instanceof FeeBumpTransaction || inner instanceof Transaction === false) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        inner instanceof FeeBumpTransaction
          ? 'Cannot wrap a FeeBumpTransaction inside another fee bump.'
          : 'innerTransaction must be a Transaction instance or base64 XDR string.',
      );
    }

    return TransactionBuilder.buildFeeBumpTransaction(
      feeSource,
      fee.toString(),
      inner,
      networkConfig.networkPassphrase,
    );
  } catch (error) {
    throw mapStellarError(error);
  }
}
