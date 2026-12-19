import { StrKey, rpc } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { createSorobanServer, type NetworkName } from '../network';

export interface IndexerCheckpoint {
  /** Last ledger that was fully processed by the batch handler. */
  ledger: number;
  /** RPC paging cursor for resuming after the last processed event. */
  cursor: string;
}

export interface CheckpointStore {
  getCheckpoint():
    Promise<IndexerCheckpoint | null | undefined> | IndexerCheckpoint | null | undefined;
  saveCheckpoint(checkpoint: IndexerCheckpoint): Promise<void> | void;
}

export interface RetentionGapInfo {
  type: 'RETENTION_GAP';
  /** Ledger the indexer wanted to start from. */
  requestedStartLedger: number;
  /** Oldest ledger still retained by the RPC server. */
  oldestLedger: number;
  /** Latest ledger known to the RPC server when the gap was detected. */
  latestLedger: number;
  /** Number of ledgers that can no longer be indexed. */
  skippedLedgers: number;
  /** Human-readable warning message. */
  message: string;
  /** Epoch milliseconds when the gap was detected. */
  timestamp: number;
}

export type RetentionGapWarning = RetentionGapInfo;

export interface ContractEventBatch {
  events: rpc.Api.EventResponse[];
  /** Paging cursor after the last event in this batch. */
  cursor: string;
  /** First ledger covered by this batch. */
  fromLedger: number;
  /** Highest ledger touched by events in this batch. */
  toLedger: number;
  /** Alias for `toLedger`: highest ledger touched by events in this batch. */
  ledger: number;
}

export interface ContractEventIndexerOptions {
  /** Preconfigured Soroban RPC server (useful for tests or custom transports). */
  server?: rpc.Server;
  /** Network used to create an RPC server when `server` is not provided. */
  network?: NetworkName;
  /** Optional custom Soroban RPC URL override. */
  rpcUrl?: string;
  /** Contract IDs (`C...`) to index. Either this or `filters` is required. */
  contractIds?: string[];
  /** Optional custom RPC event filters. Overrides the filter built from `contractIds`. */
  filters?: rpc.Api.EventFilter[];
  /** Ledger to start indexing from when no checkpoint exists. */
  startLedger: number;
  /** Persistent checkpoint store. */
  checkpointStore: CheckpointStore;
  /** Handler invoked for each batch. Checkpoints are saved only after it resolves. */
  onBatch: (batch: ContractEventBatch) => Promise<void> | void;
  /** Called when requested ledgers have fallen out of RPC retention. */
  onRetentionGap?: (gap: RetentionGapInfo) => void;
  /** Optional callback invoked when a background sync iteration fails. */
  onError?: (error: StellarKitError) => void;
  /** Maximum events requested per RPC page. Defaults to 100. */
  batchSize?: number;
  /** Delay between background sync iterations in milliseconds. Defaults to 5000. */
  pollIntervalMs?: number;
}

export interface EventIndexerSyncResult {
  /** Total events delivered to `onBatch` during this sync. */
  eventsProcessed: number;
  /** Number of batches delivered to `onBatch` during this sync. */
  batches: number;
  /** Checkpoint after this sync (last committed checkpoint or initial state). */
  checkpoint: IndexerCheckpoint;
  /** True if a retention gap was detected and reported during this sync. */
  gapDetected: boolean;
  /** Latest ledger reported by the RPC server, when known. */
  latestLedger?: number;
}

function invalidInput(message: string): StellarKitError {
  return new StellarKitError(StellarErrorCode.INVALID_INPUT, message);
}

function validatePositiveInteger(value: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw invalidInput(`${label} must be a positive integer.`);
  }
  return value;
}

/**
 * Simple in-memory checkpoint store. Useful for tests and local caches.
 */
export class MemoryCheckpointStore implements CheckpointStore {
  private checkpoint: IndexerCheckpoint | null;

  constructor(initial?: IndexerCheckpoint | null) {
    this.checkpoint = initial ? { ...initial } : null;
  }

  async getCheckpoint(): Promise<IndexerCheckpoint | null> {
    return this.checkpoint ? { ...this.checkpoint } : null;
  }

  async saveCheckpoint(checkpoint: IndexerCheckpoint): Promise<void> {
    this.checkpoint = { ...checkpoint };
  }
}

/**
 * Resumable Soroban contract event indexer with pluggable checkpoint
 * persistence, RPC retention-gap detection, and idempotent batch processing.
 */
export class ContractEventIndexer {
  private readonly server: rpc.Server;
  private readonly filters: rpc.Api.EventFilter[];
  private readonly startLedger: number;
  private readonly checkpointStore: CheckpointStore;
  private readonly onBatch: (batch: ContractEventBatch) => Promise<void> | void;
  private readonly onRetentionGap: ((gap: RetentionGapInfo) => void) | undefined;
  private readonly onError: ((error: StellarKitError) => void) | undefined;
  private readonly batchSize: number;
  private readonly pollIntervalMs: number;
  private running = false;
  private loopPromise: Promise<void> | undefined;
  private wakeSleep: (() => void) | undefined;
  private lastRetentionGap?: RetentionGapInfo;

  constructor(options: ContractEventIndexerOptions) {
    try {
      if (!options) {
        throw invalidInput('ContractEventIndexer requires an options object.');
      }
      const startLedger = validatePositiveInteger(options.startLedger, 'startLedger');
      if (!options.checkpointStore) {
        throw invalidInput('ContractEventIndexer requires a checkpointStore.');
      }
      if (typeof options.checkpointStore.getCheckpoint !== 'function') {
        throw invalidInput('checkpointStore must implement getCheckpoint().');
      }
      if (typeof options.checkpointStore.saveCheckpoint !== 'function') {
        throw invalidInput('checkpointStore must implement saveCheckpoint().');
      }
      if (typeof options.onBatch !== 'function') {
        throw invalidInput('ContractEventIndexer requires an onBatch handler.');
      }

      let filters: rpc.Api.EventFilter[];
      if (options.filters !== undefined) {
        if (!Array.isArray(options.filters) || options.filters.length === 0) {
          throw invalidInput('filters must be a non-empty array when provided.');
        }
        filters = options.filters;
      } else {
        if (!Array.isArray(options.contractIds) || options.contractIds.length === 0) {
          throw invalidInput('ContractEventIndexer requires at least one contractId or filter.');
        }
        for (const contractId of options.contractIds) {
          if (typeof contractId !== 'string' || !StrKey.isValidContract(contractId)) {
            throw invalidInput(`Invalid Soroban contract ID: ${String(contractId)}`);
          }
        }
        filters = [{ type: 'contract', contractIds: [...options.contractIds] }];
      }

      const batchSize = options.batchSize ?? 100;
      if (!Number.isInteger(batchSize) || batchSize <= 0 || batchSize > 10_000) {
        throw invalidInput('batchSize must be a positive integer.');
      }
      const pollIntervalMs = options.pollIntervalMs ?? 5_000;
      if (!Number.isFinite(pollIntervalMs) || pollIntervalMs < 0) {
        throw invalidInput('pollIntervalMs must be a non-negative finite number.');
      }

      this.server =
        options.server ?? createSorobanServer(options.network ?? 'testnet', options.rpcUrl);
      this.filters = filters;
      this.startLedger = startLedger;
      this.checkpointStore = options.checkpointStore;
      this.onBatch = options.onBatch;
      this.onRetentionGap = options.onRetentionGap;
      this.onError = options.onError;
      this.batchSize = batchSize;
      this.pollIntervalMs = pollIntervalMs;
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** True while the background polling loop is running. */
  get isRunning(): boolean {
    return this.running;
  }

  /** Most recent retention gap warning emitted by this indexer, if any. */
  get lastGap(): RetentionGapInfo | undefined {
    return this.lastRetentionGap;
  }

  private emitRetentionGap(
    requestedStartLedger: number,
    oldestLedger: number,
    latestLedger: number,
  ): void {
    const skippedLedgers = Math.max(0, oldestLedger - requestedStartLedger);
    const gap: RetentionGapInfo = {
      type: 'RETENTION_GAP',
      requestedStartLedger,
      oldestLedger,
      latestLedger,
      skippedLedgers,
      message: `Requested start ledger ${requestedStartLedger} is older than RPC retention oldestLedger ${oldestLedger}. ${skippedLedgers} ledger(s) are unavailable and were skipped.`,
      timestamp: Date.now(),
    };
    this.lastRetentionGap = gap;
    if (this.onRetentionGap) {
      try {
        this.onRetentionGap(gap);
      } catch {
        // Warning callbacks must never interrupt indexing.
      }
    }
  }

  private async fetchOldestLatestLedger(): Promise<{
    oldestLedger?: number;
    latestLedger?: number;
  }> {
    if (typeof this.server.getHealth !== 'function') {
      return {};
    }
    try {
      const health = await this.server.getHealth();
      return {
        oldestLedger: health.oldestLedger,
        latestLedger: health.latestLedger,
      };
    } catch {
      // Fall back to retention metadata on the getEvents response.
      return {};
    }
  }

  /**
   * Fetches and processes events until caught up, saving a checkpoint after
   * every batch whose `onBatch` handler resolves successfully.
   */
  async syncOnce(): Promise<EventIndexerSyncResult> {
    try {
      const storedCheckpoint = await this.checkpointStore.getCheckpoint();
      const hasCheckpoint = storedCheckpoint !== null && storedCheckpoint !== undefined;
      let cursor: string | undefined =
        hasCheckpoint &&
        typeof storedCheckpoint.cursor === 'string' &&
        storedCheckpoint.cursor.trim()
          ? storedCheckpoint.cursor
          : undefined;
      let lastProcessedLedger = hasCheckpoint ? storedCheckpoint.ledger : 0;
      let requestedStartLedger = hasCheckpoint ? lastProcessedLedger + 1 : this.startLedger;
      let effectiveStartLedger = requestedStartLedger;
      let gapDetected = false;
      let eventsProcessed = 0;
      let batches = 0;
      let latestCheckpoint: IndexerCheckpoint = hasCheckpoint
        ? { ledger: storedCheckpoint.ledger, cursor: storedCheckpoint.cursor }
        : { ledger: Math.max(0, requestedStartLedger - 1), cursor: cursor ?? '' };

      const { oldestLedger, latestLedger } = await this.fetchOldestLatestLedger();
      let knownLatestLedger = latestLedger;

      if (oldestLedger !== undefined && requestedStartLedger < oldestLedger) {
        this.emitRetentionGap(requestedStartLedger, oldestLedger, latestLedger ?? oldestLedger);
        gapDetected = true;
        effectiveStartLedger = oldestLedger;
        requestedStartLedger = oldestLedger;
        // The old cursor may also have fallen out of retention; switch to
        // ledger-range mode from the oldest available ledger instead.
        cursor = undefined;
      }

      for (let page = 0; page < 10_000; page++) {
        const request: rpc.Api.GetEventsRequest =
          cursor !== undefined
            ? { filters: this.filters, cursor, limit: this.batchSize }
            : { filters: this.filters, startLedger: effectiveStartLedger, limit: this.batchSize };
        const response = await this.server.getEvents(request);
        knownLatestLedger = response.latestLedger ?? knownLatestLedger;

        if (
          !gapDetected &&
          cursor === undefined &&
          typeof response.oldestLedger === 'number' &&
          effectiveStartLedger < response.oldestLedger
        ) {
          this.emitRetentionGap(effectiveStartLedger, response.oldestLedger, response.latestLedger);
          gapDetected = true;
          effectiveStartLedger = response.oldestLedger;
          // Re-request from the oldest available ledger.
          continue;
        }

        const events = response.events ?? [];
        if (events.length === 0) {
          break;
        }

        const firstEvent = events[0];
        const lastEvent = events[events.length - 1];
        if (!firstEvent || !lastEvent) {
          break;
        }
        let toLedger = firstEvent.ledger;
        for (const event of events) {
          if (event.ledger > toLedger) {
            toLedger = event.ledger;
          }
        }
        const batchCursor =
          response.cursor && response.cursor.trim() ? response.cursor : lastEvent.id;
        const fromLedger = cursor === undefined ? effectiveStartLedger : lastProcessedLedger + 1;
        const batch: ContractEventBatch = {
          events,
          cursor: batchCursor,
          fromLedger,
          toLedger,
          ledger: toLedger,
        };

        // Save the checkpoint only after the user's handler resolves.
        await this.onBatch(batch);
        const nextCheckpoint: IndexerCheckpoint = { ledger: toLedger, cursor: batchCursor };
        await this.checkpointStore.saveCheckpoint(nextCheckpoint);

        eventsProcessed += events.length;
        batches += 1;
        lastProcessedLedger = toLedger;
        latestCheckpoint = nextCheckpoint;
        effectiveStartLedger = toLedger + 1;

        const cursorAdvanced = batchCursor !== cursor;
        cursor = batchCursor;

        if (!cursorAdvanced || events.length < this.batchSize) {
          break;
        }
      }

      return {
        eventsProcessed,
        batches,
        checkpoint: latestCheckpoint,
        gapDetected,
        ...(knownLatestLedger === undefined ? {} : { latestLedger: knownLatestLedger }),
      };
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /**
   * Starts the background indexing loop. The loop runs `syncOnce()` every
   * `pollIntervalMs` until `stop()` is called.
   */
  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.loopPromise = this.runLoop();
  }

  private async runLoop(): Promise<void> {
    while (this.running) {
      try {
        await this.syncOnce();
      } catch (error) {
        const mapped = mapStellarError(error);
        if (this.onError) {
          try {
            this.onError(mapped);
          } catch {
            // Error callbacks must never interrupt the loop.
          }
        }
      }
      if (!this.running) {
        break;
      }
      await this.sleep(this.pollIntervalMs);
    }
  }

  private sleep(ms: number): Promise<void> {
    if (!this.running) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.wakeSleep = undefined;
        resolve();
      }, ms);
      this.wakeSleep = () => {
        clearTimeout(timer);
        this.wakeSleep = undefined;
        resolve();
      };
    });
  }

  /** Stops the background loop and waits for any in-flight sync to finish. */
  async stop(): Promise<void> {
    this.running = false;
    if (this.wakeSleep) {
      this.wakeSleep();
    }
    if (this.loopPromise) {
      const promise = this.loopPromise;
      this.loopPromise = undefined;
      await promise;
    }
  }
}
