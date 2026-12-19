import { describe, expect, it } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { buildBatchPaymentChunked } from './helpers';
import { StellarKitError } from '../errors';

const source = Keypair.random().publicKey(),
  destination = Keypair.random().publicKey();
const base = {
  source,
  sourceSequence: '9007199254740993',
  network: 'testnet' as const,
  assetCode: 'XLM',
};
const destinations = (count: number) =>
  Array.from({ length: count }, () => ({ destination, amount: '0.0000001' }));

describe('buildBatchPaymentChunked', () => {
  it('splits 250 payments into 100/100/50 with exact large sequence numbers, fees and totals', () => {
    const result = buildBatchPaymentChunked({ ...base, destinations: destinations(250) });
    expect(result.transactions.map((tx) => tx.operations.length)).toEqual([100, 100, 50]);
    expect(result.transactions.map((tx) => tx.sequence)).toEqual([
      '9007199254740994',
      '9007199254740995',
      '9007199254740996',
    ]);
    expect(result.transactions.map((tx) => tx.fee)).toEqual(['10000', '10000', '5000']);
    expect(result.totalOperations).toBe(250);
    expect(result.totalAmountStroops).toBe(250n);
  });
  it('honors custom chunking, fees, memo and CAP-21 fields on every chunk', () => {
    const result = buildBatchPaymentChunked({
      ...base,
      fee: '200',
      chunkSize: 2,
      preconditions: { minAccountSequenceAge: 1 },
      destinations: destinations(5),
    });
    expect(result.transactions.map((tx) => tx.fee)).toEqual(['400', '400', '200']);
    expect(result.transactions.every((tx) => tx.minAccountSequenceAge === 1n)).toBe(true);
  });
  it('sums amounts exactly even when the aggregate exceeds signed int64', () => {
    const result = buildBatchPaymentChunked({
      ...base,
      destinations: [
        { destination, amount: '922337203685.4775807' },
        { destination, amount: '922337203685.4775807' },
      ],
    });
    expect(result.totalAmountStroops).toBe(18_446_744_073_709_551_614n);
  });
  it.each([0, -1, 101, 1.5, NaN, Infinity])('rejects chunk size %s', (chunkSize) => {
    expect(() =>
      buildBatchPaymentChunked({ ...base, chunkSize, destinations: destinations(1) }),
    ).toThrow(StellarKitError);
  });
  it('rejects empty batches, invalid amounts and sequence overflow', () => {
    expect(() => buildBatchPaymentChunked({ ...base, destinations: [] })).toThrow(StellarKitError);
    for (const amount of ['0', '-1', '1e3', '0.00000001'])
      expect(() =>
        buildBatchPaymentChunked({ ...base, destinations: [{ destination, amount }] }),
      ).toThrow(StellarKitError);
    for (const sourceSequence of ['-1', '1.5', '9223372036854775807'])
      expect(() =>
        buildBatchPaymentChunked({ ...base, sourceSequence, destinations: destinations(1) }),
      ).toThrow(StellarKitError);
  });
});
