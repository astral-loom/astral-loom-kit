import { describe, it, expect, vi } from 'vitest';
import { Keypair, StrKey, rpc } from '@stellar/stellar-sdk';
import { readContractBatch, type BatchReadCall } from './batch';
import { jsToScVal } from './helpers';
import { StellarErrorCode } from '../errors';

const contractId = StrKey.encodeContract(Buffer.alloc(32, 9));
const account = Keypair.random().publicKey();

function successResponse(value: number) {
  return {
    id: '1',
    latestLedger: 100,
    minResourceFee: '100',
    transactionData: {},
    result: { retval: jsToScVal(value, 'u32'), auth: [] },
  };
}

describe('readContractBatch', () => {
  it('preserves input order and never exceeds the concurrency limit', async () => {
    let active = 0;
    let maxActive = 0;
    let callIndex = 0;
    const server = {
      simulateTransaction: vi.fn(async () => {
        const index = callIndex++;
        active += 1;
        maxActive = Math.max(maxActive, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
        return successResponse(index);
      }),
    } as unknown as rpc.Server;

    const calls: BatchReadCall[] = Array.from({ length: 8 }, (_, index) => ({
      contractId,
      method: `m${index}`,
    }));
    const results = await readContractBatch<number>(calls, {
      network: 'testnet',
      server,
      concurrency: 2,
    });

    expect(results).toHaveLength(8);
    expect(maxActive).toBeLessThanOrEqual(2);
    expect(results.map((r) => (r.status === 'fulfilled' ? r.value : -1))).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7,
    ]);
  });

  it('maps per-call errors to StellarKitError without discarding siblings', async () => {
    let index = 0;
    const server = {
      simulateTransaction: vi.fn(async () => {
        const current = index++;
        if (current === 1) {
          return { id: '2', latestLedger: 100, error: 'HostError: Error(Contract, #4)' };
        }
        return successResponse(current);
      }),
    } as unknown as rpc.Server;

    const results = await readContractBatch<number>(
      [
        { contractId, method: 'ok0' },
        { contractId, method: 'fail' },
        { contractId, method: 'ok2' },
      ],
      { network: 'testnet', server, concurrency: 5 },
    );

    expect(results[0]).toEqual({ status: 'fulfilled', value: 0 });
    expect(results[1]).toMatchObject({
      status: 'rejected',
      error: { code: StellarErrorCode.SIMULATION_FAILED },
    });
    expect(results[2]).toEqual({ status: 'fulfilled', value: 2 });
  });

  it('handles empty call arrays and rejects invalid concurrency', async () => {
    const server = { simulateTransaction: vi.fn() } as unknown as rpc.Server;
    await expect(readContractBatch([], { network: 'testnet', server })).resolves.toEqual([]);
    await expect(
      readContractBatch([{ contractId, method: 'm' }], {
        network: 'testnet',
        server,
        concurrency: 0,
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
  });

  it('cancels queued calls cleanly when AbortSignal fires mid-batch', async () => {
    const controller = new AbortController();
    let releaseFirst: (() => void) | undefined;
    const firstStarted = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let calls = 0;
    const server = {
      simulateTransaction: vi.fn(async () => {
        calls += 1;
        await firstStarted;
        return successResponse(1);
      }),
    } as unknown as rpc.Server;

    const promise = readContractBatch<number>(
      [
        { contractId, method: 'first' },
        { contractId, method: 'second' },
        { contractId, method: 'third' },
      ],
      { network: 'testnet', server, concurrency: 1, signal: controller.signal },
    );

    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();
    // Release the in-flight simulation so the worker loop can finish.
    (releaseFirst as unknown as () => void)();

    const results = await promise;
    expect(results).toHaveLength(3);
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    expect(results[1]).toMatchObject({
      status: 'rejected',
      error: { code: StellarErrorCode.ABORTED },
    });
    expect(calls).toBeLessThanOrEqual(1);
    expect(account).toBeTruthy();
  });
});
