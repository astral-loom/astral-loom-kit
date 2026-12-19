import { describe, it, expect, vi } from 'vitest';
import { StrKey, xdr, rpc } from '@stellar/stellar-sdk';
import {
  ContractEventIndexer,
  MemoryCheckpointStore,
  type ContractEventBatch,
  type IndexerCheckpoint,
  type RetentionGapInfo,
} from './indexer';
import { StellarErrorCode, StellarKitError } from '../errors';

const contractId = StrKey.encodeContract(Buffer.alloc(32, 5));

function makeEvent(id: string, ledger: number): rpc.Api.EventResponse {
  return {
    id,
    type: 'contract',
    ledger,
    ledgerClosedAt: '2026-01-01T00:00:00Z',
    transactionIndex: 1,
    operationIndex: 0,
    txHash: 'txhash',
    contractId: contractId as unknown as NonNullable<rpc.Api.EventResponse['contractId']>,
    topic: [xdr.ScVal.scvSymbol('transfer')],
    value: xdr.ScVal.scvU32(ledger),
  };
}

function makeEventsResponse(
  events: rpc.Api.EventResponse[],
  cursor: string,
  options: { oldestLedger?: number; latestLedger?: number } = {},
) {
  return {
    events,
    cursor,
    oldestLedger: options.oldestLedger ?? 1,
    latestLedger: options.latestLedger ?? 200,
    latestLedgerCloseTime: '2026-01-01T00:00:00Z',
    oldestLedgerCloseTime: '2026-01-01T00:00:00Z',
  };
}

describe('ContractEventIndexer', () => {
  it('syncs a batch, invokes the handler, and saves the checkpoint after success', async () => {
    const store = new MemoryCheckpointStore();
    const batches: ContractEventBatch[] = [];
    const saveSpy = vi.spyOn(store, 'saveCheckpoint');
    const getEvents = vi
      .fn()
      .mockResolvedValue(makeEventsResponse([makeEvent('e1', 100), makeEvent('e2', 101)], 'c1'));
    const getHealth = vi
      .fn()
      .mockResolvedValue({ status: 'healthy', oldestLedger: 50, latestLedger: 105 });
    const indexer = new ContractEventIndexer({
      server: { getEvents, getHealth } as unknown as rpc.Server,
      contractIds: [contractId],
      startLedger: 100,
      checkpointStore: store,
      onBatch: (batch) => {
        batches.push(batch);
      },
    });

    const result = await indexer.syncOnce();

    expect(batches).toHaveLength(1);
    expect(batches[0]!.events.map((event) => event.id)).toEqual(['e1', 'e2']);
    expect(batches[0]!.fromLedger).toBe(100);
    expect(batches[0]!.toLedger).toBe(101);
    expect(batches[0]!.ledger).toBe(101);
    expect(batches[0]!.cursor).toBe('c1');
    expect(saveSpy).toHaveBeenCalledWith({ ledger: 101, cursor: 'c1' });
    expect(result).toMatchObject({
      eventsProcessed: 2,
      batches: 1,
      gapDetected: false,
      checkpoint: { ledger: 101, cursor: 'c1' },
    });
    expect(getEvents).toHaveBeenCalledWith({
      filters: [{ type: 'contract', contractIds: [contractId] }],
      startLedger: 100,
      limit: 100,
    });
  });

  it('resumes from the persisted checkpoint cursor without reprocessing committed batches', async () => {
    const store = new MemoryCheckpointStore({ ledger: 101, cursor: 'c1' });
    const processed: string[] = [];
    const getEvents = vi
      .fn()
      .mockResolvedValue(makeEventsResponse([makeEvent('e3', 102)], 'c2', { latestLedger: 110 }));
    const getHealth = vi
      .fn()
      .mockResolvedValue({ status: 'healthy', oldestLedger: 10, latestLedger: 110 });
    const indexer = new ContractEventIndexer({
      server: { getEvents, getHealth } as unknown as rpc.Server,
      contractIds: [contractId],
      startLedger: 100,
      checkpointStore: store,
      onBatch: (batch) => {
        processed.push(...batch.events.map((event) => event.id));
      },
    });

    const result = await indexer.syncOnce();

    expect(processed).toEqual(['e3']);
    expect(getEvents).toHaveBeenCalledWith({
      filters: [{ type: 'contract', contractIds: [contractId] }],
      cursor: 'c1',
      limit: 100,
    });
    expect(await store.getCheckpoint()).toEqual({ ledger: 102, cursor: 'c2' });
    expect(result.eventsProcessed).toBe(1);
  });

  it('saves checkpoints only after the onBatch handler resolves', async () => {
    const store = new MemoryCheckpointStore();
    const saveSpy = vi.spyOn(store, 'saveCheckpoint');
    const getEvents = vi.fn().mockResolvedValue(makeEventsResponse([makeEvent('e1', 100)], 'c1'));
    const getHealth = vi
      .fn()
      .mockResolvedValue({ status: 'healthy', oldestLedger: 50, latestLedger: 105 });

    let shouldFail = true;
    const processed: string[] = [];
    const indexer = new ContractEventIndexer({
      server: { getEvents, getHealth } as unknown as rpc.Server,
      contractIds: [contractId],
      startLedger: 100,
      checkpointStore: store,
      onBatch: (batch) => {
        if (shouldFail) {
          throw new Error('database unavailable');
        }
        processed.push(...batch.events.map((event) => event.id));
      },
    });

    await expect(indexer.syncOnce()).rejects.toMatchObject({
      code: StellarErrorCode.UNKNOWN_ERROR,
    });
    expect(saveSpy).not.toHaveBeenCalled();
    expect(await store.getCheckpoint()).toBeNull();

    shouldFail = false;
    const retryResult = await indexer.syncOnce();
    expect(processed).toEqual(['e1']);
    expect(retryResult.eventsProcessed).toBe(1);
    expect(await store.getCheckpoint()).toEqual({ ledger: 100, cursor: 'c1' });
  });

  it('detects retention gaps via getHealth, emits a structured warning, and clamps start ledger', async () => {
    const store = new MemoryCheckpointStore();
    const gaps: RetentionGapInfo[] = [];
    const getEvents = vi
      .fn()
      .mockResolvedValue(
        makeEventsResponse([makeEvent('e1', 50)], 'c1', { oldestLedger: 50, latestLedger: 60 }),
      );
    const getHealth = vi
      .fn()
      .mockResolvedValue({ status: 'healthy', oldestLedger: 50, latestLedger: 60 });
    const indexer = new ContractEventIndexer({
      server: { getEvents, getHealth } as unknown as rpc.Server,
      contractIds: [contractId],
      startLedger: 10,
      checkpointStore: store,
      onBatch: () => undefined,
      onRetentionGap: (gap) => {
        gaps.push(gap);
      },
    });

    const result = await indexer.syncOnce();

    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({
      type: 'RETENTION_GAP',
      requestedStartLedger: 10,
      oldestLedger: 50,
      latestLedger: 60,
      skippedLedgers: 40,
    });
    expect(gaps[0]!.message).toContain('oldestLedger 50');
    expect(gaps[0]!.timestamp).toBeGreaterThan(0);
    expect(indexer.lastGap).toBe(gaps[0]);
    expect(result.gapDetected).toBe(true);
    expect(getEvents).toHaveBeenCalledWith(expect.objectContaining({ startLedger: 50 }));
  });

  it('detects retention gaps from getEvents metadata when getHealth is unavailable', async () => {
    const store = new MemoryCheckpointStore();
    const gaps: RetentionGapInfo[] = [];
    const getEvents = vi
      .fn()
      .mockResolvedValueOnce(
        makeEventsResponse([makeEvent('lost', 20)], 'c-old', {
          oldestLedger: 50,
          latestLedger: 60,
        }),
      )
      .mockResolvedValueOnce(
        makeEventsResponse([makeEvent('e50', 50)], 'c50', {
          oldestLedger: 50,
          latestLedger: 60,
        }),
      );
    const indexer = new ContractEventIndexer({
      server: { getEvents } as unknown as rpc.Server,
      contractIds: [contractId],
      startLedger: 10,
      checkpointStore: store,
      onBatch: () => undefined,
      onRetentionGap: (gap) => {
        gaps.push(gap);
      },
    });

    const result = await indexer.syncOnce();

    expect(gaps).toHaveLength(1);
    expect(gaps[0]!.requestedStartLedger).toBe(10);
    expect(gaps[0]!.oldestLedger).toBe(50);
    expect(result.gapDetected).toBe(true);
    expect(result.eventsProcessed).toBe(1);
    expect(getEvents).toHaveBeenNthCalledWith(2, expect.objectContaining({ startLedger: 50 }));
  });

  it('detects gaps on resume when a checkpoint cursor fell out of retention', async () => {
    const store = new MemoryCheckpointStore({ ledger: 10, cursor: 'expired-cursor' });
    const gaps: RetentionGapInfo[] = [];
    const getEvents = vi
      .fn()
      .mockResolvedValue(
        makeEventsResponse([makeEvent('e50', 50)], 'c50', { oldestLedger: 50, latestLedger: 60 }),
      );
    const getHealth = vi
      .fn()
      .mockResolvedValue({ status: 'healthy', oldestLedger: 50, latestLedger: 60 });
    const indexer = new ContractEventIndexer({
      server: { getEvents, getHealth } as unknown as rpc.Server,
      contractIds: [contractId],
      startLedger: 10,
      checkpointStore: store,
      onBatch: () => undefined,
      onRetentionGap: (gap) => {
        gaps.push(gap);
      },
    });

    const result = await indexer.syncOnce();

    expect(gaps).toHaveLength(1);
    expect(gaps[0]!.requestedStartLedger).toBe(11);
    expect(gaps[0]!.skippedLedgers).toBe(39);
    expect(result.gapDetected).toBe(true);
    expect(getEvents).toHaveBeenCalledWith(expect.objectContaining({ startLedger: 50 }));
    expect(getEvents.mock.calls[0]![0]).not.toHaveProperty('cursor');
  });

  it('paginates multiple batches and saves a checkpoint for each successful batch', async () => {
    const store = new MemoryCheckpointStore();
    const checkpoints: IndexerCheckpoint[] = [];
    const saveSpy = vi.spyOn(store, 'saveCheckpoint').mockImplementation(async (checkpoint) => {
      checkpoints.push(checkpoint);
      await MemoryCheckpointStore.prototype.saveCheckpoint.call(store, checkpoint);
    });
    const getEvents = vi
      .fn()
      .mockResolvedValueOnce(
        makeEventsResponse([makeEvent('e1', 100), makeEvent('e2', 101)], 'c1', {
          latestLedger: 110,
        }),
      )
      .mockResolvedValueOnce(
        makeEventsResponse([makeEvent('e3', 105)], 'c2', { latestLedger: 110 }),
      );
    const getHealth = vi
      .fn()
      .mockResolvedValue({ status: 'healthy', oldestLedger: 50, latestLedger: 110 });
    const batches: number[] = [];
    const indexer = new ContractEventIndexer({
      server: { getEvents, getHealth } as unknown as rpc.Server,
      contractIds: [contractId],
      startLedger: 100,
      batchSize: 2,
      checkpointStore: store,
      onBatch: (batch) => {
        batches.push(batch.events.length);
      },
    });

    const result = await indexer.syncOnce();

    expect(batches).toEqual([2, 1]);
    expect(saveSpy).toHaveBeenCalledTimes(2);
    expect(checkpoints).toEqual([
      { ledger: 101, cursor: 'c1' },
      { ledger: 105, cursor: 'c2' },
    ]);
    expect(result.eventsProcessed).toBe(3);
    expect(result.batches).toBe(2);
    expect(getEvents).toHaveBeenNthCalledWith(2, {
      filters: [{ type: 'contract', contractIds: [contractId] }],
      cursor: 'c1',
      limit: 2,
    });
  });

  it('maps RPC errors to typed StellarKitError', async () => {
    const store = new MemoryCheckpointStore();
    const getEvents = vi.fn().mockRejectedValue({ code: -32603, message: 'internal rpc failure' });
    const indexer = new ContractEventIndexer({
      server: { getEvents } as unknown as rpc.Server,
      contractIds: [contractId],
      startLedger: 100,
      checkpointStore: store,
      onBatch: () => undefined,
    });

    await expect(indexer.syncOnce()).rejects.toMatchObject({
      code: StellarErrorCode.RPC_ERROR,
    });
  });

  it('runs start/stop polling loop and reports errors through onError', async () => {
    const store = new MemoryCheckpointStore();
    const errors: StellarKitError[] = [];
    const getEvents = vi
      .fn()
      .mockRejectedValueOnce({ code: -32603, message: 'temporary failure' })
      .mockResolvedValue(makeEventsResponse([], 'c0'));
    const indexer = new ContractEventIndexer({
      server: { getEvents } as unknown as rpc.Server,
      contractIds: [contractId],
      startLedger: 100,
      checkpointStore: store,
      onBatch: () => undefined,
      onError: (error) => {
        errors.push(error);
      },
      pollIntervalMs: 10,
    });

    indexer.start();
    expect(indexer.isRunning).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 40));
    await indexer.stop();

    expect(indexer.isRunning).toBe(false);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.code).toBe(StellarErrorCode.RPC_ERROR);
    expect(getEvents.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it('validates constructor options with INVALID_INPUT errors', () => {
    const store = new MemoryCheckpointStore();
    const server = { getEvents: vi.fn() } as unknown as rpc.Server;

    expect(
      () =>
        new ContractEventIndexer({
          server,
          startLedger: 1,
          checkpointStore: store,
          onBatch: () => undefined,
        }),
    ).toThrow(StellarKitError);

    expect(
      () =>
        new ContractEventIndexer({
          server,
          contractIds: ['bad-contract'],
          startLedger: 1,
          checkpointStore: store,
          onBatch: () => undefined,
        }),
    ).toThrow(StellarKitError);

    expect(
      () =>
        new ContractEventIndexer({
          server,
          contractIds: [contractId],
          startLedger: 0,
          checkpointStore: store,
          onBatch: () => undefined,
        }),
    ).toThrow(StellarKitError);

    expect(
      () =>
        new ContractEventIndexer({
          server,
          contractIds: [contractId],
          startLedger: 1,
          checkpointStore: store,
          onBatch: () => undefined,
          batchSize: 0,
        }),
    ).toThrow(StellarKitError);
  });
});
