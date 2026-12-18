import { Address, StrKey, scValToNative, xdr } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { jsToScVal } from './helpers';

export interface AuthInvocationSummary {
  contractId: string;
  functionName: string;
  args: unknown[];
  subInvocations: AuthInvocationSummary[];
}

export type AuthInvocationInput =
  | xdr.SorobanAuthorizedInvocation
  | {
      contractId: string;
      functionName: string;
      args?: Array<xdr.ScVal | unknown>;
      subInvocations?: AuthInvocationInput[];
    };

export interface BuildAddressAuthEntryParams {
  address: string;
  nonce: string | number | bigint;
  signatureExpirationLedger: number;
  rootInvocation: AuthInvocationInput;
}

export interface InspectedAuthCredentials {
  type: string;
  address?: string;
  nonce?: string;
  signatureExpirationLedger?: number;
}

export interface InspectedAuthEntry extends AuthInvocationSummary {
  credentialType: string;
  address?: string;
  nonce?: string;
  signatureExpirationLedger?: number;
  credentials: InspectedAuthCredentials;
  rootInvocation: AuthInvocationSummary;
}

function toJsonSafe(value: unknown): unknown {
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (Array.isArray(value)) {
    return value.map(toJsonSafe);
  }
  if (value instanceof Map) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of value.entries()) {
      out[String(key)] = toJsonSafe(entry);
    }
    return out;
  }
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const out: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(value)) {
        out[key] = toJsonSafe(entry);
      }
      return out;
    }
  }
  return value;
}

function summarizeInvocation(invocation: xdr.SorobanAuthorizedInvocation): AuthInvocationSummary {
  const fn = invocation.function;
  const subInvocations = (invocation.subInvocations ?? []).map(summarizeInvocation);
  if (fn.type === 'sorobanAuthorizedFunctionTypeContractFn') {
    const contractFn = fn.contractFn;
    return {
      contractId: Address.fromScAddress(contractFn.contractAddress).toString(),
      functionName: contractFn.functionName.toString(),
      args: contractFn.args.map((arg) => toJsonSafe(scValToNative(arg))),
      subInvocations,
    };
  }
  return {
    contractId: '',
    functionName: fn.type,
    args: [],
    subInvocations,
  };
}

function parseNonce(nonce: string | number | bigint): bigint {
  let value: bigint;
  if (typeof nonce === 'bigint') {
    value = nonce;
  } else if (typeof nonce === 'number') {
    if (!Number.isSafeInteger(nonce)) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'nonce must be an integer.');
    }
    value = BigInt(nonce);
  } else if (typeof nonce === 'string' && /^\d+$/.test(nonce.trim())) {
    value = BigInt(nonce.trim());
  } else {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'nonce must be a non-negative integer.',
    );
  }
  if (value < 0n || value > (1n << 63n) - 1n) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'nonce must be a non-negative int64 value.',
    );
  }
  return value;
}

function isValidAddress(address: string): boolean {
  return (
    StrKey.isValidEd25519PublicKey(address) ||
    StrKey.isValidContract(address) ||
    StrKey.isValidMed25519PublicKey(address)
  );
}

function toXdrInvocation(input: AuthInvocationInput): xdr.SorobanAuthorizedInvocation {
  if (input instanceof xdr.SorobanAuthorizedInvocation) {
    return input;
  }
  if (!input || typeof input !== 'object' || !('contractId' in input)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'rootInvocation must be a SorobanAuthorizedInvocation or invocation summary.',
    );
  }
  if (!StrKey.isValidContract(input.contractId)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `Invalid Soroban contract ID: ${String(input.contractId)}`,
    );
  }
  if (typeof input.functionName !== 'string' || !input.functionName.trim()) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'functionName must be a non-empty string.',
    );
  }
  const args = (input.args ?? []).map((arg) => (xdr.ScVal.is(arg) ? arg : jsToScVal(arg)));
  const subInvocations = (input.subInvocations ?? []).map(toXdrInvocation);
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(input.contractId).toScAddress(),
        functionName: input.functionName.trim(),
        args,
      }),
    ),
    subInvocations,
  });
}

/**
 * Builds a Soroban authorization entry with address credentials.
 */
export function buildAddressAuthEntry(
  params: BuildAddressAuthEntryParams,
): xdr.SorobanAuthorizationEntry {
  try {
    const { address, nonce, signatureExpirationLedger, rootInvocation } = params;
    if (typeof address !== 'string' || !isValidAddress(address)) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'address must be a valid Stellar address StrKey.',
      );
    }
    const parsedNonce = parseNonce(nonce);
    if (
      !Number.isInteger(signatureExpirationLedger) ||
      signatureExpirationLedger <= 0 ||
      signatureExpirationLedger > 0xffffffff
    ) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'signatureExpirationLedger must be a positive uint32 ledger.',
      );
    }
    const invocation = toXdrInvocation(rootInvocation);
    const credentials = xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(address).toScAddress(),
        nonce: parsedNonce,
        signatureExpirationLedger,
        signature: xdr.ScVal.scvVoid(),
      }),
    );
    return new xdr.SorobanAuthorizationEntry({
      credentials,
      rootInvocation: invocation,
    });
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * Decodes a Soroban authorization entry (XDR base64 or XDR object) into a
 * JSON-safe summary with recursively decoded invocation trees.
 */
export function inspectAuthEntry(
  entryOrXdr: xdr.SorobanAuthorizationEntry | string,
): InspectedAuthEntry {
  try {
    let entry: xdr.SorobanAuthorizationEntry;
    if (typeof entryOrXdr === 'string') {
      try {
        entry = xdr.SorobanAuthorizationEntry.fromXDR(entryOrXdr, 'base64');
      } catch (error) {
        throw new StellarKitError(
          StellarErrorCode.TRANSACTION_MALFORMED,
          'Authorization entry XDR could not be decoded.',
          error,
        );
      }
    } else if (entryOrXdr instanceof xdr.SorobanAuthorizationEntry) {
      entry = entryOrXdr;
    } else {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'entryOrXdr must be a SorobanAuthorizationEntry or base64 XDR string.',
      );
    }

    const credentials = entry.credentials;
    const credentialsInfo: InspectedAuthCredentials = { type: credentials.type };
    if (credentials.type === 'sorobanCredentialsAddress') {
      const addressCredentials = credentials.address;
      credentialsInfo.address = Address.fromScAddress(addressCredentials.address).toString();
      credentialsInfo.nonce = addressCredentials.nonce.toString();
      credentialsInfo.signatureExpirationLedger = addressCredentials.signatureExpirationLedger;
    } else if (credentials.type === 'sorobanCredentialsAddressV2') {
      const addressCredentials = credentials.addressV2;
      credentialsInfo.address = Address.fromScAddress(addressCredentials.address).toString();
      credentialsInfo.nonce = addressCredentials.nonce.toString();
      credentialsInfo.signatureExpirationLedger = addressCredentials.signatureExpirationLedger;
    }

    const rootInvocation = summarizeInvocation(entry.rootInvocation);
    return {
      ...credentialsInfo,
      credentialType: credentials.type,
      credentials: credentialsInfo,
      rootInvocation,
      contractId: rootInvocation.contractId,
      functionName: rootInvocation.functionName,
      args: rootInvocation.args,
      subInvocations: rootInvocation.subInvocations,
    };
  } catch (error) {
    throw mapStellarError(error);
  }
}
