import { describe, it, expect, vi, afterEach } from 'vitest';
import { DEFAULT_SIGNING_TIMEOUT_MS, SigningGuard, WalletAdapterOptions } from './signing-guard';
import { StellarErrorCode, StellarKitError } from '../errors';

describe('SigningGuard', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses a 60s default timeout and validates custom timeout options', () => {
    expect(DEFAULT_SIGNING_TIMEOUT_MS).toBe(60_000);
    expect(() => new SigningGuard({ signingTimeoutMs: 0 })).toThrow('positive number');
    expect(() => new SigningGuard({ signingTimeoutMs: -1 })).toThrow('positive number');
    expect(() => new SigningGuard({ signingTimeoutMs: Number.NaN })).toThrow('positive number');
    const options: WalletAdapterOptions = { signingTimeoutMs: 250 };
    expect(new SigningGuard(options).isSigning).toBe(false);
  });

  it('runs an operation and resets state when it succeeds or fails', async () => {
    const guard = new SigningGuard({ signingTimeoutMs: 100 });
    await expect(guard.run(async () => 'ok')).resolves.toBe('ok');
    expect(guard.isSigning).toBe(false);

    await expect(
      guard.run(async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(guard.isSigning).toBe(false);
  });

  it('rejects overlapping calls with SIGNING_IN_PROGRESS', async () => {
    const guard = new SigningGuard({ signingTimeoutMs: 1000 });
    let release: (value: string) => void = () => undefined;
    const first = guard.run(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
        }),
    );
    expect(guard.isSigning).toBe(true);

    await expect(guard.run(async () => 'second')).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof StellarKitError && error.code === StellarErrorCode.SIGNING_IN_PROGRESS,
    );

    release('first');
    await expect(first).resolves.toBe('first');
    expect(guard.isSigning).toBe(false);
  });

  it('rejects with SIGNING_TIMEOUT after the configured time and clears the timer on success', async () => {
    vi.useFakeTimers();
    const guard = new SigningGuard({ signingTimeoutMs: 25 });
    const assertion = expect(
      guard.run(() => new Promise<string>(() => undefined)),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof StellarKitError && error.code === StellarErrorCode.SIGNING_TIMEOUT,
    );
    await vi.advanceTimersByTimeAsync(25);
    await assertion;
    expect(guard.isSigning).toBe(false);

    const pending = guard.run(async () => 'fast');
    await expect(pending).resolves.toBe('fast');
    expect(vi.getTimerCount()).toBe(0);
  });
});
