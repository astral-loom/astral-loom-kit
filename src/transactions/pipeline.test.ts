import { describe, expect, it } from 'vitest';
import { Keypair, Operation, StrKey, Transaction, Networks } from '@stellar/stellar-sdk';
import { createTransactionPipeline } from './pipeline';
import { buildMemo } from './memo';
import { StellarErrorCode, StellarKitError } from '../errors';


function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const source = Keypair.random().publicKey(),
  destination = Keypair.random().publicKey(),
  issuer = Keypair.random().publicKey();
const base = { source, sourceSequence: '100', network: 'testnet' as const };
describe('TransactionPipeline', () => {
  it('composes classic operations atomically and scales per-operation fees', () => {
    const pipeline = createTransactionPipeline({
      ...base,
      fee: '200',
      memo: buildMemo({ type: 'text', value: 'payroll' }),
      preconditions: { minAccountSequenceAge: 1 },
    })
      .createAccount({ destination, startingBalance: '2' })
      .trustline({ assetCode: 'USD', assetIssuer: issuer, limit: '100' })
      .payment({ destination, assetCode: 'XLM', amount: '1' })
      .manageData({ name: 'batch', value: 'one' })
      .setOptions({ masterWeight: 2, signer: { ed25519PublicKey: issuer, weight: 1 } });
    const tx = new Transaction(pipeline.build().toXDR(), Networks.TESTNET);
    expect(tx.operations.map((op) => op.type)).toEqual([
      'createAccount',
      'changeTrust',
      'payment',
      'manageData',
      'setOptions',
    ]);
    expect(tx.fee).toBe('1000');
    expect(tx.sequence).toBe('101');
    expect(tx.minAccountSequenceAge).toBe(1n);
    expect(tx.memo.type).toBe('text');
    expect(pipeline.build().sequence).toBe('101');
  });
  it('supports raw operations and native/issued payment assets', () => {
    const tx = createTransactionPipeline(base)
      .payment({ destination, assetCode: 'USD', assetIssuer: issuer, amount: '1' })
      .payment({ destination, assetCode: 'native', amount: '1' })
      .addOperation(Operation.manageData({ name: 'a', value: null }))
      .build();
    expect(tx.operations).toHaveLength(3);
    expect(tx.fee).toBe('300');
  });
  it('enforces the ceiling during mutation and leaves a full pipeline buildable', () => {
    const pipeline = createTransactionPipeline(base);
    for (let i = 0; i < 100; i++) pipeline.manageData({ name: 'batch', value: String(i) });
    expect(() => pipeline.manageData({ name: 'extra', value: null })).toThrow(StellarKitError);
    expect(pipeline.build().operations).toHaveLength(100);
  });
  it('builds a standalone contract call and rejects invalid mixed Soroban envelopes', () => {
    const contractId = StrKey.encodeContract(new Uint8Array(32));
    const pipeline = createTransactionPipeline(base).invokeContract({
      contractId,
      method: 'hello',
    });
    expect(getTestItem(pipeline.build().operations, 0).type).toBe('invokeHostFunction');
    pipeline.manageData({ name: 'x', value: null });
    expect(() => pipeline.build()).toThrow(StellarKitError);
  });
  it('rejects empty pipelines, invalid operation parameters and excessive total fees', () => {
    expect(() => createTransactionPipeline(base).build()).toThrow(StellarKitError);
    expect(() =>
      createTransactionPipeline(base).payment({ destination, assetCode: 'USD', amount: '1' }),
    ).toThrow(StellarKitError);
    expect(() =>
      createTransactionPipeline(base).createAccount({ destination: 'bad', startingBalance: '2' }),
    ).toThrow(StellarKitError);
    expect(() =>
      createTransactionPipeline(base).invokeContract({ contractId: 'bad', method: '' }),
    ).toThrow(StellarKitError);
    for (const fee of ['0', '-1', '1.5', '4294967296'])
      expect(() =>
        createTransactionPipeline({ ...base, fee })
          .manageData({ name: 'a', value: null })
          .build(),
      ).toThrow(StellarKitError);
    try {
      createTransactionPipeline(base).build();
    } catch (error) {
      expect((error as StellarKitError).code).toBe(StellarErrorCode.INVALID_INPUT);
    }
  });
});
