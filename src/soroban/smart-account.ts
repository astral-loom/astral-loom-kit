import {
  Account,
  Address,
  BASE_FEE,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { getNetwork } from '../network';
import { DEFAULT_TX_TIMEOUT } from '../transactions/helpers';
import {
  buildInvokeContractTx,
  simulateContractCall,
  type PrepareContractTxParams,
} from './helpers';

const MAX_INT64 = 9_223_372_036_854_775_807n;
const MAX_UINT32 = 4_294_967_295;

export interface SmartAccountAuthEntryParams {
  /** `C...` contract account ID that implements custom `__check_auth` policies. */
  contractAccountId: string;
  /** Root authorization invocation tree being authorized by the smart account. */
  rootInvocation: xdr.SorobanAuthorizedInvocation;
  /** Arbitrary custom signature payload (e.g. multi-sig vector, WebAuthn struct, session key proof). */
  signatureScVal: xdr.ScVal;
  /** Contract account nonce (int64). */
  nonce: bigint | number | string;
  /** Ledger sequence after which this signature is no longer valid (uint32). */
  expirationLedger: number;
}

export interface BuildSmartAccountRootInvocationParams {
  contractId: string;
  method: string;
  args?: xdr.ScVal[];
}

function invalidInput(message: string): StellarKitError {
  return new StellarKitError(StellarErrorCode.INVALID_INPUT, message);
}

function normalizeNonce(nonce: bigint | number | string): bigint {
  let value: bigint;
  try {
    if (typeof nonce === 'number' && !Number.isInteger(nonce)) {
      throw new Error('non-integer');
    }
    value = BigInt(nonce);
  } catch {
    throw invalidInput('Smart account nonce must be an integer value.');
  }
  if (value < 0n || value > MAX_INT64) {
    throw invalidInput('Smart account nonce must fit in a non-negative int64.');
  }
  return value;
}

function validateExpirationLedger(expirationLedger: number): number {
  if (
    typeof expirationLedger !== 'number' ||
    !Number.isInteger(expirationLedger) ||
    expirationLedger <= 0 ||
    expirationLedger > MAX_UINT32
  ) {
    throw invalidInput('Smart account expirationLedger must be a positive uint32 integer.');
  }
  return expirationLedger;
}

/**
 * Builds the root `SorobanAuthorizedInvocation` for a contract invocation.
 * Useful as a default when calling `buildSmartAccountAuthEntry` directly.
 */
export function buildSmartAccountRootInvocation(
  params: BuildSmartAccountRootInvocationParams,
): xdr.SorobanAuthorizedInvocation {
  try {
    const { contractId, method, args = [] } = params;
    if (!StrKey.isValidContract(contractId)) {
      throw invalidInput(`Invalid Soroban contract ID: ${contractId}`);
    }
    if (!method || !method.trim()) {
      throw invalidInput('Contract method name must be a non-empty string.');
    }
    const contractAddress = new Address(contractId).toScAddress();
    const invokeArgs = new xdr.InvokeContractArgs({
      contractAddress,
      functionName: method.trim(),
      args,
    });
    return new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(invokeArgs),
      subInvocations: [],
    });
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * Builds a `SorobanAuthorizationEntry` for a smart-account contract address
 * (`C...`) with an arbitrary custom `ScVal` signature payload.
 */
export function buildSmartAccountAuthEntry(
  params: SmartAccountAuthEntryParams,
): xdr.SorobanAuthorizationEntry {
  try {
    const { contractAccountId, rootInvocation, signatureScVal, nonce, expirationLedger } = params;

    if (typeof contractAccountId !== 'string' || !StrKey.isValidContract(contractAccountId)) {
      throw invalidInput(`Invalid smart-account contract ID: ${String(contractAccountId)}`);
    }
    if (!(rootInvocation instanceof xdr.SorobanAuthorizedInvocation)) {
      throw invalidInput('rootInvocation must be an xdr.SorobanAuthorizedInvocation instance.');
    }
    if (!(signatureScVal instanceof xdr.ScVal)) {
      throw invalidInput('signatureScVal must be an xdr.ScVal instance.');
    }

    const normalizedNonce = normalizeNonce(nonce);
    const validatedExpirationLedger = validateExpirationLedger(expirationLedger);
    const contractAddress = new Address(contractAccountId).toScAddress();

    const addressCredentials = new xdr.SorobanAddressCredentials({
      address: contractAddress,
      nonce: normalizedNonce,
      signatureExpirationLedger: validatedExpirationLedger,
      signature: signatureScVal,
    });
    const credentials = xdr.SorobanCredentials.sorobanCredentialsAddress(addressCredentials);

    return new xdr.SorobanAuthorizationEntry({
      credentials,
      rootInvocation,
    });
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface PrepareSmartAccountTxParams extends PrepareContractTxParams {
  /** Smart-account contract address (`C...`) that signs the invocation. */
  contractAccountId: string;
  /** Custom smart-account signature payload encoded as `xdr.ScVal`. */
  signatureScVal: xdr.ScVal;
  /** Smart-account nonce (int64). */
  nonce: bigint | number | string;
  /** Ledger sequence after which the smart-account signature expires. */
  expirationLedger: number;
  /** Optional custom root invocation. Defaults to the root contract call itself. */
  rootInvocation?: xdr.SorobanAuthorizedInvocation;
}

/**
 * Builds, simulates, attaches smart-account authorization, and assembles a
 * Soroban contract invocation transaction ready for signing.
 */
export async function prepareSmartAccountTx(
  params: PrepareSmartAccountTxParams,
): Promise<Transaction> {
  try {
    const {
      contractAccountId,
      signatureScVal,
      nonce,
      expirationLedger,
      rootInvocation,
      contractId,
      method,
      args,
      source,
      sourceSequence,
      network,
      fee,
      timeout,
      memo,
    } = params;

    if (typeof contractAccountId !== 'string' || !StrKey.isValidContract(contractAccountId)) {
      throw invalidInput(`Invalid smart-account contract ID: ${String(contractAccountId)}`);
    }

    const baseTx = buildInvokeContractTx(params);
    const baseOp = baseTx.operations[0];
    if (!baseOp || baseOp.type !== 'invokeHostFunction') {
      throw invalidInput('Smart-account transaction must contain an invokeHostFunction operation.');
    }

    const effectiveRootInvocation =
      rootInvocation ??
      buildSmartAccountRootInvocation({
        contractId,
        method,
        ...(args === undefined ? {} : { args }),
      });

    const authEntry = buildSmartAccountAuthEntry({
      contractAccountId,
      rootInvocation: effectiveRootInvocation,
      signatureScVal,
      nonce,
      expirationLedger,
    });

    const networkConfig = getNetwork(
      network,
      params.rpcUrl ? { rpcUrl: params.rpcUrl } : undefined,
    );
    const account = new Account(source, sourceSequence);
    const builder = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    }).addOperation(
      Operation.invokeHostFunction({
        func: baseOp.func,
        auth: [authEntry],
      }),
    );
    if (memo) {
      builder.addMemo(memo);
    }
    const unsignedTx = builder.setTimeout(timeout ?? DEFAULT_TX_TIMEOUT).build();

    const simulation = await simulateContractCall({
      transaction: unsignedTx,
      network,
      server: params.server,
      rpcUrl: params.rpcUrl,
      signal: params.signal,
      timeoutMs: params.timeoutMs,
      hooks: params.hooks,
      contractId,
      method,
    });

    if (simulation.status === 'restore') {
      throw new StellarKitError(
        StellarErrorCode.RESTORE_REQUIRED,
        'Soroban contract data has expired and must be restored before invocation.',
        simulation.simulation,
      );
    }

    return rpc.assembleTransaction(unsignedTx, simulation.simulation).build();
  } catch (error) {
    throw mapStellarError(error);
  }
}
