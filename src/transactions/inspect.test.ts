import { describe, it, expect } from 'vitest';
import {
  Account,
  Contract,
  Keypair,
  Memo,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk';
import { inspectTransactionXdr } from './inspect';
import { buildBatchPayment, buildPayment } from './helpers';
import { StellarErrorCode, StellarKitError } from '../errors';


function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const sourceKeypair = Keypair.random();
const feePayerKeypair = Keypair.random();
const destAccount = Keypair.random().publicKey();
const validContractId = StrKey.encodeContract(Buffer.alloc(32, 9));

function attachSorobanData(txXdr: string): string {
  const envelope = xdr.TransactionEnvelope.fromXDR(txXdr, 'base64');
  if (envelope.type !== 'envelopeTypeTx') {
    throw new Error('Expected v1 TransactionEnvelope');
  }
  const makeKey = () => xdr.LedgerKey.ttl(new xdr.LedgerKeyTtl({ keyHash: Buffer.alloc(32, 1) }));

  const sorobanData = new xdr.SorobanTransactionData({
    ext: xdr.SorobanTransactionDataExt.v0(),
    resources: new xdr.SorobanResources({
      footprint: new xdr.LedgerFootprint({
        readOnly: [makeKey()],
        readWrite: [makeKey()],
      }),
      instructions: 250000,
      diskReadBytes: 1024,
      writeBytes: 512,
    }),
    resourceFee: xdr.Int64.fromString('45000'),
  });

  const updatedTx = new xdr.Transaction({
    sourceAccount: envelope.v1.tx.sourceAccount,
    fee: envelope.v1.tx.fee,
    seqNum: envelope.v1.tx.seqNum,
    cond: envelope.v1.tx.cond,
    memo: envelope.v1.tx.memo,
    operations: envelope.v1.tx.operations,
    ext: xdr.TransactionExt.sorobanData(sorobanData),
  });
  const updatedEnvelope = xdr.TransactionEnvelope.envelopeTypeTx(
    new xdr.TransactionV1Envelope({
      tx: updatedTx,
      signatures: envelope.v1.signatures,
    }),
  );
  return updatedEnvelope.toXDR('base64');
}

describe('inspectTransactionXdr', () => {
  it('decodes a signed v1 classic payment with memo, timeBounds, and hash when network is provided', () => {
    const tx = buildPayment({
      source: sourceKeypair.publicKey(),
      sourceSequence: '100',
      destination: destAccount,
      assetCode: 'XLM',
      amount: '25.5000000',
      network: 'testnet',
      memo: Memo.text('invoice-42'),
      timeout: 120,
    });
    tx.sign(sourceKeypair);

    const withoutNet = inspectTransactionXdr(tx.toXDR());
    expect(withoutNet.envelopeType).toBe('v1');
    expect(withoutNet.hash).toBeUndefined();
    expect(withoutNet.source).toBe(sourceKeypair.publicKey());
    expect(withoutNet.sequence).toBe('101');
    expect(withoutNet.fee).toBe('100');
    expect(withoutNet.memo).toEqual({ type: 'text', value: 'invoice-42' });
    expect(withoutNet.preconditions.timeBounds).not.toBeNull();
    expect(withoutNet.signatures).toHaveLength(1);
    expect(getTestItem(withoutNet.signatures, 0).hint).toHaveLength(8);
    expect(getTestItem(withoutNet.signatures, 0).signatureBase64.length).toBeGreaterThan(0);
    expect(withoutNet.operations).toHaveLength(1);
    expect(getTestItem(withoutNet.operations, 0).type).toBe('payment');
    expect(withoutNet.soroban).toBeNull();

    const withNet = inspectTransactionXdr(tx.toXDR(), 'testnet');
    expect(withNet.hash).toBe(Buffer.from(tx.hash()).toString('hex'));
    expect(() => JSON.stringify(withNet)).not.toThrow();
  });

  it('decodes multi-operation batch transactions and different memo types', () => {
    const tx = buildBatchPayment({
      source: sourceKeypair.publicKey(),
      sourceSequence: '50',
      assetCode: 'XLM',
      destinations: [
        { destination: destAccount, amount: '1' },
        { destination: feePayerKeypair.publicKey(), amount: '2' },
        { destination: destAccount, amount: '3' },
      ],
      network: 'testnet',
      memo: Memo.id('9876543210'),
    });

    const inspected = inspectTransactionXdr(tx.toXDR(), 'testnet');
    expect(inspected.operations).toHaveLength(3);
    expect(inspected.operations.every((op) => op.type === 'payment')).toBe(true);
    expect(inspected.memo).toEqual({ type: 'id', value: '9876543210' });
    expect(inspected.signatures).toHaveLength(0);
  });

  it('decodes FeeBumpTransaction envelopes and recursively inspects the inner transaction', () => {
    const innerTx = buildPayment({
      source: sourceKeypair.publicKey(),
      sourceSequence: '10',
      destination: destAccount,
      assetCode: 'XLM',
      amount: '5',
      network: 'testnet',
      memo: Memo.text('inner'),
    });
    innerTx.sign(sourceKeypair);

    const feeBump = TransactionBuilder.buildFeeBumpTransaction(
      feePayerKeypair.publicKey(),
      '200',
      innerTx,
      Networks.TESTNET,
    );
    feeBump.sign(feePayerKeypair);

    const inspected = inspectTransactionXdr(feeBump.toXDR(), 'testnet');
    expect(inspected.envelopeType).toBe('fee_bump');
    expect(inspected.hash).toBe(Buffer.from(feeBump.hash()).toString('hex'));
    expect(inspected.fee).toBe('400');
    expect(inspected.signatures).toHaveLength(1);
    expect(inspected.feeBump).toBeDefined();
    expect(inspected.feeBump?.feeSource).toBe(feePayerKeypair.publicKey());
    expect(inspected.feeBump?.innerTransaction.envelopeType).toBe('v1');
    expect(inspected.feeBump?.innerTransaction.source).toBe(sourceKeypair.publicKey());
    expect(inspected.feeBump?.innerTransaction.hash).toBe(
      Buffer.from(innerTx.hash()).toString('hex'),
    );
    expect(inspected.feeBump?.innerTransaction.memo).toEqual({ type: 'text', value: 'inner' });
    expect(() => JSON.stringify(inspected)).not.toThrow();
  });

  it('decodes v0 TransactionEnvelope XDR', () => {
    const sampleTx = new TransactionBuilder(new Account(sourceKeypair.publicKey(), '7'), {
      fee: '100',
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.createAccount({ destination: destAccount, startingBalance: '10' }))
      .setTimeout(0)
      .build();
    const sampleEnv = xdr.TransactionEnvelope.fromXDR(sampleTx.toXDR(), 'base64');
    if (sampleEnv.type !== 'envelopeTypeTx') {
      throw new Error('Expected v1 TransactionEnvelope');
    }

    const v0Tx = new xdr.TransactionV0({
      sourceAccountEd25519: sourceKeypair.rawPublicKey(),
      fee: 100,
      seqNum: xdr.Int64.fromString('7'),
      timeBounds: null,
      memo: xdr.Memo.memoNone(),
      operations: sampleEnv.v1.tx.operations,
      ext: xdr.TransactionV0Ext.v0(),
    });

    const v0Envelope = xdr.TransactionEnvelope.envelopeTypeTxV0(
      new xdr.TransactionV0Envelope({ tx: v0Tx, signatures: [] }),
    );

    const inspected = inspectTransactionXdr(v0Envelope.toXDR('base64'), 'testnet');
    expect(inspected.envelopeType).toBe('v0');
    expect(inspected.source).toBe(sourceKeypair.publicKey());
    expect(inspected.sequence).toBe('7');
    expect(inspected.operations).toHaveLength(1);
    expect(getTestItem(inspected.operations, 0).type).toBe('createAccount');
  });

  it('decodes Soroban contract invocations with BigInt args and footprint resources', () => {
    const contract = new Contract(validContractId);
    const tx = new TransactionBuilder(new Account(sourceKeypair.publicKey(), '1'), {
      fee: '100',
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(
        contract.call(
          'transfer',
          nativeToScVal(sourceKeypair.publicKey(), { type: 'address' }),
          nativeToScVal(1_000_000_000_000n, { type: 'i128' }),
        ),
      )
      .setTimeout(60)
      .build();

    const sorobanXdr = attachSorobanData(tx.toXDR());
    const inspected = inspectTransactionXdr(sorobanXdr, 'testnet');

    expect(inspected.envelopeType).toBe('v1');
    expect(inspected.operations).toHaveLength(1);
    expect(getTestItem(inspected.operations, 0).type).toBe('invokeHostFunction');
    expect(inspected.soroban).toEqual({
      footprint: { readOnly: 1, readWrite: 1, total: 2 },
      instructions: 250000,
      diskReadBytes: 1024,
      writeBytes: 512,
      resourceFee: '45000',
    });
    expect(() => JSON.stringify(inspected)).not.toThrow();
  });

  it('maps empty or malformed base64 XDR to StellarKitError(TRANSACTION_MALFORMED)', () => {
    for (const bad of ['', '   ', 'not-valid-base64-xdr', 'AAAA']) {
      let caught: unknown;
      try {
        inspectTransactionXdr(bad);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(StellarKitError);
      expect((caught as StellarKitError).code).toBe(StellarErrorCode.TRANSACTION_MALFORMED);
    }
  });
});
