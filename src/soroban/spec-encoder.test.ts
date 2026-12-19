import { describe, it, expect } from 'vitest';
import { Address, Keypair, contract, xdr } from '@stellar/stellar-sdk';
import { encodeArgsFromContractSpec } from './spec-encoder';
import { StellarErrorCode, StellarKitError } from '../errors';

const address = Keypair.random().publicKey();

function input(name: string, type: xdr.ScSpecTypeDef) {
  return new xdr.ScSpecFunctionInputV0({ doc: '', name, type });
}

function fnEntry(name: string, inputs: xdr.ScSpecFunctionInputV0[]) {
  return xdr.ScSpecEntry.scSpecEntryFunctionV0(
    new xdr.ScSpecFunctionV0({
      doc: '',
      name,
      inputs,
      outputs: [xdr.ScSpecTypeDef.scSpecTypeVoid()],
    }),
  );
}

function buildSpec(): contract.Spec {
  const typeDef = xdr.ScSpecTypeDef;
  const structType = typeDef.scSpecTypeUdt(new xdr.ScSpecTypeUdt({ name: 'Payload' }));
  const enumType = typeDef.scSpecTypeUdt(new xdr.ScSpecTypeUdt({ name: 'Status' }));
  const unionType = typeDef.scSpecTypeUdt(new xdr.ScSpecTypeUdt({ name: 'Choice' }));

  const entries: xdr.ScSpecEntry[] = [
    fnEntry('transfer', [
      input('from', typeDef.scSpecTypeAddress()),
      input('to', typeDef.scSpecTypeAddress()),
      input('amount', typeDef.scSpecTypeI128()),
      input(
        'memo',
        typeDef.scSpecTypeOption(
          new xdr.ScSpecTypeOption({ valueType: typeDef.scSpecTypeString() }),
        ),
      ),
    ]),
    fnEntry('batch', [
      input(
        'ids',
        typeDef.scSpecTypeVec(new xdr.ScSpecTypeVec({ elementType: typeDef.scSpecTypeU32() })),
      ),
      input(
        'balances',
        typeDef.scSpecTypeMap(
          new xdr.ScSpecTypeMap({
            keyType: typeDef.scSpecTypeSymbol(),
            valueType: typeDef.scSpecTypeI128(),
          }),
        ),
      ),
      input('hash', typeDef.scSpecTypeBytesN(new xdr.ScSpecTypeBytesN({ n: 4 }))),
    ]),
    fnEntry('complex', [
      input('payload', structType),
      input('status', enumType),
      input('choice', unionType),
    ]),
    xdr.ScSpecEntry.scSpecEntryUdtStructV0(
      new xdr.ScSpecUdtStructV0({
        doc: '',
        lib: '',
        name: 'Payload',
        fields: [
          new xdr.ScSpecUdtStructFieldV0({
            doc: '',
            name: 'name',
            type: typeDef.scSpecTypeSymbol(),
          }),
          new xdr.ScSpecUdtStructFieldV0({
            doc: '',
            name: 'amount',
            type: typeDef.scSpecTypeU64(),
          }),
        ],
      }),
    ),
    xdr.ScSpecEntry.scSpecEntryUdtEnumV0(
      new xdr.ScSpecUdtEnumV0({
        doc: '',
        lib: '',
        name: 'Status',
        cases: [
          new xdr.ScSpecUdtEnumCaseV0({ doc: '', name: 'Active', value: 1 }),
          new xdr.ScSpecUdtEnumCaseV0({ doc: '', name: 'Paused', value: 2 }),
        ],
      }),
    ),
    xdr.ScSpecEntry.scSpecEntryUdtUnionV0(
      new xdr.ScSpecUdtUnionV0({
        doc: '',
        lib: '',
        name: 'Choice',
        cases: [
          xdr.ScSpecUdtUnionCaseV0.scSpecUdtUnionCaseVoidV0(
            new xdr.ScSpecUdtUnionCaseVoidV0({ doc: '', name: 'None' }),
          ),
          xdr.ScSpecUdtUnionCaseV0.scSpecUdtUnionCaseTupleV0(
            new xdr.ScSpecUdtUnionCaseTupleV0({
              doc: '',
              name: 'Some',
              type: [typeDef.scSpecTypeU32()],
            }),
          ),
        ],
      }),
    ),
  ];
  return new contract.Spec(entries);
}

describe('encodeArgsFromContractSpec', () => {
  it('encodes named arguments in spec parameter order', () => {
    const spec = buildSpec();
    const args = encodeArgsFromContractSpec(spec, 'transfer', {
      amount: 250n,
      to: address,
      from: address,
    });
    expect(args).toHaveLength(4);
    expect(args[0]?.type).toBe('scvAddress');
    expect(args[1]?.type).toBe('scvAddress');
    expect(args[2]?.type).toBe('scvI128');
    expect(args[3]?.type).toBe('scvVoid');
    expect(Address.fromScVal(args[0]!).toString()).toBe(address);
  });

  it('encodes positional arguments and options', () => {
    const spec = buildSpec();
    const args = encodeArgsFromContractSpec(spec, 'transfer', [address, address, -5n, 'hello']);
    expect(args[2]?.type).toBe('scvI128');
    expect(args[3]?.type).toBe('scvString');
  });

  it('encodes vectors, maps, and fixed bytes', () => {
    const spec = buildSpec();
    const args = encodeArgsFromContractSpec(spec, 'batch', [
      [1, 2, 3],
      new Map([['x', 10n]]),
      new Uint8Array([1, 2, 3, 4]),
    ]);
    expect(args[0]?.type).toBe('scvVec');
    expect(args[1]?.type).toBe('scvMap');
    expect(args[2]?.type).toBe('scvBytes');
  });

  it('encodes nested structs, enums, and unions', () => {
    const spec = buildSpec();
    const args = encodeArgsFromContractSpec(spec, 'complex', {
      payload: { name: 'ok', amount: 9n },
      status: 1,
      choice: { tag: 'Some', values: [5] },
    });
    expect(args[0]?.type).toBe('scvMap');
    expect(args[1]?.type).toBe('scvU32');
    expect(args[2]?.type).toBe('scvVec');
  });

  it('accepts raw spec entries or base64 spec stream input', () => {
    const spec = buildSpec();
    const args = encodeArgsFromContractSpec(spec.entries, 'transfer', [address, address, 1n, null]);
    expect(args).toHaveLength(4);
    const stream = Buffer.concat(spec.entries.map((entry) => Buffer.from(entry.toXdr()))).toString(
      'base64',
    );
    const args2 = encodeArgsFromContractSpec(stream, 'transfer', [address, address, 1n, null]);
    expect(args2).toHaveLength(4);
  });

  it('fails fast on missing arguments, unknown arguments, and type mismatches', () => {
    const spec = buildSpec();
    expect(() => encodeArgsFromContractSpec(spec, 'transfer', { from: address })).toThrowError(
      /Missing required argument "to"/,
    );
    expect(() =>
      encodeArgsFromContractSpec(spec, 'transfer', {
        from: address,
        to: address,
        amount: 1n,
        extra: 1,
      }),
    ).toThrowError(/Unknown argument "extra"/);
    expect(() =>
      encodeArgsFromContractSpec(spec, 'transfer', {
        from: address,
        to: address,
        amount: 'not-a-number',
      }),
    ).toThrowError(/Invalid argument "amount".*expected i128/);
    expect(() => encodeArgsFromContractSpec(spec, 'missingMethod', [])).toThrow(StellarKitError);
  });

  it('uses VALIDATION_ERROR code for bad inputs', () => {
    const spec = buildSpec();
    try {
      encodeArgsFromContractSpec(spec, 'transfer', []);
      expect.fail('expected error');
    } catch (error) {
      expect(error).toBeInstanceOf(StellarKitError);
      expect((error as StellarKitError).code).toBe(StellarErrorCode.VALIDATION_ERROR);
    }
  });
});
