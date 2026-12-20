import { describe, it, expect } from 'vitest';
import { mapStellarError, StellarErrorCode, StellarKitError } from './mapper';

describe('StellarKitError', () => {
  it('is an Error with a stable code and original error', () => {
    const original = new Error('boom');
    const error = new StellarKitError(StellarErrorCode.VALIDATION_ERROR, 'Invalid input', original);
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(StellarKitError);
    expect(error.name).toBe('StellarKitError');
    expect(error.code).toBe(StellarErrorCode.VALIDATION_ERROR);
    expect(error.message).toBe('Invalid input');
    expect(error.originalError).toBe(original);
  });

  it('leaves originalError undefined when none is provided', () => {
    const error = new StellarKitError(StellarErrorCode.HTTP_ERROR, 'Request failed');
    expect(error.originalError).toBeUndefined();
  });

  it('builds from a mapped error', () => {
    const mapped = mapStellarError(new Error('Bad sequence number'));
    const error = StellarKitError.fromMapped(mapped);
    expect(error.code).toBe(StellarErrorCode.BAD_SEQUENCE);
    expect(error.message).toBe(mapped.message);
    expect(error.originalError).toBe(mapped.originalError);
  });

  it('returns existing StellarKitError instances unchanged', () => {
    const error = new StellarKitError(StellarErrorCode.VALIDATION_ERROR, 'Invalid input');
    expect(StellarKitError.from(error)).toBe(error);
  });

  it('maps arbitrary thrown values to StellarKitError', () => {
    const mapped = StellarKitError.from(new Error('Insufficient balance'));
    expect(mapped).toBeInstanceOf(StellarKitError);
    expect(mapped.code).toBe(StellarErrorCode.INSUFFICIENT_BALANCE);
  });
});
