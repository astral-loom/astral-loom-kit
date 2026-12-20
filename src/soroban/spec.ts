import { Address, StrKey, rpc, xdr } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { createSorobanServer, type NetworkName } from '../network';

export interface SpecFunctionInput {
  name: string;
  doc: string;
  type: string;
}

export interface SpecFunction {
  name: string;
  doc: string;
  inputs: SpecFunctionInput[];
  outputs: string[];
}

export interface SpecStructField {
  name: string;
  doc: string;
  type: string;
}

export interface SpecStruct {
  name: string;
  doc: string;
  lib: string;
  fields: SpecStructField[];
}

export interface SpecUnionCase {
  name: string;
  doc: string;
  kind: 'void' | 'tuple';
  types?: string[];
}

export interface SpecUnion {
  name: string;
  doc: string;
  lib: string;
  cases: SpecUnionCase[];
}

export interface SpecEnumCase {
  name: string;
  doc: string;
  value: number;
}

export interface SpecEnum {
  name: string;
  doc: string;
  lib: string;
  cases: SpecEnumCase[];
}

export interface SpecErrorEnum {
  name: string;
  doc: string;
  lib: string;
  cases: SpecEnumCase[];
}

export interface ContractSpec {
  functions: Record<string, SpecFunction>;
  structs: Record<string, SpecStruct>;
  unions: Record<string, SpecUnion>;
  enums: Record<string, SpecEnum>;
  errorEnums: Record<string, SpecErrorEnum>;
}

export interface FetchContractSpecParams {
  contractId: string;
  network: NetworkName;
  rpcUrl?: string;
  server?: rpc.Server;
}

interface VarUintResult {
  value: number;
  nextOffset: number;
}

function readVarUint32(bytes: Uint8Array, offset: number): VarUintResult {
  let value = 0;
  let shift = 0;
  let cursor = offset;
  while (true) {
    if (cursor >= bytes.length) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Malformed WASM: truncated LEB128 value.',
      );
    }
    const byte = bytes[cursor++]!;
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: value >>> 0, nextOffset: cursor };
    }
    shift += 7;
    if (shift >= 35) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Malformed WASM: LEB128 value is too long.',
      );
    }
  }
}

function readWasmContractSpecSection(wasm: Uint8Array): Uint8Array {
  if (!(wasm instanceof Uint8Array) || wasm.length < 8) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'Invalid WASM: expected at least 8 bytes.',
    );
  }
  const magic = [0x00, 0x61, 0x73, 0x6d];
  for (let i = 0; i < magic.length; i += 1) {
    if (wasm[i] !== magic[i]) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Invalid WASM magic header.');
    }
  }
  const version = [0x01, 0x00, 0x00, 0x00];
  for (let i = 0; i < version.length; i += 1) {
    if (wasm[4 + i] !== version[i]) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Unsupported WASM version.');
    }
  }

  let offset = 8;
  let specSection: Uint8Array | undefined;
  const nameDecoder = new TextDecoder('utf-8', { fatal: true });
  while (offset < wasm.length) {
    const sectionId = wasm[offset++];
    const length = readVarUint32(wasm, offset);
    offset = length.nextOffset;
    const sectionEnd = offset + length.value;
    if (sectionEnd > wasm.length) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Malformed WASM: section extends past the end of the module.',
      );
    }
    if (sectionId === 0) {
      const nameLen = readVarUint32(wasm, offset);
      const nameStart = nameLen.nextOffset;
      const nameEnd = nameStart + nameLen.value;
      if (nameEnd > sectionEnd) {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'Malformed WASM: custom section name exceeds section bounds.',
        );
      }
      let name: string;
      try {
        name = nameDecoder.decode(wasm.subarray(nameStart, nameEnd));
      } catch {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'Malformed WASM: custom section name is not valid UTF-8.',
        );
      }
      if (name === 'contractspecv0') {
        if (specSection) {
          throw new StellarKitError(
            StellarErrorCode.INVALID_INPUT,
            'Invalid WASM: multiple contractspecv0 sections found.',
          );
        }
        specSection = wasm.slice(nameEnd, sectionEnd);
      }
    }
    offset = sectionEnd;
  }

  if (!specSection || specSection.length === 0) {
    throw new StellarKitError(
      StellarErrorCode.DOES_NOT_EXIST,
      'Contract WASM does not contain a contractspecv0 section.',
    );
  }
  return specSection;
}

function decodeSpecEntryStream(payload: Uint8Array): xdr.ScSpecEntry[] {
  if (payload.length === 0) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Contract spec section is empty.');
  }
  const entries: xdr.ScSpecEntry[] = [];
  let offset = 0;
  while (offset < payload.length) {
    let decoded: xdr.ScSpecEntry | undefined;
    let consumed = 0;
    for (let length = 4; offset + length <= payload.length; length += 4) {
      try {
        decoded = xdr.ScSpecEntry.fromXDR(payload.subarray(offset, offset + length));
        consumed = length;
        break;
      } catch {
        // Try a longer prefix.
      }
    }
    if (!decoded) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Corrupt contract spec XDR: could not decode ScSpecEntry.',
      );
    }
    entries.push(decoded);
    offset += consumed;
  }
  return entries;
}

function text(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  return typeof value === 'string' ? value : String(value);
}

function renderType(typeDef: xdr.ScSpecTypeDef): string {
  const simpleTypes: Record<string, string> = {
    scSpecTypeVal: 'Val',
    scSpecTypeBool: 'bool',
    scSpecTypeVoid: 'void',
    scSpecTypeError: 'error',
    scSpecTypeU32: 'u32',
    scSpecTypeI32: 'i32',
    scSpecTypeU64: 'u64',
    scSpecTypeI64: 'i64',
    scSpecTypeTimepoint: 'timepoint',
    scSpecTypeDuration: 'duration',
    scSpecTypeU128: 'u128',
    scSpecTypeI128: 'i128',
    scSpecTypeU256: 'u256',
    scSpecTypeI256: 'i256',
    scSpecTypeBytes: 'bytes',
    scSpecTypeString: 'string',
    scSpecTypeSymbol: 'symbol',
    scSpecTypeAddress: 'address',
    scSpecTypeMuxedAddress: 'muxedAddress',
  };
  const simple = simpleTypes[typeDef.type];
  if (simple) {
    return simple;
  }
  try {
    switch (typeDef.type) {
      case 'scSpecTypeOption': {
        const inner = (typeDef.option as unknown as { valueType?: xdr.ScSpecTypeDef }).valueType;
        return `Option<${renderType((inner ?? typeDef.option) as xdr.ScSpecTypeDef)}>`;
      }
      case 'scSpecTypeResult':
        return `Result<${renderType(typeDef.result.okType)}, ${renderType(
          typeDef.result.errorType,
        )}>`;
      case 'scSpecTypeVec': {
        const inner = (typeDef.vec as unknown as { elementType?: xdr.ScSpecTypeDef }).elementType;
        return `Vec<${renderType((inner ?? typeDef.vec) as xdr.ScSpecTypeDef)}>`;
      }
      case 'scSpecTypeMap':
        return `Map<${renderType(typeDef.map.keyType)}, ${renderType(typeDef.map.valueType)}>`;
      case 'scSpecTypeTuple':
        return `Tuple<${typeDef.tuple.valueTypes.map(renderType).join(', ')}>`;
      case 'scSpecTypeBytesN':
        return `BytesN<${typeDef.bytesN.n}>`;
      case 'scSpecTypeUdt':
        return text(typeDef.udt.name);
      default:
        return typeDef.type;
    }
  } catch {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `Invalid contract spec type definition: ${String(typeDef.type)}`,
    );
  }
}

function normalizeSpec(entries: xdr.ScSpecEntry[]): ContractSpec {
  const spec: ContractSpec = {
    functions: {},
    structs: {},
    unions: {},
    enums: {},
    errorEnums: {},
  };
  for (const entry of entries) {
    switch (entry.type) {
      case 'scSpecEntryFunctionV0': {
        const fn = entry.functionV0;
        spec.functions[text(fn.name)] = {
          name: text(fn.name),
          doc: text(fn.doc),
          inputs: (fn.inputs ?? []).map((input) => ({
            name: text(input.name),
            doc: text(input.doc),
            type: renderType(input.type),
          })),
          outputs: (fn.outputs ?? []).map(renderType),
        };
        break;
      }
      case 'scSpecEntryUdtStructV0': {
        const udt = entry.udtStructV0;
        spec.structs[text(udt.name)] = {
          name: text(udt.name),
          doc: text(udt.doc),
          lib: text(udt.lib),
          fields: (udt.fields ?? []).map((field) => ({
            name: text(field.name),
            doc: text(field.doc),
            type: renderType(field.type),
          })),
        };
        break;
      }
      case 'scSpecEntryUdtUnionV0': {
        const udt = entry.udtUnionV0;
        spec.unions[text(udt.name)] = {
          name: text(udt.name),
          doc: text(udt.doc),
          lib: text(udt.lib),
          cases: (udt.cases ?? []).map((unionCase) => {
            if (unionCase.type === 'scSpecUdtUnionCaseVoidV0') {
              return {
                name: text(unionCase.voidCase.name),
                doc: text(unionCase.voidCase.doc),
                kind: 'void' as const,
              };
            }
            return {
              name: text(unionCase.tupleCase.name),
              doc: text(unionCase.tupleCase.doc),
              kind: 'tuple' as const,
              types: (unionCase.tupleCase.type ?? []).map(renderType),
            };
          }),
        };
        break;
      }
      case 'scSpecEntryUdtEnumV0': {
        const udt = entry.udtEnumV0;
        spec.enums[text(udt.name)] = {
          name: text(udt.name),
          doc: text(udt.doc),
          lib: text(udt.lib),
          cases: (udt.cases ?? []).map((enumCase) => ({
            name: text(enumCase.name),
            doc: text(enumCase.doc),
            value: enumCase.value,
          })),
        };
        break;
      }
      case 'scSpecEntryUdtErrorEnumV0': {
        const udt = entry.udtErrorEnumV0;
        spec.errorEnums[text(udt.name)] = {
          name: text(udt.name),
          doc: text(udt.doc),
          lib: text(udt.lib),
          cases: (udt.cases ?? []).map((enumCase) => ({
            name: text(enumCase.name),
            doc: text(enumCase.doc),
            value: enumCase.value,
          })),
        };
        break;
      }
      default:
        // Event spec entries are ignored; the spec index focuses on callable types.
        break;
    }
  }
  return spec;
}

/**
 * Extracts and parses the embedded `contractspecv0` custom section from a
 * Soroban contract WASM binary.
 */
export function parseContractSpecFromWasm(wasmBytes: Uint8Array): ContractSpec {
  try {
    const section = readWasmContractSpecSection(wasmBytes);
    const entries = decodeSpecEntryStream(section);
    return normalizeSpec(entries);
  } catch (error) {
    throw mapStellarError(error);
  }
}

function validateContractId(contractId: string): void {
  if (typeof contractId !== 'string' || !StrKey.isValidContract(contractId)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `Invalid Soroban contract ID: ${String(contractId)}`,
    );
  }
}

/**
 * Fetches a contract's WASM from Soroban RPC and parses its embedded contract spec.
 */
export async function fetchContractSpec(params: FetchContractSpecParams): Promise<ContractSpec> {
  try {
    validateContractId(params.contractId);
    const server = params.server ?? createSorobanServer(params.network, params.rpcUrl);
    const contract = new Address(params.contractId).toScAddress();
    const instanceKey = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract,
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent,
      }),
    );
    const instanceResponse = await server.getLedgerEntries(instanceKey);
    const instanceEntry = instanceResponse.entries?.[0];
    if (!instanceEntry || !instanceEntry.val) {
      throw new StellarKitError(
        StellarErrorCode.DOES_NOT_EXIST,
        `Contract instance not found for ${params.contractId}.`,
      );
    }
    const instanceData = instanceEntry.val;
    if (instanceData.type !== 'contractData') {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Contract instance entry is not contract data.',
      );
    }
    const instanceVal = instanceData.contractData.val;
    if (instanceVal.type !== 'scvContractInstance') {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Contract instance entry does not contain a contract instance value.',
      );
    }
    const executable = instanceVal.instance.executable;
    if (executable.type === 'contractExecutableStellarAsset') {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Stellar Asset Contracts have no embedded WASM contract spec.',
      );
    }
    if (executable.type !== 'contractExecutableWasm') {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        `Contract executable type ${String(executable.type)} has no embedded contract spec.`,
      );
    }

    const wasmHash = executable.wasmHash;
    const codeKey = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: wasmHash }));
    const codeResponse = await server.getLedgerEntries(codeKey);
    const codeEntry = codeResponse.entries?.[0];
    if (!codeEntry || !codeEntry.val) {
      throw new StellarKitError(
        StellarErrorCode.DOES_NOT_EXIST,
        `Contract WASM code not found for ${params.contractId}.`,
      );
    }
    const codeData = codeEntry.val;
    if (codeData.type !== 'contractCode') {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Contract code entry is not contract code.',
      );
    }
    const code = codeData.contractCode.code;
    const bytes = code instanceof Uint8Array ? code : new Uint8Array(code);
    return parseContractSpecFromWasm(bytes);
  } catch (error) {
    throw mapStellarError(error);
  }
}
