import { contract, xdr } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';

export type ContractSpecInput = contract.Spec | xdr.ScSpecEntry[] | string | Uint8Array;
export type ContractSpecArgs = unknown[] | Record<string, unknown>;

function resolveSpec(spec: ContractSpecInput): contract.Spec {
  if (typeof spec === 'object' && spec !== null && 'getFunc' in spec && 'entries' in spec) {
    return spec as contract.Spec;
  }
  try {
    return new contract.Spec(spec as xdr.ScSpecEntry[] | string | Uint8Array);
  } catch (error) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'Invalid contract spec: could not decode ScSpecEntry entries.',
      error,
    );
  }
}

function describeValue(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'bigint') return `bigint(${value.toString()})`;
  if (typeof value === 'string') return `string(${JSON.stringify(value)})`;
  if (typeof value === 'number' || typeof value === 'boolean')
    return `${typeof value}(${String(value)})`;
  if (Array.isArray(value)) return `array(length=${value.length})`;
  if (typeof value === 'object') {
    const ctor = (value as { constructor?: { name?: string } }).constructor?.name;
    return ctor ? `${ctor}` : 'object';
  }
  return typeof value;
}

function describeType(type: xdr.ScSpecTypeDef): string {
  const name = type.type.replace(/^scSpecType/, '');
  switch (type.type) {
    case 'scSpecTypeUdt':
      return `UDT ${String(type.udt.name)}`;
    case 'scSpecTypeOption':
      return `Option<${describeType(type.option.valueType)}>`;
    case 'scSpecTypeVec':
      return `Vec<${describeType(type.vec.elementType)}>`;
    case 'scSpecTypeMap':
      return `Map<${describeType(type.map.keyType)}, ${describeType(type.map.valueType)}>`;
    case 'scSpecTypeBytesN':
      return `BytesN<${type.bytesN.n}>`;
    default:
      return name.toLowerCase();
  }
}

function makeValidationError(
  argumentName: string,
  methodName: string,
  expected: string,
  value: unknown,
  detail: string,
  cause: unknown,
): StellarKitError {
  return new StellarKitError(
    StellarErrorCode.VALIDATION_ERROR,
    `Invalid argument "${argumentName}" for method "${methodName}": expected ${expected}, received ${describeValue(value)} (${detail}).`,
    cause,
  );
}

/**
 * Encodes plain JavaScript arguments into typed `xdr.ScVal[]` for a contract
 * method, validating each argument against the parsed contract spec.
 *
 * Accepts either positional argument arrays or named records keyed by spec
 * parameter name (for example `{ from, to, amount }`).
 */
export function encodeArgsFromContractSpec(
  spec: ContractSpecInput,
  methodName: string,
  inputArgs: ContractSpecArgs,
): xdr.ScVal[] {
  try {
    const resolvedSpec = resolveSpec(spec);
    if (!methodName || typeof methodName !== 'string') {
      throw new StellarKitError(
        StellarErrorCode.VALIDATION_ERROR,
        'Method name must be a non-empty string.',
      );
    }

    let func: xdr.ScSpecFunctionV0;
    try {
      func = resolvedSpec.getFunc(methodName);
    } catch (error) {
      throw new StellarKitError(
        StellarErrorCode.VALIDATION_ERROR,
        `Contract method "${methodName}" was not found in the contract spec.`,
        error,
      );
    }

    const inputs = func.inputs;
    const values: unknown[] = [];
    const isNamed =
      inputArgs !== null && typeof inputArgs === 'object' && !Array.isArray(inputArgs);

    if (Array.isArray(inputArgs)) {
      if (inputArgs.length !== inputs.length) {
        throw new StellarKitError(
          StellarErrorCode.VALIDATION_ERROR,
          `Method "${methodName}" expects ${inputs.length} argument(s), received ${inputArgs.length}.`,
        );
      }
      for (let i = 0; i < inputs.length; i++) {
        values.push(inputArgs[i]);
      }
    } else if (isNamed) {
      const record = inputArgs as Record<string, unknown>;
      const knownNames = new Set(inputs.map((input) => String(input.name)));
      for (const key of Object.keys(record)) {
        if (!knownNames.has(key)) {
          throw new StellarKitError(
            StellarErrorCode.VALIDATION_ERROR,
            `Unknown argument "${key}" for method "${methodName}".`,
          );
        }
      }
      for (const input of inputs) {
        const name = String(input.name);
        if (!(name in record) || record[name] === undefined) {
          const optional = input.type.type === 'scSpecTypeOption';
          if (optional) {
            values.push(null);
            continue;
          }
          throw new StellarKitError(
            StellarErrorCode.VALIDATION_ERROR,
            `Missing required argument "${name}" for method "${methodName}" (expected ${describeType(input.type)}).`,
          );
        }
        values.push(record[name]);
      }
    } else {
      throw new StellarKitError(
        StellarErrorCode.VALIDATION_ERROR,
        `Arguments for method "${methodName}" must be an array or an object keyed by parameter name.`,
      );
    }

    const encoded: xdr.ScVal[] = [];
    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i];
      if (!input) continue;
      const name = String(input.name);
      const value = values[i];
      try {
        encoded.push(resolvedSpec.nativeToScVal(value, input.type));
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw makeValidationError(name, methodName, describeType(input.type), value, detail, error);
      }
    }
    return encoded;
  } catch (error) {
    throw mapStellarError(error);
  }
}
