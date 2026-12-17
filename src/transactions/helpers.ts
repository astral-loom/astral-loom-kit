import {
  TransactionBuilder,
  Transaction,
  Asset,
  Operation,
  Account,
  BASE_FEE,
  Memo,
} from '@stellar/stellar-sdk';
import { getNetwork, CustomNetworkName } from '../network';
import { mapStellarError } from '../errors';
import { invokeHookSafely, type StellarKitHooks } from '../observability/hooks';
import type { WalletAdapter } from '../wallets/adapters';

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
): Transaction {
  if (memo) {
    builder.addMemo(memo);
  }
  return builder.setTimeout(timeout ?? DEFAULT_TX_TIMEOUT).build();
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
    const networkConfig = getNetwork(network);

    const asset = new Asset(assetCode, assetIssuer);
    const account = new Account(source, sourceSequence);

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

    return applyTimeoutAndMemo(builder, timeout, memo);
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
