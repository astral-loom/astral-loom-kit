import { describe, expect, it, vi } from 'vitest';
import { Address, rpc, xdr } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';
import { fetchContractSpec, parseContractSpecFromWasm } from './spec';

const CONTRACT_ID = 'CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE';

function encodeVarUint32(value: number): number[] {
  const out: number[] = [];
  let remaining = value;
  do {
    let byte = remaining & 0x7f;
    remaining >>>= 7;
    if (remaining > 0) {
      byte |= 0x80;
    }
    out.push(byte);
  } while (remaining > 0);
  return out;
}

function makeWasm(specPayload: Uint8Array, sectionName = 'contractspecv0'): Uint8Array {
  const nameBytes = Array.from(new TextEncoder().encode(sectionName));
  const payload = [...encodeVarUint32(nameBytes.length), ...nameBytes, ...Array.from(specPayload)];
  const sectionHeader = [0, ...encodeVarUint32(payload.length)];
  return new Uint8Array([
    0x00,
    0x61,
    0x73,
    0x6d,
    0x01,
    0x00,
    0x00,
    0x00,
    ...sectionHeader,
    ...payload,
  ]);
}

function makeSpecEntries(): { entries: xdr.ScSpecEntry[]; payload: Uint8Array } {
  const t = xdr.ScSpecTypeDef;
  const fn = new xdr.ScSpecFunctionV0({
    doc: 'Transfer tokens',
    name: 'transfer',
    inputs: [
      new xdr.ScSpecFunctionInputV0({
        doc: '',
        name: 'from',
        type: t.scSpecTypeAddress(),
      }),
    ],
    outputs: [t.scSpecTypeU32()],
  });
  const struct = new xdr.ScSpecUdtStructV0({
    doc: '',
    lib: '',
    name: 'Point',
    fields: [new xdr.ScSpecUdtStructFieldV0({ doc: '', name: 'x', type: t.scSpecTypeI128() })],
  });
  const union = new xdr.ScSpecUdtUnionV0({
    doc: '',
    lib: '',
    name: 'Choice',
    cases: [
      xdr.ScSpecUdtUnionCaseV0.scSpecUdtUnionCaseVoidV0(
        new xdr.ScSpecUdtUnionCaseVoidV0({ doc: '', name: 'None' }),
      ),
      xdr.ScSpecUdtUnionCaseV0.scSpecUdtUnionCaseTupleV0(
        new xdr.ScSpecUdtUnionCaseTupleV0({ doc: '', name: 'Some', type: [t.scSpecTypeU32()] }),
      ),
    ],
  });
  const enumEntry = new xdr.ScSpecUdtEnumV0({
    doc: '',
    lib: '',
    name: 'Color',
    cases: [new xdr.ScSpecUdtEnumCaseV0({ doc: '', name: 'Red', value: 0 })],
  });
  const errorEntry = new xdr.ScSpecUdtErrorEnumV0({
    doc: '',
    lib: '',
    name: 'Errors',
    cases: [new xdr.ScSpecUdtErrorEnumCaseV0({ doc: '', name: 'NotAuthorized', value: 1 })],
  });
  const entries = [
    xdr.ScSpecEntry.scSpecEntryFunctionV0(fn),
    xdr.ScSpecEntry.scSpecEntryUdtStructV0(struct),
    xdr.ScSpecEntry.scSpecEntryUdtUnionV0(union),
    xdr.ScSpecEntry.scSpecEntryUdtEnumV0(enumEntry),
    xdr.ScSpecEntry.scSpecEntryUdtErrorEnumV0(errorEntry),
  ];
  const payload = new Uint8Array(Buffer.concat(entries.map((entry) => Buffer.from(entry.toXDR()))));
  return { entries, payload };
}

describe('parseContractSpecFromWasm', () => {
  it('parses multi-entry contractspecv0 sections into normalized spec objects', () => {
    const { payload } = makeSpecEntries();
    const spec = parseContractSpecFromWasm(makeWasm(payload));

    expect(spec.functions.transfer).toEqual({
      name: 'transfer',
      doc: 'Transfer tokens',
      inputs: [{ name: 'from', doc: '', type: 'address' }],
      outputs: ['u32'],
    });
    expect(spec.structs.Point!.fields).toEqual([{ name: 'x', doc: '', type: 'i128' }]);
    expect(spec.unions.Choice!.cases).toEqual([
      { name: 'None', doc: '', kind: 'void' },
      { name: 'Some', doc: '', kind: 'tuple', types: ['u32'] },
    ]);
    expect(spec.enums.Color!.cases).toEqual([{ name: 'Red', doc: '', value: 0 }]);
    expect(spec.errorEnums.Errors!.cases).toEqual([{ name: 'NotAuthorized', doc: '', value: 1 }]);
  });

  it('decodes multi-byte LEB128 section lengths', () => {
    const { payload } = makeSpecEntries();
    const wasm = makeWasm(payload);
    expect(wasm.length).toBeGreaterThan(127);
    const spec = parseContractSpecFromWasm(wasm);
    expect(Object.keys(spec.functions)).toEqual(['transfer']);
  });

  it('rejects corrupt WASM with structured StellarKitError', () => {
    expect(() => parseContractSpecFromWasm(new Uint8Array([1, 2, 3]))).toThrow(StellarKitError);
    const { payload } = makeSpecEntries();
    const truncated = makeWasm(payload).slice(0, 20);
    expect(() => parseContractSpecFromWasm(truncated)).toThrow(StellarKitError);
    const corruptSpec = makeWasm(new Uint8Array([0xff, 0xff, 0xff, 0xff]));
    expect(() => parseContractSpecFromWasm(corruptSpec)).toThrow(StellarKitError);
  });

  it('rejects WASM missing the contractspecv0 section', () => {
    const { payload } = makeSpecEntries();
    const wasm = makeWasm(payload, 'custom-other');
    try {
      parseContractSpecFromWasm(wasm);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(StellarKitError);
      expect((error as StellarKitError).code).toBe(StellarErrorCode.DOES_NOT_EXIST);
    }
  });
});

describe('fetchContractSpec', () => {
  it('fetches instance WASM hash, loads code, and parses the spec', async () => {
    const { payload } = makeSpecEntries();
    const wasm = makeWasm(payload);
    const hash = new Uint8Array(32).fill(9);
    const instanceEntry = {
      val: xdr.LedgerEntryData.contractData(
        new xdr.ContractDataEntry({
          ext: xdr.ExtensionPoint.v0(),
          contract: new Address(CONTRACT_ID).toScAddress(),
          key: xdr.ScVal.scvLedgerKeyContractInstance(),
          durability: xdr.ContractDataDurability.persistent,
          val: xdr.ScVal.scvContractInstance(
            new xdr.ScContractInstance({
              executable: xdr.ContractExecutable.contractExecutableWasm(new xdr.Hash(hash)),
              storage: [],
            }),
          ),
        }),
      ),
    };
    const codeEntry = {
      val: xdr.LedgerEntryData.contractCode(
        new xdr.ContractCodeEntry({
          ext: xdr.ContractCodeEntryExt.v0(),
          hash: new xdr.Hash(hash),
          code: wasm,
        }),
      ),
    };
    const server = {
      getLedgerEntries: vi
        .fn()
        .mockResolvedValueOnce({ entries: [instanceEntry], latestLedger: 10 })
        .mockResolvedValueOnce({ entries: [codeEntry], latestLedger: 10 }),
    };

    const spec = await fetchContractSpec({
      contractId: CONTRACT_ID,
      network: 'testnet',
      server: server as unknown as rpc.Server,
    });

    expect(server.getLedgerEntries).toHaveBeenCalledTimes(2);
    expect(spec.functions.transfer!.name).toBe('transfer');
  });

  it('maps Stellar Asset Contracts to a structured StellarKitError', async () => {
    const instanceEntry = {
      val: xdr.LedgerEntryData.contractData(
        new xdr.ContractDataEntry({
          ext: xdr.ExtensionPoint.v0(),
          contract: new Address(CONTRACT_ID).toScAddress(),
          key: xdr.ScVal.scvLedgerKeyContractInstance(),
          durability: xdr.ContractDataDurability.persistent,
          val: xdr.ScVal.scvContractInstance(
            new xdr.ScContractInstance({
              executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
              storage: [],
            }),
          ),
        }),
      ),
    };
    const server = {
      getLedgerEntries: vi
        .fn()
        .mockResolvedValueOnce({ entries: [instanceEntry], latestLedger: 10 }),
    };
    await expect(
      fetchContractSpec({
        contractId: CONTRACT_ID,
        network: 'testnet',
        server: server as unknown as rpc.Server,
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
  });

  it('maps missing contracts and RPC failures through StellarKitError', async () => {
    await expect(
      fetchContractSpec({ contractId: 'bad', network: 'testnet' }),
    ).rejects.toBeInstanceOf(StellarKitError);
    const server = {
      getLedgerEntries: vi.fn().mockResolvedValueOnce({ entries: [], latestLedger: 10 }),
    };
    await expect(
      fetchContractSpec({
        contractId: CONTRACT_ID,
        network: 'testnet',
        server: server as unknown as rpc.Server,
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.DOES_NOT_EXIST });

    const failing = {
      getLedgerEntries: vi.fn().mockRejectedValueOnce({ status: 503 }),
    };
    await expect(
      fetchContractSpec({
        contractId: CONTRACT_ID,
        network: 'testnet',
        server: failing as unknown as rpc.Server,
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.NETWORK_UNAVAILABLE });
  });
});
