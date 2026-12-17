import { describe, expect, it } from 'vitest';
import {
  SigningGuard,
  StellarErrorCode,
  StellarKitError,
  mapStellarError,
  jsToScVal,
  scValToJs,
} from './index';

describe('integration guide examples', () => {
  it('round trips a SAC amount above Number precision', () => {
    const amount = 9007199254740993n;
    expect(scValToJs(jsToScVal(amount, 'i128'))).toBe(amount);
  });
  it('preserves cancellation when mapped across adapter boundaries', () => {
    const error = mapStellarError(new Error('User rejected request'));
    expect(error).toBeInstanceOf(StellarKitError);
    expect(error.code).toBe(StellarErrorCode.USER_REJECTED);
    expect(mapStellarError(error)).toBe(error);
  });
  it('blocks overlap and permits the next prompt after completion', async () => {
    const guard = new SigningGuard();
    const first = guard.run(async () => 'signed');
    await expect(guard.run(async () => 'duplicate')).rejects.toMatchObject({
      code: StellarErrorCode.SIGNING_IN_PROGRESS,
    });
    await expect(first).resolves.toBe('signed');
    await expect(guard.run(async () => 'next')).resolves.toBe('next');
  });
});
