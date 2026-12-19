import { afterEach, describe, expect, it, vi } from 'vitest';
import { Keypair, rpc } from '@stellar/stellar-sdk';
import {
  buildInvokeContractTx,
  prepareContractTx,
  readContract,
  simulateContractCall,
  submitAndPollTx,
} from '../soroban/helpers';
import { fundTestnetAccount } from './config';
import { createManagedAbortContext } from './abort';
import { StellarErrorCode, StellarKitError } from '../errors';

const VALID_CONTRACT_ID = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

describe('AbortSignal and timeoutMs support', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('cancels submitAndPollTx immediately during polling sleep when signal aborts', async () => {
    vi.useFakeTimers();

    const source = Keypair.random().publicKey();
    const tx = buildInvokeContractTx({
      contractId: VALID_CONTRACT_ID,
      method: 'ping',
      source,
      sourceSequence: '1',
      network: 'testnet',
    });

    const server = {
      sendTransaction: vi.fn().mockResolvedValue({ status: 'PENDING', hash: 'abc123' }),
      getTransaction: vi.fn().mockResolvedValue({ status: rpc.Api.GetTransactionStatus.NOT_FOUND }),
    } as unknown as rpc.Server;

    const controller = new AbortController();
    const promise = submitAndPollTx({
      transaction: tx,
      network: 'testnet',
      server,
      pollIntervalMs: 60_000,
      maxAttempts: 10,
      signal: controller.signal,
    });

    // Let sendTransaction and first getTransaction resolve so we enter the 60s sleep
    await vi.advanceTimersByTimeAsync(0);
    expect(server.getTransaction).toHaveBeenCalledTimes(1);

    // Abort immediately without advancing the 60s pollIntervalMs timer
    controller.abort(new Error('Component unmounted'));

    await expect(promise).rejects.toSatisfy(
      (err: unknown) => err instanceof StellarKitError && err.code === StellarErrorCode.ABORTED,
    );
    expect(server.getTransaction).toHaveBeenCalledTimes(1);
  });

  it('enforces timeoutMs in submitAndPollTx and rejects with NETWORK_TIMEOUT', async () => {
    vi.useFakeTimers();

    const source = Keypair.random().publicKey();
    const tx = buildInvokeContractTx({
      contractId: VALID_CONTRACT_ID,
      method: 'ping',
      source,
      sourceSequence: '1',
      network: 'testnet',
    });

    const server = {
      sendTransaction: vi.fn().mockResolvedValue({ status: 'PENDING', hash: 'def456' }),
      getTransaction: vi.fn().mockResolvedValue({ status: rpc.Api.GetTransactionStatus.NOT_FOUND }),
    } as unknown as rpc.Server;

    const promise = submitAndPollTx({
      transaction: tx,
      network: 'testnet',
      server,
      pollIntervalMs: 5_000,
      maxAttempts: 10,
      timeoutMs: 250,
    });

    const assertion = expect(promise).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof StellarKitError && err.code === StellarErrorCode.NETWORK_TIMEOUT,
    );

    await vi.advanceTimersByTimeAsync(250);
    await assertion;
  });

  it('enforces timeoutMs on simulateContractCall and readContract', async () => {
    vi.useFakeTimers();

    const neverResolvingServer = {
      simulateTransaction: vi.fn().mockReturnValue(new Promise(() => {})),
    } as unknown as rpc.Server;

    const source = Keypair.random().publicKey();
    const tx = buildInvokeContractTx({
      contractId: VALID_CONTRACT_ID,
      method: 'ping',
      source,
      sourceSequence: '1',
      network: 'testnet',
    });

    const simPromise = simulateContractCall({
      transaction: tx,
      network: 'testnet',
      server: neverResolvingServer,
      timeoutMs: 100,
    });
    const simAssertion = expect(simPromise).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof StellarKitError && err.code === StellarErrorCode.NETWORK_TIMEOUT,
    );

    await vi.advanceTimersByTimeAsync(100);
    await simAssertion;

    const controller = new AbortController();
    controller.abort();

    await expect(
      readContract({
        contractId: VALID_CONTRACT_ID,
        method: 'ping',
        network: 'testnet',
        server: neverResolvingServer,
        signal: controller.signal,
      }),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof StellarKitError && err.code === StellarErrorCode.ABORTED,
    );
  });

  it('supports AbortSignal in prepareContractTx', async () => {
    const controller = new AbortController();
    controller.abort();

    const server = {
      simulateTransaction: vi.fn(),
    } as unknown as rpc.Server;

    await expect(
      prepareContractTx({
        contractId: VALID_CONTRACT_ID,
        method: 'ping',
        source: Keypair.random().publicKey(),
        sourceSequence: '1',
        network: 'testnet',
        server,
        signal: controller.signal,
      }),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof StellarKitError && err.code === StellarErrorCode.ABORTED,
    );
    expect(server.simulateTransaction).not.toHaveBeenCalled();
  });

  it('passes signal to fetch() in fundTestnetAccount and maps aborts/timeouts', async () => {
    const publicKey = Keypair.random().publicKey();
    let capturedSignal: AbortSignal | undefined;

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
      capturedSignal = init?.signal ?? undefined;
      return Promise.resolve(new Response('ok', { status: 200 }));
    });

    const controller = new AbortController();
    await fundTestnetAccount(publicKey, 'testnet', { signal: controller.signal, timeoutMs: 5_000 });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal?.aborted).toBe(false);

    // Pre-aborted signal rejects with ABORTED without calling fetch
    const abortedController = new AbortController();
    abortedController.abort();
    await expect(
      fundTestnetAccount(publicKey, 'testnet', { signal: abortedController.signal }),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof StellarKitError && err.code === StellarErrorCode.ABORTED,
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe('createManagedAbortContext', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('rejects invalid timeout values and marks timeoutMs 0 as timed out', async () => {
    expect(() => createManagedAbortContext({ timeoutMs: -1 })).toThrow(StellarKitError);
    expect(() => createManagedAbortContext({ timeoutMs: Number.NaN })).toThrow(StellarKitError);
    expect(() => createManagedAbortContext({ timeoutMs: Number.POSITIVE_INFINITY })).toThrow(
      StellarKitError,
    );

    const external = new AbortController();
    external.abort(new Error('already'));
    const preAborted = createManagedAbortContext({ signal: external.signal, timeoutMs: 60_000 });
    expect(preAborted.signal.aborted).toBe(true);
    preAborted.cleanup();

    const ctx = createManagedAbortContext({ timeoutMs: 0 });
    expect(ctx.signal.aborted).toBe(true);
    try {
      ctx.throwIfAborted();
    } catch (err) {
      expect((err as StellarKitError).code).toBe(StellarErrorCode.NETWORK_TIMEOUT);
    }
    await expect(ctx.race(Promise.reject(new Error('late')))).rejects.toMatchObject({
      code: StellarErrorCode.NETWORK_TIMEOUT,
    });
    await expect(ctx.sleep(5)).rejects.toMatchObject({
      code: StellarErrorCode.NETWORK_TIMEOUT,
    });
    ctx.cleanup();
  });

  it('maps non-Error abort reasons and preserves StellarKitError reasons', () => {
    const controller = new AbortController();
    const ctx = createManagedAbortContext({ signal: controller.signal });
    controller.abort('custom-string-reason');
    try {
      ctx.throwIfAborted();
    } catch (err) {
      expect((err as StellarKitError).code).toBe(StellarErrorCode.ABORTED);
      expect((err as StellarKitError).message).toBe('The operation was aborted.');
    }

    const errorController = new AbortController();
    const errorCtx = createManagedAbortContext({ signal: errorController.signal });
    const customError = new StellarKitError(StellarErrorCode.NOT_AUTHORIZED, 'custom reason');
    errorController.abort(customError);
    try {
      errorCtx.throwIfAborted();
      throw new Error('expected throw');
    } catch (err) {
      expect(err).toBe(customError);
    }

    ctx.cleanup();
    errorCtx.cleanup();
  });

  it('races promises with abort and preserves original rejections when not aborted', async () => {
    const controller = new AbortController();
    const ctx = createManagedAbortContext({ signal: controller.signal });

    await expect(ctx.race(Promise.resolve('ok'))).resolves.toBe('ok');
    await expect(ctx.race(Promise.reject(new Error('original failure')))).rejects.toThrow(
      'original failure',
    );

    let rejectLater!: (reason: unknown) => void;
    const laterPromise = new Promise<string>((_resolve, reject) => {
      rejectLater = reject;
    });
    const racePromise = ctx.race(laterPromise);
    controller.abort(new Error('aborted first'));
    rejectLater(new Error('late original failure'));

    await expect(racePromise).rejects.toMatchObject({
      code: StellarErrorCode.ABORTED,
    });
    ctx.cleanup();
  });

  it('resolves non-positive sleeps and aborts active sleeps', async () => {
    const controller = new AbortController();
    const ctx = createManagedAbortContext({ signal: controller.signal });
    await expect(ctx.sleep(0)).resolves.toBeUndefined();
    await expect(ctx.sleep(-5)).resolves.toBeUndefined();

    const sleeping = ctx.sleep(1000);
    controller.abort(new Error('sleep cancelled'));
    await expect(sleeping).rejects.toMatchObject({
      code: StellarErrorCode.ABORTED,
    });
    await expect(ctx.sleep(10)).rejects.toMatchObject({
      code: StellarErrorCode.ABORTED,
    });
    ctx.cleanup();
  });

  it('ignores timeout firing after an external abort', () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const ctx = createManagedAbortContext({ signal: controller.signal, timeoutMs: 50 });

    controller.abort(new Error('external'));
    try {
      ctx.throwIfAborted();
    } catch (err) {
      expect((err as StellarKitError).code).toBe(StellarErrorCode.ABORTED);
    }

    vi.advanceTimersByTime(100);
    try {
      ctx.throwIfAborted();
      throw new Error('expected throw');
    } catch (err) {
      expect((err as StellarKitError).code).toBe(StellarErrorCode.NETWORK_TIMEOUT);
    }
    ctx.cleanup();
    ctx.cleanup();
  });

  it('skips re-aborting when the timeout already aborted the controller', () => {
    vi.useFakeTimers();
    const external = new AbortController();
    const ctx = createManagedAbortContext({ signal: external.signal, timeoutMs: 10 });

    vi.advanceTimersByTime(10);
    expect(ctx.signal.aborted).toBe(true);
    external.abort(new Error('late external'));
    expect(ctx.signal.reason).toBeInstanceOf(StellarKitError);
    ctx.cleanup();
  });
});
