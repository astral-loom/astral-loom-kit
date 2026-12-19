import { describe, it, expect } from 'vitest';
import {
  Asset,
  Keypair,
  SorobanDataBuilder,
  StrKey,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk';
import { diffSimulationFootprint } from './footprint-diff';
import { StellarErrorCode, StellarKitError } from '../errors';

const CONTRACT_BYTES = new Uint8Array(32).fill(7);
const CONTRACT_ADDRESS = StrKey.encodeContract(CONTRACT_BYTES);
const CODE_HASH_BYTES = new Uint8Array(32).fill(9);
const CODE_HASH_HEX = Array.from(CODE_HASH_BYTES, (b) => b.toString(16).padStart(2, '0')).join('');

const accountKeypair = Keypair.random();
const issuerKeypair = Keypair.random();
const accountWire = xdr.PublicKey.publicKeyTypeEd25519(
  StrKey.decodeEd25519PublicKey(accountKeypair.publicKey()),
);
const issuerWire = xdr.PublicKey.publicKeyTypeEd25519(
  StrKey.decodeEd25519PublicKey(issuerKeypair.publicKey()),
);
const contractAddress = xdr.ScAddress.scAddressTypeContract(
  xdr.ContractId.fromXdrObject(CONTRACT_BYTES),
);
const issuerAsset = new Asset('USDC', issuerKeypair.publicKey());

const accountLedgerKey = xdr.LedgerKey.account(
  new xdr.LedgerKeyAccount({ accountId: accountWire }),
);

const contractCodeLedgerKey = xdr.LedgerKey.contractCode(
  new xdr.LedgerKeyContractCode({ hash: xdr.Hash.fromXdrObject(CODE_HASH_BYTES) }),
);

function contractDataKey(key: xdr.ScVal, durability: xdr.ContractDataDurability) {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: contractAddress,
      key,
      durability,
    }),
  );
}

const persistentKey = contractDataKey(
  nativeToScVal('counter', { type: 'symbol' }),
  xdr.ContractDataDurability.persistent,
);
const temporaryKey = contractDataKey(
  nativeToScVal('temp', { type: 'symbol' }),
  xdr.ContractDataDurability.temporary,
);
const instanceKey = contractDataKey(
  xdr.ScVal.scvLedgerKeyContractInstance(),
  xdr.ContractDataDurability.persistent,
);

const trustlineLedgerKey = xdr.LedgerKey.trustline(
  new xdr.LedgerKeyTrustLine({
    accountId: accountWire,
    asset: xdr.TrustLineAsset.assetTypeCreditAlphanum4(
      new xdr.AlphaNum4({
        assetCode: Buffer.from('USDC'),
        issuer: issuerWire,
      }),
    ),
  }),
);

function contractDataEntry(value: number): xdr.LedgerEntry {
  return new xdr.LedgerEntry({
    lastModifiedLedgerSeq: 1,
    data: xdr.LedgerEntryData.contractData(
      new xdr.ContractDataEntry({
        ext: xdr.ExtensionPoint.v0(),
        contract: contractAddress,
        key: nativeToScVal('counter', { type: 'symbol' }),
        durability: xdr.ContractDataDurability.persistent,
        val: nativeToScVal(value, { type: 'u32' }),
      }),
    ),
    ext: xdr.LedgerEntryExt.v0(),
  });
}

describe('diffSimulationFootprint', () => {
  it('classifies all required footprint key types', () => {
    const simulation = {
      transactionData: {
        resources: {
          footprint: {
            readOnly: [accountLedgerKey, contractCodeLedgerKey],
            readWrite: [persistentKey, temporaryKey, instanceKey, trustlineLedgerKey],
          },
        },
      },
    };

    const diff = diffSimulationFootprint(simulation);

    expect(diff.readOnlyKeys.map((key) => key.type)).toEqual(['account', 'contractCode']);
    expect(diff.readOnlyKeys[0]!.accountId).toBe(accountKeypair.publicKey());
    expect(diff.readOnlyKeys[1]!.hash).toBe(CODE_HASH_HEX);

    expect(diff.readWriteKeys.map((key) => key.type)).toEqual([
      'persistent',
      'temporary',
      'contractInstance',
      'trustline',
    ]);

    const persistent = diff.readWriteKeys[0]!;
    expect(persistent.contractId).toBe(CONTRACT_ADDRESS);
    expect(persistent.key).toBe('counter');
    expect(persistent.durability).toBe('persistent');

    const temporary = diff.readWriteKeys[1]!;
    expect(temporary.contractId).toBe(CONTRACT_ADDRESS);
    expect(temporary.key).toBe('temp');
    expect(temporary.durability).toBe('temporary');

    const instance = diff.readWriteKeys[2]!;
    expect(instance.contractId).toBe(CONTRACT_ADDRESS);
    expect(instance.key).toBeUndefined();

    const trustline = diff.readWriteKeys[3]!;
    expect(trustline.accountId).toBe(accountKeypair.publicKey());
    expect(trustline.asset).toBe(`USDC:${issuerAsset.issuer}`);

    expect(diff.summary).toMatchObject({
      readOnlyCount: 2,
      readWriteCount: 4,
      createdCount: 0,
      updatedCount: 0,
      deletedCount: 0,
      totalFootprintKeys: 6,
      totalStateChanges: 0,
    });
    expect(diff.summary.byType).toEqual({
      account: 1,
      contractCode: 1,
      persistent: 1,
      temporary: 1,
      contractInstance: 1,
      trustline: 1,
    });
  });

  it('accepts a SorobanDataBuilder transactionData object', () => {
    const transactionData = new SorobanDataBuilder()
      .setFootprint([accountLedgerKey], [persistentKey])
      .build();
    const builder = new SorobanDataBuilder(transactionData);

    const diff = diffSimulationFootprint({ transactionData: builder });
    expect(diff.readOnlyKeys[0]!.type).toBe('account');
    expect(diff.readWriteKeys[0]!.type).toBe('persistent');
  });

  it('decodes state changes using scValToJs', () => {
    const simulation = {
      transactionData: {
        resources: {
          footprint: {
            readOnly: [],
            readWrite: [persistentKey],
          },
        },
      },
      stateChanges: [
        { type: 0, key: persistentKey, before: null, after: contractDataEntry(42) },
        {
          type: 1,
          key: persistentKey,
          before: contractDataEntry(42),
          after: contractDataEntry(43),
        },
        { type: 2, key: persistentKey, before: contractDataEntry(43), after: null },
      ],
    };

    const diff = diffSimulationFootprint(simulation);

    expect(diff.created).toHaveLength(1);
    expect(diff.created[0]).toMatchObject({
      type: 'created',
      before: null,
      after: 42,
    });
    expect(diff.created[0]!.key).toMatchObject({
      type: 'persistent',
      contractId: CONTRACT_ADDRESS,
      key: 'counter',
    });

    expect(diff.updated).toHaveLength(1);
    expect(diff.updated[0]).toMatchObject({
      type: 'updated',
      before: 42,
      after: 43,
    });

    expect(diff.deleted).toHaveLength(1);
    expect(diff.deleted[0]).toMatchObject({
      type: 'deleted',
      before: 43,
      after: null,
    });

    expect(diff.summary).toMatchObject({
      createdCount: 1,
      updatedCount: 1,
      deletedCount: 1,
      totalStateChanges: 3,
    });
  });

  it('decodes raw base64 state change keys and entries', () => {
    const keyXdr = persistentKey.toXdr('base64');
    const beforeXdr = contractDataEntry(1).toXdr('base64');
    const afterXdr = contractDataEntry(2).toXdr('base64');

    const diff = diffSimulationFootprint({
      transactionData: { resources: { footprint: { readOnly: [], readWrite: [] } } },
      stateChanges: [{ type: 1, key: keyXdr, before: beforeXdr, after: afterXdr }],
    });

    expect(diff.updated[0]!.key).toMatchObject({ type: 'persistent', key: 'counter' });
    expect(diff.updated[0]!.before).toBe(1);
    expect(diff.updated[0]!.after).toBe(2);
  });

  it('handles read-only simulations with zero writes cleanly', () => {
    const diff = diffSimulationFootprint({
      transactionData: {
        resources: {
          footprint: {
            readOnly: [accountLedgerKey, contractCodeLedgerKey],
            readWrite: [],
          },
        },
      },
      stateChanges: [],
    });

    expect(diff.readOnlyKeys).toHaveLength(2);
    expect(diff.readWriteKeys).toEqual([]);
    expect(diff.created).toEqual([]);
    expect(diff.updated).toEqual([]);
    expect(diff.deleted).toEqual([]);
    expect(diff.summary).toMatchObject({
      readOnlyCount: 2,
      readWriteCount: 0,
      totalFootprintKeys: 2,
      totalStateChanges: 0,
    });
  });

  it('handles missing stateChanges and empty footprint arrays', () => {
    const diff = diffSimulationFootprint({
      transactionData: { resources: { footprint: { readOnly: [], readWrite: [] } } },
    });

    expect(diff.readOnlyKeys).toEqual([]);
    expect(diff.readWriteKeys).toEqual([]);
    expect(diff.summary.totalStateChanges).toBe(0);
  });

  it('maps restore, resource and simulation errors to StellarKitError', () => {
    expect(() =>
      diffSimulationFootprint({ error: 'restorePreamble required because entry has expired' }),
    ).toThrow(StellarKitError);
    try {
      diffSimulationFootprint({ error: 'restorePreamble required because entry has expired' });
    } catch (error) {
      expect(error).toBeInstanceOf(StellarKitError);
      expect((error as StellarKitError).code).toBe(StellarErrorCode.RESTORE_REQUIRED);
    }

    try {
      diffSimulationFootprint({ error: 'Exceeded budget: cpu limit exceeded' });
    } catch (error) {
      expect((error as StellarKitError).code).toBe(StellarErrorCode.RESOURCE_EXHAUSTED);
    }

    try {
      diffSimulationFootprint({ error: 'HostError: Error(Contract, #123)' });
    } catch (error) {
      expect((error as StellarKitError).code).toBe(StellarErrorCode.SIMULATION_FAILED);
    }
  });

  it('rejects missing or invalid simulation input with VALIDATION_ERROR', () => {
    expect(() => diffSimulationFootprint(null)).toThrow(StellarKitError);
    expect(() => diffSimulationFootprint({})).toThrow(StellarKitError);
    try {
      diffSimulationFootprint({});
    } catch (error) {
      expect((error as StellarKitError).code).toBe(StellarErrorCode.VALIDATION_ERROR);
    }
  });
});
