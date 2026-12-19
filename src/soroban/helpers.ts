import {
  Contract,
  TransactionBuilder,
  xdr,
  Account,
  BASE_FEE,
  nativeToScVal,
  scValToNative,
} from '@stellar/stellar-sdk';
import { getNetwork, NetworkName } from '../network';
import { mapStellarError } from '../errors';

/**
 * Parameters for building a Soroban contract invocation transaction.
 *
 * @example
 * ```ts
 * import { jsToScVal, type InvokeContractParams } from 'astral-loom-kit';
 *
 * const params: InvokeContractParams = {
 *   contractId: 'CAZUSJDKMQDCPW2Z4ZTBEH5DP3Q5LVJXODP6OGXUVB2XDAEK4BPVAZGS',
 *   method: 'increment',
 *   args: [jsToScVal(1)],
 *   source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
 *   sourceSequence: '100',
 *   network: 'testnet',
 * };
 * ```
 */
export interface InvokeContractParams {
  /** Contract address (C...) to invoke. */
  contractId: string;
  /** Contract method name to call. */
  method: string;
  /** Optional ScVal arguments passed to the method. */
  args?: xdr.ScVal[];
  /** Source account public key (G...). */
  source: string;
  /** Current sequence number of the source account as a string. */
  sourceSequence: string;
  /** Target Stellar network name. */
  network: NetworkName;
  /** Optional transaction fee in stroops. Defaults to the network base fee. */
  fee?: string;
}

/**
 * Builds a Soroban contract invocation transaction.
 * Note: This creates the transaction, but you typically need to simulate it
 * using SorobanRpc before signing and submitting.
 *
 * @param params - Contract invocation parameters.
 * @returns An unsigned Stellar transaction containing the invoke operation.
 * @throws {MappedError} A mapped Stellar error when the transaction cannot be built.
 *
 * @example
 * ```ts
 * import { buildInvokeContractTx, jsToScVal } from 'astral-loom-kit';
 *
 * const tx = buildInvokeContractTx({
 *   contractId: 'CAZUSJDKMQDCPW2Z4ZTBEH5DP3Q5LVJXODP6OGXUVB2XDAEK4BPVAZGS',
 *   method: 'increment',
 *   args: [jsToScVal(1)],
 *   source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
 *   sourceSequence: '100',
 *   network: 'testnet',
 * });
 * console.log(tx.operations.length);
 * ```
 */
export function buildInvokeContractTx(params: InvokeContractParams) {
  try {
    const { contractId, method, args = [], source, sourceSequence, network, fee } = params;
    const networkConfig = getNetwork(network);

    const contract = new Contract(contractId);
    const account = new Account(source, sourceSequence);

    const transaction = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    })
      .addOperation(contract.call(method, ...args))
      .setTimeout(0) // Should be updated post-simulation
      .build();

    return transaction;
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * Helper to convert common JS types to ScVal.
 *
 * @param val - JavaScript value to encode as an ScVal.
 * @returns The encoded ScVal value.
 *
 * @example
 * ```ts
 * import { jsToScVal } from 'astral-loom-kit';
 *
 * const value = jsToScVal(42);
 * console.log(value.type); // 'scvI32'
 * ```
 */
export function jsToScVal(val: unknown): xdr.ScVal {
  return nativeToScVal(val);
}

/**
 * Decode an ScVal into a friendly JavaScript value.
 *
 * This is a small wrapper over the Stellar SDK decoder used by
 * `diffSimulationFootprint` to display state change values.
 *
 * @param val - ScVal to decode.
 * @returns The decoded JavaScript value, typically a primitive, array, object or bigint.
 *
 * @example
 * ```ts
 * import { jsToScVal, scValToJs } from 'astral-loom-kit';
 *
 * const value = scValToJs(jsToScVal('hello'));
 * console.log(value); // 'hello'
 * ```
 */
export function scValToJs(val: xdr.ScVal): unknown {
  return scValToNative(val);
}
