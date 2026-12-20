import { describe, expect, it, vi } from 'vitest';
import {
  Account,
  Keypair,
  Networks,
  SorobanDataBuilder,
  StrKey,
  Transaction,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';
import { SorobanContractClient } from './client';
import { invokeContractWithWallet, type InvokeContractPhase } from './invoke-workflow';
import { StellarErrorCode, StellarKitError } from '../errors';
import type { WalletAdapter } from '../wallets/adapters';

const contractId = StrKey.encodeContract(Buffer.alloc(32, 7));
const source = Keypair.random().publicKey();

function successSimulation() {
  return {
    id: 'sim',
    latestLedger: 100,
    minResourceFee: '100',
    transactionData: new SorobanDataBuilder().setResourceFee('100').build().toXdr('base64'),
    result: { retval: xdr.ScVal.scvU32(1), auth: [] },
    results: [{ auth: [], xdr: xdr.ScVal.scvU32(1).toXDR('base64') }],
  };
}

function makeServer() {
  return {
    getAccount: vi.fn(async () => new Account(source, '5')),
    simulateTransaction: vi.fn().mockResolvedValue(successSimulation()),
    sendTransaction: vi.fn().mockResolvedValue({ status: 'PENDING', hash: 'abc123' }),
    getTransaction: vi.fn().mockResolvedValue({
      status: rpc.Api.GetTransactionStatus.SUCCESS,
      ledger: 999,
      returnValue: xdr.ScVal.scvU32(7),
    }),
  } as unknown as rpc.Server;
}

function makeAdapter(): WalletAdapter {
  return {
    connect: vi.fn(async () => source),
    getPublicKey: vi.fn(async () => source),
    isConnected: vi.fn(async () => true),
    signTransaction: vi.fn(async (tx: Transaction) => tx.toXDR()),
  };
}

describe('invokeContractWithWallet', () => {
  it('emits lifecycle phases in exact deterministic order', async () => {
    const server = makeServer();
    const adapter = makeAdapter();
    const phases: InvokeContractPhase[] = [];
    const result = await invokeContractWithWallet<number>({
      contractId,
      method: 'increment',
      network: 'testnet',
      adapter,
      server,
      pollIntervalMs: 0,
      maxAttempts: 2,
      onPhaseChange: (phase) => phases.push(phase),
    });

    expect(phases).toEqual([
      'fetching_account',
      'simulating',
      'awaiting_signature',
      'submitting',
      'polling',
      'confirmed',
    ]);
    expect(result.hash).toBe('abc123');
    expect(result.decodedResult).toBe(7);
    expect(adapter.signTransaction).toHaveBeenCalledTimes(1);
    expect(server.getAccount).toHaveBeenCalledWith(source);
  });
});

describe('SorobanContractClient', () => {
  it('reuses the server across read, simulate, prepare, and invoke', async () => {
    const server = makeServer();
    const client = new SorobanContractClient({
      contractId,
      network: 'testnet',
      server,
    });

    const readValue = await client.read<number>('balance');
    expect(readValue).toBe(1);
    expect(server.simulateTransaction).toHaveBeenCalledTimes(1);

    const simulation = await client.simulate<number>('balance');
    expect(simulation.status).toBe('success');
    expect(server.simulateTransaction).toHaveBeenCalledTimes(2);

    const prepared = await client.prepare('increment');
    expect(prepared).toBeInstanceOf(Transaction);
    expect(server.getAccount).toHaveBeenCalledTimes(0);
    expect(server.simulateTransaction).toHaveBeenCalledTimes(3);

    const adapter = makeAdapter();
    const withAdapter = client.withAdapter(adapter);
    const result = await withAdapter.invoke<number>('increment', [], {
      pollIntervalMs: 0,
      maxAttempts: 2,
    });
    expect(result.decodedResult).toBe(7);
    expect(withAdapter.server).toBe(server);
    expect(server.getAccount).toHaveBeenCalledTimes(1);
    expect(server.sendTransaction).toHaveBeenCalledTimes(1);
  });

  it('rejects invoke without an adapter immediately and validates contract IDs', async () => {
    const server = makeServer();
    const client = new SorobanContractClient({ contractId, network: 'testnet', server });
    await expect(client.invoke('increment')).rejects.toMatchObject({
      code: StellarErrorCode.INVALID_INPUT,
    });
    expect(server.getAccount).not.toHaveBeenCalled();

    expect(
      () => new SorobanContractClient({ contractId: source, network: 'testnet', server }),
    ).toThrow(StellarKitError);
  });

  it('signs a valid testnet transaction with the adapter', async () => {
    const kp = Keypair.random();
    const server = makeServer();
    const adapter: WalletAdapter = {
      connect: vi.fn(async () => kp.publicKey()),
      getPublicKey: vi.fn(async () => kp.publicKey()),
      isConnected: vi.fn(async () => true),
      signTransaction: vi.fn(async (tx) => {
        tx.sign(kp);
        expect(tx.networkPassphrase).toBe(Networks.TESTNET);
        return tx.toXDR();
      }),
    };
    const client = new SorobanContractClient({
      contractId,
      network: 'testnet',
      server,
    }).withAdapter(adapter);
    const result = await client.invoke('increment', [], { pollIntervalMs: 0, maxAttempts: 1 });
    expect(result.status).toBe('SUCCESS');
  });
});
