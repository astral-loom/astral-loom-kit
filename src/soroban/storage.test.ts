import { describe, expect, it, vi } from 'vitest';
import { Address, nativeToScVal, rpc, xdr } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';
import { getContractInstance, getContractStorage } from './storage';

const CONTRACT_ID = 'CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE';

function makeContractDataEntry(
  key: xdr.ScVal,
  val: xdr.ScVal,
  durability: xdr.ContractDataDurability = xdr.ContractDataDurability.persistent,
): rpc.Api.LedgerEntryResult {
  const data = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Address(CONTRACT_ID).toScAddress(),
      key,
      durability,
      val,
    }),
  );
  return {
    lastModifiedLedgerSeq: 150,
    liveUntilLedgerSeq: 250,
    key: xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(CONTRACT_ID).toScAddress(),
        key,
        durability,
      }),
    ),
    val: data,
  };
}

function makeInstanceEntry(
  executable: xdr.ContractExecutable,
  storage: xdr.ScMapEntry[] = [],
): rpc.Api.LedgerEntryResult {
  const instanceVal = xdr.ScVal.scvContractInstance(
    new xdr.ScContractInstance({ executable, storage }),
  );
  return makeContractDataEntry(xdr.ScVal.scvLedgerKeyContractInstance(), instanceVal);
}

function createServer(entries: rpc.Api.LedgerEntryResult[] = [], latestLedger = 200) {
  return {
    getLedgerEntries: vi.fn().mockResolvedValue({ entries, latestLedger }),
  };
}

describe('getContractStorage', () => {
  it('reads and decodes persistent storage with TTL metadata', async () => {
    const key = xdr.ScVal.scvSymbol('counter');
    const entry = makeContractDataEntry(key, nativeToScVal(123n, { type: 'i128' }));
    const server = createServer([entry]);

    const result = await getContractStorage({
      contractId: CONTRACT_ID,
      key,
      durability: 'persistent',
      network: 'testnet',
      server: server as unknown as rpc.Server,
    });

    expect(server.getLedgerEntries).toHaveBeenCalledTimes(1);
    const ledgerKey = server.getLedgerEntries.mock.calls[0]![0] as xdr.LedgerKey;
    expect(ledgerKey.type).toBe('contractData');
    expect(
      (ledgerKey as unknown as { contractData: { durability: { name: string } } }).contractData
        .durability.name,
    ).toBe('persistent');
    expect(result.exists).toBe(true);
    expect(result.value).toBe(123n);
    expect(result.rawVal?.type).toBe('scvI128');
    expect(result.lastModifiedLedgerSeq).toBe(150);
    expect(result.liveUntilLedgerSeq).toBe(250);
    expect(result.remainingLedgers).toBe(50);
  });

  it('supports temporary durability and native JS keys', async () => {
    const entry = makeContractDataEntry(
      nativeToScVal('flag', { type: 'symbol' }),
      xdr.ScVal.scvBool(true),
      xdr.ContractDataDurability.temporary,
    );
    const server = createServer([entry]);

    const result = await getContractStorage({
      contractId: CONTRACT_ID,
      key: 'flag',
      durability: 'temporary',
      network: 'testnet',
      server: server as unknown as rpc.Server,
    });

    const ledgerKey = server.getLedgerEntries.mock.calls[0]![0] as xdr.LedgerKey;
    expect(
      (ledgerKey as unknown as { contractData: { durability: { name: string } } }).contractData
        .durability.name,
    ).toBe('temporary');
    expect(result.exists).toBe(true);
    expect(result.value).toBe(true);
  });

  it('returns exists false for missing keys', async () => {
    const server = createServer([]);
    const result = await getContractStorage({
      contractId: CONTRACT_ID,
      key: xdr.ScVal.scvSymbol('missing'),
      network: 'testnet',
      server: server as unknown as rpc.Server,
    });
    expect(result).toEqual({ exists: false });
  });

  it('maps invalid contract IDs and RPC errors through StellarKitError', async () => {
    await expect(
      getContractStorage({
        contractId: 'bad-id',
        key: xdr.ScVal.scvSymbol('k'),
        network: 'testnet',
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });

    const server = {
      getLedgerEntries: vi.fn().mockRejectedValue({ status: 503 }),
    };
    await expect(
      getContractStorage({
        contractId: CONTRACT_ID,
        key: xdr.ScVal.scvSymbol('k'),
        network: 'testnet',
        server: server as unknown as rpc.Server,
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.NETWORK_UNAVAILABLE });
  });

  it('rejects missing keys with INVALID_INPUT', async () => {
    await expect(
      getContractStorage({ contractId: CONTRACT_ID, network: 'testnet' }),
    ).rejects.toBeInstanceOf(StellarKitError);
  });
});

describe('getContractInstance', () => {
  it('decodes the instance executable and storage map', async () => {
    const hash = new Uint8Array(32).fill(7);
    const entry = makeInstanceEntry(
      xdr.ContractExecutable.contractExecutableWasm(new xdr.Hash(hash)),
      [
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol('admin'),
          val: nativeToScVal(5, { type: 'u32' }),
        }),
      ],
    );
    const server = createServer([entry]);

    const result = await getContractInstance({
      contractId: CONTRACT_ID,
      network: 'testnet',
      server: server as unknown as rpc.Server,
    });

    expect(result.exists).toBe(true);
    expect(result.value?.executable).toEqual({
      type: 'wasm',
      wasmHash: Buffer.from(hash).toString('hex'),
    });
    expect(result.value?.storage.get('admin')).toBe(5);
    expect(result.remainingLedgers).toBe(50);
  });

  it('decodes Stellar Asset Contract instances', async () => {
    const entry = makeInstanceEntry(xdr.ContractExecutable.contractExecutableStellarAsset());
    const server = createServer([entry]);
    const result = await getContractInstance({
      contractId: CONTRACT_ID,
      network: 'testnet',
      server: server as unknown as rpc.Server,
    });
    expect(result.value?.executable).toEqual({ type: 'stellarAsset' });
  });

  it('returns exists false when the instance is missing', async () => {
    const server = createServer([]);
    const result = await getContractInstance({
      contractId: CONTRACT_ID,
      network: 'testnet',
      server: server as unknown as rpc.Server,
    });
    expect(result).toEqual({ exists: false });
  });
});
