import { describe, expect, it } from 'vitest';
import { Keypair, SorobanDataBuilder, StrKey, Transaction, rpc, xdr } from '@stellar/stellar-sdk';
import { MockSorobanServer } from './mock-soroban-server';
import {
  StellarErrorCode,
  StellarKitError,
  buildInvokeContractTx,
  buildPayment,
  jsToScVal,
  prepareContractTx,
  readContract,
  simulateContractCall,
  submitAndPollTx,
} from '../index';

const contractId = StrKey.encodeContract(Buffer.alloc(32, 8));
const source = Keypair.random().publicKey();

function invokeTx() {
  return buildInvokeContractTx({
    contractId,
    method: 'balance',
    args: [jsToScVal(source, 'address')],
    source,
    sourceSequence: '1',
    network: 'testnet',
  });
}

function paymentTx() {
  return buildPayment({
    source,
    sourceSequence: '10',
    destination: Keypair.random().publicKey(),
    assetCode: 'XLM',
    amount: '5',
    network: 'testnet',
  });
}

describe('MockSorobanServer', () => {
  it('extends rpc.Server so it can be injected anywhere an RPC server is accepted', () => {
    const server = new MockSorobanServer({ url: 'https://rpc.example.test' });
    expect(server).toBeInstanceOf(rpc.Server);
    expect(server.serverURL.toString()).toBe('https://rpc.example.test/');
  });

  describe('simulation responses', () => {
    it('returns successful simulation results and decodes them through readContract', async () => {
      const server = new MockSorobanServer({
        latestLedger: 77,
        simulation: {
          status: 'success',
          retval: jsToScVal(500n, 'i128'),
          minResourceFee: '1234',
          auth: [],
        },
      });

      const value = await readContract<bigint>({
        contractId,
        method: 'balance',
        args: [jsToScVal(source, 'address')],
        network: 'testnet',
        server,
      });

      expect(value).toBe(500n);
      expect(server.callCount('simulateTransaction')).toBe(1);

      const response = await server.simulateTransaction(invokeTx());
      expect(rpc.Api.isSimulationError(response)).toBe(false);
      expect(rpc.Api.isSimulationRestore(response)).toBe(false);
      expect(response).toMatchObject({
        id: 'mock-simulation-1',
        latestLedger: 77,
        minResourceFee: '1234',
      });
      if (!rpc.Api.isSimulationSuccess(response)) {
        throw new Error('Expected a successful simulation response.');
      }
      expect(response.result?.retval).toEqual(jsToScVal(500n, 'i128'));
      expect(response.events).toEqual([]);
    });

    it('assembles prepared transactions from successful simulations', async () => {
      const server = new MockSorobanServer({
        simulation: { status: 'success', minResourceFee: '2500' },
      });

      const prepared = await prepareContractTx({
        contractId,
        method: 'transfer',
        args: [jsToScVal(10n, 'i128')],
        source,
        sourceSequence: '1',
        network: 'testnet',
        server,
      });

      expect(prepared).toBeInstanceOf(Transaction);
      expect(prepared.operations).toHaveLength(1);
      expect(prepared.operations[0]?.type).toBe('invokeHostFunction');
      const envelope = prepared.toEnvelope() as unknown as {
        v1: {
          tx: {
            ext: { type: string; value?: { resourceFee?: bigint | string | number } };
          };
        };
      };
      expect(envelope.v1.tx.ext.type).toBe('sorobanData');
      expect(String(envelope.v1.tx.ext.value?.resourceFee)).toBe('2500');
      expect(server.wasCalled('simulateTransaction')).toBe(true);
    });

    it('reports restore simulations with a populated restorePreamble', async () => {
      const server = new MockSorobanServer({
        simulation: {
          status: 'restore',
          minResourceFee: '100',
          restoreMinResourceFee: '450',
          restoreTransactionData: new SorobanDataBuilder(),
        },
      });
      const tx = invokeTx();

      const result = await simulateContractCall({ transaction: tx, network: 'testnet', server });
      expect(result.status).toBe('restore');
      if (result.status !== 'restore') {
        throw new Error('Expected restore status.');
      }
      expect(result.minResourceFee).toBe('100');
      expect(result.restorePreamble.minResourceFee).toBe('450');
      expect(result.restorePreamble.transactionData).toBeInstanceOf(SorobanDataBuilder);
      expect(result.restorePreamble.transactionData.build()).toBeInstanceOf(
        xdr.SorobanTransactionData,
      );

      await expect(
        readContract({ contractId, method: 'balance', network: 'testnet', server }),
      ).rejects.toMatchObject({
        code: StellarErrorCode.RESTORE_REQUIRED,
      });
    });

    it('throws RESTORE_REQUIRED from prepareContractTx when restoration is needed', async () => {
      const server = new MockSorobanServer({ simulation: { status: 'restore' } });

      await expect(
        prepareContractTx({
          contractId,
          method: 'transfer',
          source,
          sourceSequence: '1',
          network: 'testnet',
          server,
        }),
      ).rejects.toMatchObject({
        code: StellarErrorCode.RESTORE_REQUIRED,
      });
    });

    it('returns error simulations and maps them to StellarKitError codes', async () => {
      const contractErrorServer = new MockSorobanServer({
        simulation: { status: 'error', error: 'HostError: Error(Contract, #4)' },
      });

      await expect(
        readContract({
          contractId,
          method: 'fail',
          network: 'testnet',
          server: contractErrorServer,
        }),
      ).rejects.toSatisfy(
        (error: unknown) =>
          error instanceof StellarKitError &&
          error.code === StellarErrorCode.SIMULATION_FAILED &&
          error.message.includes('HostError: Error(Contract, #4)'),
      );

      const resourceErrorServer = new MockSorobanServer({
        simulation: { error: 'HostError: budget exceeded' },
      });
      await expect(
        simulateContractCall({
          transaction: invokeTx(),
          network: 'testnet',
          server: resourceErrorServer,
        }),
      ).rejects.toMatchObject({
        code: StellarErrorCode.RESOURCE_EXHAUSTED,
      });

      const restoreErrorServer = new MockSorobanServer({
        simulation: { status: 'error', error: 'restore required for archived contract entry' },
      });
      await expect(
        simulateContractCall({
          transaction: invokeTx(),
          network: 'testnet',
          server: restoreErrorServer,
        }),
      ).rejects.toMatchObject({
        code: StellarErrorCode.RESTORE_REQUIRED,
      });
    });

    it('passes full SDK-shaped simulation responses through unchanged', async () => {
      const success = {
        id: 'full-success',
        latestLedger: 10,
        events: [],
        _parsed: true,
        transactionData: new SorobanDataBuilder(),
        minResourceFee: '10',
        result: { auth: [], retval: jsToScVal(7, 'u32') },
      } as rpc.Api.SimulateTransactionSuccessResponse;
      const error = {
        id: 'full-error',
        latestLedger: 10,
        events: [],
        _parsed: true,
        error: 'HostError: Error(Contract, #4)',
      } as rpc.Api.SimulateTransactionErrorResponse;
      const restore = {
        id: 'full-restore',
        latestLedger: 10,
        events: [],
        _parsed: true,
        minResourceFee: '10',
        transactionData: new SorobanDataBuilder(),
        result: { auth: [], retval: xdr.ScVal.scvVoid() },
        restorePreamble: {
          minResourceFee: '20',
          transactionData: new SorobanDataBuilder(),
        },
      } as rpc.Api.SimulateTransactionRestoreResponse;

      const server = new MockSorobanServer();
      server.queueSimulations(success, error, restore);

      await expect(server.simulateTransaction(invokeTx())).resolves.toBe(success);
      await expect(server.simulateTransaction(invokeTx())).resolves.toBe(error);
      await expect(server.simulateTransaction(invokeTx())).resolves.toBe(restore);
    });

    it('supports setting, queueing, and resetting simulation responses', async () => {
      const server = new MockSorobanServer({
        simulation: { status: 'success', retval: jsToScVal(1, 'u32') },
      });
      const tx = invokeTx();

      const first = await server.simulateTransaction(tx);
      expect(rpc.Api.isSimulationSuccess(first) && first.result?.retval).toEqual(
        jsToScVal(1, 'u32'),
      );

      server.queueSimulation({ status: 'error', error: 'HostError: broken' });
      const second = await server.simulateTransaction(tx);
      expect(rpc.Api.isSimulationError(second)).toBe(true);

      // The last queued response repeats once the queue is exhausted.
      const third = await server.simulateTransaction(tx);
      expect(rpc.Api.isSimulationError(third)).toBe(true);

      server.setSimulation({ status: 'success', returnValue: jsToScVal(2, 'u32') });
      const fourth = await server.simulateTransaction(tx);
      expect(rpc.Api.isSimulationSuccess(fourth)).toBe(true);
      if (rpc.Api.isSimulationSuccess(fourth)) {
        expect(fourth.result?.retval).toEqual(jsToScVal(2, 'u32'));
      }

      server.reset();
      expect(server.callCount()).toBe(0);
      const fifth = await server.simulateTransaction(tx);
      expect(rpc.Api.isSimulationSuccess(fifth)).toBe(true);
      expect(server.calls[0]?.args).toEqual([tx]);
    });
  });

  describe('submission and polling', () => {
    it('polls through multiple NOT_FOUND responses until SUCCESS', async () => {
      const tx = paymentTx();
      const server = new MockSorobanServer({
        latestLedger: 20,
        sendTransaction: { hash: 'abc123', latestLedger: 19 },
        pollResponses: [
          { status: 'NOT_FOUND' },
          { status: 'NOT_FOUND', latestLedger: 21 },
          {
            status: 'SUCCESS',
            ledger: 22,
            returnValue: jsToScVal(99n, 'i128'),
          },
        ],
      });

      const receipt = await submitAndPollTx<bigint>({
        transaction: tx,
        network: 'testnet',
        server,
        pollIntervalMs: 0,
        maxAttempts: 5,
      });

      expect(receipt).toMatchObject({
        hash: 'abc123',
        status: 'SUCCESS',
        ledger: 22,
        decodedResult: 99n,
      });
      expect(receipt.returnValue).toEqual(jsToScVal(99n, 'i128'));
      expect(server.callCount('sendTransaction')).toBe(1);
      expect(server.callCount('getTransaction')).toBe(3);
      expect(server.getCalls('getTransaction').map((call) => call.args)).toEqual([
        ['abc123'],
        ['abc123'],
        ['abc123'],
      ]);
      expect(server.calls).toHaveLength(4);
    });

    it('supports pollStatuses shorthand and derives the default hash from the transaction', async () => {
      const tx = paymentTx();
      const expectedHash = Buffer.from(tx.hash()).toString('hex');
      const server = new MockSorobanServer({
        latestLedger: 33,
        pollStatuses: ['NOT_FOUND', 'SUCCESS'],
      });

      const receipt = await submitAndPollTx({
        transaction: tx,
        network: 'testnet',
        server,
        pollIntervalMs: 0,
      });

      expect(receipt.hash).toBe(expectedHash);
      expect(receipt.ledger).toBe(33);
      expect(receipt.returnValue).toBeUndefined();
      expect(server.callCount('getTransaction')).toBe(2);
    });

    it('throws TX_EXPIRED after maxAttempts NOT_FOUND responses', async () => {
      const server = new MockSorobanServer({
        sendTransaction: { hash: 'stuck' },
        pollResponses: [{ status: 'NOT_FOUND' }],
      });

      await expect(
        submitAndPollTx({
          transaction: paymentTx(),
          network: 'testnet',
          server,
          pollIntervalMs: 0,
          maxAttempts: 3,
        }),
      ).rejects.toSatisfy(
        (error: unknown) =>
          error instanceof StellarKitError &&
          error.code === StellarErrorCode.TX_EXPIRED &&
          error.message.includes('stuck'),
      );
      expect(server.callCount('getTransaction')).toBe(3);
    });

    it('maps FAILED poll statuses and ERROR submission statuses to SIMULATION_FAILED', async () => {
      const failedServer = new MockSorobanServer({
        sendTransaction: { hash: 'tx-failed' },
        pollStatuses: ['NOT_FOUND', 'FAILED'],
      });
      await expect(
        submitAndPollTx({
          transaction: paymentTx(),
          network: 'testnet',
          server: failedServer,
          pollIntervalMs: 0,
        }),
      ).rejects.toMatchObject({
        code: StellarErrorCode.SIMULATION_FAILED,
      });

      const rejectedServer = new MockSorobanServer({
        sendTransaction: { status: 'ERROR' },
      });
      await expect(
        submitAndPollTx({
          transaction: paymentTx(),
          network: 'testnet',
          server: rejectedServer,
          pollIntervalMs: 0,
        }),
      ).rejects.toMatchObject({
        code: StellarErrorCode.SIMULATION_FAILED,
      });
      expect(rejectedServer.callCount('getTransaction')).toBe(0);
    });

    it('supports send response handlers, queues, and explicit overrides', async () => {
      const tx = paymentTx();
      const handlerServer = new MockSorobanServer({
        sendTransaction: (submitted) => ({
          hash: `handler-${submitted.hash().length}`,
          latestLedger: 44,
        }),
      });
      await expect(handlerServer.sendTransaction(tx)).resolves.toMatchObject({
        hash: `handler-${tx.hash().length}`,
        latestLedger: 44,
        status: 'PENDING',
      });

      const queuedServer = new MockSorobanServer({
        sendTransaction: [{ hash: 'one' }, { hash: 'two', latestLedger: 9 }],
      });
      await expect(queuedServer.sendTransaction(tx)).resolves.toMatchObject({ hash: 'one' });
      await expect(queuedServer.sendTransaction(tx)).resolves.toMatchObject({
        hash: 'two',
        latestLedger: 9,
      });
      queuedServer.setSendTransactionResponse({ hash: 'three', status: 'DUPLICATE' });
      await expect(queuedServer.sendTransaction(tx)).resolves.toMatchObject({
        hash: 'three',
        status: 'DUPLICATE',
      });
      queuedServer.queueSendTransactionResponse({ hash: 'four' });
      await expect(queuedServer.sendTransaction(tx)).resolves.toMatchObject({ hash: 'four' });
    });

    it('supports explicit poll responses, queues, and reset', async () => {
      const server = new MockSorobanServer({
        transactionHash: 'fixed-hash',
        pollResponses: [{ status: 'NOT_FOUND' }],
      });

      const notFound = await server.getTransaction('fixed-hash');
      expect(notFound.status).toBe(rpc.Api.GetTransactionStatus.NOT_FOUND);
      expect(notFound).toMatchObject({ latestLedger: 1, oldestLedger: 0 });

      server.setPollResponse({ status: 'SUCCESS', ledger: 8, latestLedger: 8 });
      const success = await server.getTransaction('fixed-hash');
      expect(success).toMatchObject({
        status: rpc.Api.GetTransactionStatus.SUCCESS,
        ledger: 8,
        latestLedger: 8,
      });

      server.queuePollStatuses('FAILED');
      const failed = await server.getTransaction('fixed-hash');
      expect(failed.status).toBe(rpc.Api.GetTransactionStatus.FAILED);

      server.queueTransactionResponses({ status: 'NOT_FOUND' });
      expect((await server.getTransaction('fixed-hash')).status).toBe(
        rpc.Api.GetTransactionStatus.NOT_FOUND,
      );
      server.setTransactionResponse({ status: 'SUCCESS', ledger: 12 });
      expect(await server.getTransaction('fixed-hash')).toMatchObject({
        status: rpc.Api.GetTransactionStatus.SUCCESS,
        ledger: 12,
      });

      expect(server.getCalls('getTransaction')).toHaveLength(5);
      server.resetCalls();
      expect(server.callCount()).toBe(0);
      server.reset();
      expect((await server.getTransaction('fixed-hash')).status).toBe(
        rpc.Api.GetTransactionStatus.SUCCESS,
      );
    });
  });
});
