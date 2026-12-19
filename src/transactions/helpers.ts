import { TransactionBuilder, Asset, Operation, Account, BASE_FEE } from '@stellar/stellar-sdk';
import { getNetwork, NetworkName } from '../network';
import { mapStellarError } from '../errors';

/**
 * Parameters for building a single Stellar payment transaction.
 *
 * @example
 * ```ts
 * import type { BuildPaymentParams } from 'astral-loom-kit';
 *
 * const params: BuildPaymentParams = {
 *   source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
 *   sourceSequence: '100',
 *   destination: 'GDJTCF62UUYSAFAVIXHPRBR4AUZV6NYJR75INVDXLLRZLZQ62S44443R',
 *   assetCode: 'XLM',
 *   amount: '10',
 *   network: 'testnet',
 * };
 * ```
 */
export interface BuildPaymentParams {
  /** Source account public key (G...). */
  source: string;
  /** Current sequence number of the source account as a string. */
  sourceSequence: string;
  /** Destination account public key (G...). */
  destination: string;
  /** Asset code, for example `XLM` or `USDC`. */
  assetCode: string;
  /** Asset issuer public key. Omit for native XLM. */
  assetIssuer?: string;
  /** Amount to send as a decimal string. */
  amount: string;
  /** Target Stellar network name. */
  network: NetworkName;
  /** Optional transaction fee in stroops. Defaults to the network base fee. */
  fee?: string;
}

/**
 * Builds an unsigned Stellar payment transaction.
 *
 * @param params - Payment parameters.
 * @returns An unsigned Stellar transaction with one payment operation.
 * @throws {MappedError} A mapped Stellar error when the transaction cannot be built.
 *
 * @example
 * ```ts
 * import { buildPayment } from 'astral-loom-kit';
 *
 * const tx = buildPayment({
 *   source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
 *   sourceSequence: '100',
 *   destination: 'GDJTCF62UUYSAFAVIXHPRBR4AUZV6NYJR75INVDXLLRZLZQ62S44443R',
 *   assetCode: 'XLM',
 *   amount: '10',
 *   network: 'testnet',
 * });
 * console.log(tx.operations[0].type);
 * ```
 */
export function buildPayment(params: BuildPaymentParams) {
  try {
    const { source, sourceSequence, destination, assetCode, assetIssuer, amount, network, fee } =
      params;
    const networkConfig = getNetwork(network);

    const asset =
      assetCode.toUpperCase() === 'XLM' && !assetIssuer
        ? Asset.native()
        : new Asset(assetCode, assetIssuer!);

    const account = new Account(source, sourceSequence);

    const transaction = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    })
      .addOperation(
        Operation.payment({
          destination,
          asset,
          amount,
        }),
      )
      .setTimeout(0) // Good default for building without immediate submission
      .build();

    return transaction;
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * Parameters for building a Stellar trustline transaction.
 *
 * @example
 * ```ts
 * import type { BuildTrustlineParams } from 'astral-loom-kit';
 *
 * const params: BuildTrustlineParams = {
 *   source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
 *   sourceSequence: '100',
 *   assetCode: 'USDC',
 *   assetIssuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
 *   network: 'testnet',
 * };
 * ```
 */
export interface BuildTrustlineParams {
  /** Source account public key (G...). */
  source: string;
  /** Current sequence number of the source account as a string. */
  sourceSequence: string;
  /** Asset code for the trustline. */
  assetCode: string;
  /** Asset issuer public key. */
  assetIssuer: string;
  /** Optional trustline limit as a decimal string. */
  limit?: string;
  /** Target Stellar network name. */
  network: NetworkName;
  /** Optional transaction fee in stroops. Defaults to the network base fee. */
  fee?: string;
}

/**
 * Builds an unsigned Stellar change-trust transaction.
 *
 * @param params - Trustline parameters.
 * @returns An unsigned Stellar transaction with one changeTrust operation.
 * @throws {MappedError} A mapped Stellar error when the transaction cannot be built.
 *
 * @example
 * ```ts
 * import { buildTrustline } from 'astral-loom-kit';
 *
 * const tx = buildTrustline({
 *   source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
 *   sourceSequence: '100',
 *   assetCode: 'USDC',
 *   assetIssuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
 *   network: 'testnet',
 * });
 * console.log(tx.operations[0].type);
 * ```
 */
export function buildTrustline(params: BuildTrustlineParams) {
  try {
    const { source, sourceSequence, assetCode, assetIssuer, limit, network, fee } = params;
    const networkConfig = getNetwork(network);

    const asset = new Asset(assetCode, assetIssuer);
    const account = new Account(source, sourceSequence);

    const transaction = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    })
      .addOperation(
        Operation.changeTrust({
          asset,
          limit,
        }),
      )
      .setTimeout(0)
      .build();

    return transaction;
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * A destination and amount pair used in a batch payment.
 *
 * @example
 * ```ts
 * import type { BatchPaymentDestination } from 'astral-loom-kit';
 *
 * const destination: BatchPaymentDestination = {
 *   destination: 'GDJTCF62UUYSAFAVIXHPRBR4AUZV6NYJR75INVDXLLRZLZQ62S44443R',
 *   amount: '5',
 * };
 * ```
 */
export interface BatchPaymentDestination {
  /** Destination account public key (G...). */
  destination: string;
  /** Amount to send to this destination as a decimal string. */
  amount: string;
}

/**
 * Parameters for building a batch payment transaction.
 *
 * @example
 * ```ts
 * import type { BuildBatchPaymentParams } from 'astral-loom-kit';
 *
 * const params: BuildBatchPaymentParams = {
 *   source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
 *   sourceSequence: '100',
 *   assetCode: 'XLM',
 *   destinations: [{ destination: 'GDJTCF62UUYSAFAVIXHPRBR4AUZV6NYJR75INVDXLLRZLZQ62S44443R', amount: '5' }],
 *   network: 'testnet',
 * };
 * ```
 */
export interface BuildBatchPaymentParams {
  /** Source account public key (G...). */
  source: string;
  /** Current sequence number of the source account as a string. */
  sourceSequence: string;
  /** Asset code, for example `XLM` or `USDC`. */
  assetCode: string;
  /** Asset issuer public key. Omit for native XLM. */
  assetIssuer?: string;
  /** Destinations and amounts to include in the transaction. */
  destinations: BatchPaymentDestination[];
  /** Target Stellar network name. */
  network: NetworkName;
  /** Optional transaction fee in stroops. Defaults to the network base fee. */
  fee?: string;
}

/**
 * Builds an unsigned Stellar transaction with one payment per destination.
 *
 * @param params - Batch payment parameters.
 * @returns An unsigned Stellar transaction with multiple payment operations.
 * @throws {MappedError} A mapped Stellar error when the transaction cannot be built.
 *
 * @example
 * ```ts
 * import { buildBatchPayment } from 'astral-loom-kit';
 *
 * const tx = buildBatchPayment({
 *   source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
 *   sourceSequence: '100',
 *   assetCode: 'XLM',
 *   destinations: [
 *     { destination: 'GDJTCF62UUYSAFAVIXHPRBR4AUZV6NYJR75INVDXLLRZLZQ62S44443R', amount: '5' },
 *   ],
 *   network: 'testnet',
 * });
 * console.log(tx.operations.length);
 * ```
 */
export function buildBatchPayment(params: BuildBatchPaymentParams) {
  try {
    const { source, sourceSequence, assetCode, assetIssuer, destinations, network, fee } = params;
    const networkConfig = getNetwork(network);

    const asset =
      assetCode.toUpperCase() === 'XLM' && !assetIssuer
        ? Asset.native()
        : new Asset(assetCode, assetIssuer!);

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

    return builder.setTimeout(0).build();
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * Parameters for building a strict-receive path payment transaction.
 *
 * @example
 * ```ts
 * import type { BuildPathPaymentParams } from 'astral-loom-kit';
 *
 * const params: BuildPathPaymentParams = {
 *   source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
 *   sourceSequence: '100',
 *   sendAssetCode: 'XLM',
 *   sendMax: '10',
 *   destination: 'GDJTCF62UUYSAFAVIXHPRBR4AUZV6NYJR75INVDXLLRZLZQ62S44443R',
 *   destAssetCode: 'XLM',
 *   destAmount: '10',
 *   network: 'testnet',
 * };
 * ```
 */
export interface BuildPathPaymentParams {
  /** Source account public key (G...). */
  source: string;
  /** Current sequence number of the source account as a string. */
  sourceSequence: string;
  /** Asset code sent by the source account. */
  sendAssetCode: string;
  /** Issuer of the sent asset. Omit for native XLM. */
  sendAssetIssuer?: string;
  /** Maximum amount of the sent asset to spend. */
  sendMax: string;
  /** Destination account public key (G...). */
  destination: string;
  /** Asset code to deliver to the destination. */
  destAssetCode: string;
  /** Issuer of the delivered asset. Omit for native XLM. */
  destAssetIssuer?: string;
  /** Exact amount of the destination asset to deliver. */
  destAmount: string;
  /** Optional intermediate assets for the conversion path. */
  path?: Asset[];
  /** Target Stellar network name. */
  network: NetworkName;
  /** Optional transaction fee in stroops. Defaults to the network base fee. */
  fee?: string;
}

/**
 * Builds an unsigned Stellar strict-receive path payment transaction.
 *
 * @param params - Path payment parameters.
 * @returns An unsigned Stellar transaction with one pathPaymentStrictReceive operation.
 * @throws {MappedError} A mapped Stellar error when the transaction cannot be built.
 *
 * @example
 * ```ts
 * import { buildPathPayment } from 'astral-loom-kit';
 *
 * const tx = buildPathPayment({
 *   source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
 *   sourceSequence: '100',
 *   sendAssetCode: 'XLM',
 *   sendMax: '10',
 *   destination: 'GDJTCF62UUYSAFAVIXHPRBR4AUZV6NYJR75INVDXLLRZLZQ62S44443R',
 *   destAssetCode: 'XLM',
 *   destAmount: '10',
 *   network: 'testnet',
 * });
 * console.log(tx.operations[0].type);
 * ```
 */
export function buildPathPayment(params: BuildPathPaymentParams) {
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
    } = params;

    const networkConfig = getNetwork(network);

    const sendAsset =
      sendAssetCode.toUpperCase() === 'XLM' && !sendAssetIssuer
        ? Asset.native()
        : new Asset(sendAssetCode, sendAssetIssuer!);

    const destAsset =
      destAssetCode.toUpperCase() === 'XLM' && !destAssetIssuer
        ? Asset.native()
        : new Asset(destAssetCode, destAssetIssuer!);

    const account = new Account(source, sourceSequence);

    const transaction = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    })
      .addOperation(
        Operation.pathPaymentStrictReceive({
          sendAsset,
          sendMax,
          destination,
          destAsset,
          destAmount,
          path: path || [],
        }),
      )
      .setTimeout(0)
      .build();

    return transaction;
  } catch (error) {
    throw mapStellarError(error);
  }
}
