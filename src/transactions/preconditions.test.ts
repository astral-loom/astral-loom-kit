import { describe, expect, it, vi } from 'vitest';
import {
  Account,
  Asset,
  Keypair,
  Operation,
  Transaction,
  TransactionBuilder,
  StrKey,
  Networks,
} from '@stellar/stellar-sdk';
import {
  applyPreconditions,
  buildBatchPayment,
  buildCreateAccount,
  buildPathPayment,
  buildPayment,
  buildTrustline,
  type TransactionPreconditionsInput,
} from './helpers';
import { buildInvokeContractTx } from '../soroban/helpers';
import { StellarKitError } from '../errors';

function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const source = Keypair.random().publicKey(),
  destination = Keypair.random().publicKey(),
  issuer = Keypair.random().publicKey();
const common = { source, sourceSequence: '100', network: 'testnet' as const };
const conditions: TransactionPreconditionsInput = {
  ledgerBounds: { minLedger: 10, maxLedger: 1000 },
  minAccountSequence: '90',
  minAccountSequenceAge: 30,
  minAccountSequenceLedgerGap: 2,
  extraSigners: [issuer, destination],
};
const factories = [
  (preconditions?: TransactionPreconditionsInput) =>
    buildPayment({
      ...common,
      destination,
      amount: '1',
      assetCode: 'XLM',
      ...(preconditions === undefined ? {} : { preconditions }),
    }),
  (preconditions?: TransactionPreconditionsInput) =>
    buildCreateAccount({
      ...common,
      destination,
      startingBalance: '2',
      ...(preconditions === undefined ? {} : { preconditions }),
    }),
  (preconditions?: TransactionPreconditionsInput) =>
    buildTrustline({
      ...common,
      assetCode: 'USD',
      assetIssuer: issuer,
      ...(preconditions === undefined ? {} : { preconditions }),
    }),
  (preconditions?: TransactionPreconditionsInput) =>
    buildBatchPayment({
      ...common,
      destinations: [{ destination, amount: '1' }],
      assetCode: 'XLM',
      ...(preconditions === undefined ? {} : { preconditions }),
    }),
  (preconditions?: TransactionPreconditionsInput) =>
    buildPathPayment({
      ...common,
      sendAssetCode: 'XLM',
      sendMax: '2',
      destination,
      destAssetCode: 'XLM',
      destAmount: '1',
      ...(preconditions === undefined ? {} : { preconditions }),
    }),
  (preconditions?: TransactionPreconditionsInput) =>
    buildInvokeContractTx({
      ...common,
      contractId: StrKey.encodeContract(new Uint8Array(32)),
      method: 'hello',
      ...(preconditions === undefined ? {} : { preconditions }),
    }),
];

describe('CAP-21 preconditions', () => {
  it.each(factories)('preserves every precondition through transaction XDR', (build) => {
    const tx = new Transaction(build(conditions).toXDR(), Networks.TESTNET);
    expect(tx.ledgerBounds).toEqual({ minLedger: 10, maxLedger: 1000 });
    expect(tx.minAccountSequence).toBe('90');
    expect(tx.minAccountSequenceAge).toBe(30n);
    expect(tx.minAccountSequenceLedgerGap).toBe(2);
    expect(tx.extraSigners).toHaveLength(2);
  });
  it('keeps the default timeout when preconditions are omitted', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    try {
      for (const build of factories)
        expect(build().timeBounds).toEqual({ minTime: '0', maxTime: '1800000180' });
    } finally {
      vi.restoreAllMocks();
    }
  });
  it('preserves the full uint64 sequence-age range without numeric truncation', () => {
    const max = (1n << 64n) - 1n;
    expect(getTestItem(factories, 0)({ minAccountSequenceAge: max }).minAccountSequenceAge).toBe(
      max,
    );
    expect(() => getTestItem(factories, 0)({ minAccountSequenceAge: max + 1n })).toThrow(
      StellarKitError,
    );
    expect(() => getTestItem(factories, 0)({ minAccountSequenceAge: -1n })).toThrow(
      StellarKitError,
    );
  });
  it('allows zero-valued constraints, unbounded ledgers, and explicit infinite timeout', () => {
    const builder = new TransactionBuilder(new Account(source, '1'), {
      fee: '100',
      networkPassphrase: Networks.TESTNET,
    });
    const tx = applyPreconditions(
      builder,
      {
        ledgerBounds: { minLedger: 10, maxLedger: 0 },
        minAccountSequence: '0',
        minAccountSequenceAge: 0,
        minAccountSequenceLedgerGap: 0,
        extraSigners: [],
      },
      0,
    )
      .addOperation(Operation.payment({ destination, asset: Asset.native(), amount: '1' }))
      .build();
    expect(tx.timeBounds?.maxTime).toBe('0');
    expect(tx.minAccountSequenceAge).toBe(0n);
  });
  it.each([
    { ledgerBounds: { minLedger: 3, maxLedger: 2 } },
    { ledgerBounds: { minLedger: -1, maxLedger: 3 } },
    { ledgerBounds: { minLedger: 0, maxLedger: 2 ** 32 } },
    { ledgerBounds: { minLedger: 1.5, maxLedger: 3 } },
    { minAccountSequence: '-1' },
    { minAccountSequence: '1e2' },
    { minAccountSequence: (1n << 63n).toString() },
    { minAccountSequenceAge: -1 },
    { minAccountSequenceAge: NaN },
    { minAccountSequenceAge: 1.5 },
    { minAccountSequenceLedgerGap: -1 },
    { minAccountSequenceLedgerGap: 2 ** 32 },
    { extraSigners: [source, issuer, destination] },
    { extraSigners: [source, source] },
    { extraSigners: ['bad'] },
  ])('rejects invalid preconditions %j', (preconditions) => {
    for (const build of factories) expect(() => build(preconditions)).toThrow(StellarKitError);
  });
});
