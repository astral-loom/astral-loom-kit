import { describe, it, expect } from 'vitest';
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import {
  MAX_SOROBAN_FOOTPRINT_ENTRIES,
  MAX_SOROBAN_READ_ONLY_ENTRIES,
  MAX_SOROBAN_READ_WRITE_ENTRIES,
  MAX_TX_XDR_BYTES,
  assertPreSubmissionTxValid,
  validatePreSubmissionTx,
} from './validation';
import { StellarErrorCode, StellarKitError } from '../errors';

function buildTransaction(): Transaction {
  const source = Keypair.random();
  return new TransactionBuilder(new Account(source.publicKey(), '100'), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.payment({
        destination: Keypair.random().publicKey(),
        asset: Asset.native(),
        amount: '1',
      }),
    )
    .setTimeout(30)
    .build();
}

function buildSorobanXdr(readOnlyCount: number, readWriteCount: number): string {
  const source = Keypair.random();
  const tx = new TransactionBuilder(new Account(source.publicKey(), '100'), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.bumpSequence({ bumpTo: '2' }))
    .setTimeout(30)
    .build();

  const envelope = xdr.TransactionEnvelope.fromXDR(tx.toXDR(), 'base64');
  if (envelope.type !== 'envelopeTypeTx') {
    throw new Error('Expected a v1 transaction envelope');
  }
  const makeKey = () => xdr.LedgerKey.ttl(new xdr.LedgerKeyTtl({ keyHash: Buffer.alloc(32, 1) }));
  const readOnly = Array.from({ length: readOnlyCount }, makeKey);
  const readWrite = Array.from({ length: readWriteCount }, makeKey);
  const footprint = new xdr.LedgerFootprint({ readOnly, readWrite });
  const sorobanData = new xdr.SorobanTransactionData({
    ext: xdr.SorobanTransactionDataExt.v0(),
    resources: new xdr.SorobanResources({
      footprint,
      instructions: 0,
      diskReadBytes: 0,
      writeBytes: 0,
    }),
    resourceFee: 100n,
  });
  (envelope.v1.tx as unknown as { ext: xdr.TransactionExt }).ext =
    xdr.TransactionExt.sorobanData(sorobanData);
  return envelope.toXdr('base64');
}

describe('Pre-submission transaction validation', () => {
  it('exports the expected default ceilings', () => {
    expect(MAX_TX_XDR_BYTES).toBe(65_536);
    expect(MAX_SOROBAN_FOOTPRINT_ENTRIES).toBe(100);
    expect(MAX_SOROBAN_READ_ONLY_ENTRIES).toBe(100);
    expect(MAX_SOROBAN_READ_WRITE_ENTRIES).toBe(100);
  });

  it('accepts a normal transaction and reports its XDR byte size without a footprint', () => {
    const tx = buildTransaction();
    const result = validatePreSubmissionTx(tx);

    expect(result.valid).toBe(true);
    expect(result.violations).toEqual([]);
    expect(result.footprint).toBeNull();
    expect(result.xdrBytes).toBe(Buffer.from(tx.toXDR(), 'base64').length);
    expect(result.xdrBase64Length).toBe(tx.toXDR().length);
  });

  it('accepts a base64 XDR string input', () => {
    const xdrString = buildTransaction().toXDR();
    const result = validatePreSubmissionTx(`  ${xdrString}  `);

    expect(result.valid).toBe(true);
    expect(result.xdrBytes).toBe(Buffer.from(xdrString, 'base64').length);
    expect(result.xdrBase64Length).toBe(xdrString.length);
  });

  it('enforces the XDR byte-size ceiling and reports the exact bytes', () => {
    const tx = buildTransaction();
    const xdrBytes = Buffer.from(tx.toXDR(), 'base64').length;

    expect(validatePreSubmissionTx(tx, { maxXdrBytes: xdrBytes }).valid).toBe(true);

    const rejected = validatePreSubmissionTx(tx, { maxXdrBytes: xdrBytes - 1 });
    expect(rejected.valid).toBe(false);
    expect(rejected.violations).toHaveLength(1);
    expect(rejected.violations[0]).toContain(`${xdrBytes} bytes`);
    expect(rejected.violations[0]).toContain(`${xdrBytes - 1}-byte ceiling`);
  });

  it('extracts Soroban footprint counts from a transaction envelope', () => {
    const signedXdr = buildSorobanXdr(3, 2);
    const result = validatePreSubmissionTx(signedXdr);

    expect(result.valid).toBe(true);
    expect(result.footprint).toEqual({ readOnly: 3, readWrite: 2, total: 5 });
  });

  it('extracts Soroban footprint counts from a parsed Transaction object', () => {
    const tx = TransactionBuilder.fromXDR(buildSorobanXdr(1, 4), Networks.TESTNET) as Transaction;
    const result = validatePreSubmissionTx(tx);

    expect(result.valid).toBe(true);
    expect(result.footprint).toEqual({ readOnly: 1, readWrite: 4, total: 5 });
  });

  it('enforces total, read-only, and read-write footprint ceilings', () => {
    const signedXdr = buildSorobanXdr(3, 2);

    expect(validatePreSubmissionTx(signedXdr, { maxFootprintEntries: 5 }).valid).toBe(true);
    const totalRejected = validatePreSubmissionTx(signedXdr, { maxFootprintEntries: 4 });
    expect(totalRejected.valid).toBe(false);
    expect(totalRejected.violations[0]).toContain('5 entries');
    expect(totalRejected.violations[0]).toContain('4-entry ceiling');

    expect(validatePreSubmissionTx(signedXdr, { maxReadOnlyEntries: 3 }).valid).toBe(true);
    expect(validatePreSubmissionTx(signedXdr, { maxReadOnlyEntries: 2 }).valid).toBe(false);

    expect(validatePreSubmissionTx(signedXdr, { maxReadWriteEntries: 2 }).valid).toBe(true);
    expect(validatePreSubmissionTx(signedXdr, { maxReadWriteEntries: 1 }).valid).toBe(false);
  });

  it('reports both size and footprint violations together', () => {
    const signedXdr = buildSorobanXdr(3, 2);
    const xdrBytes = Buffer.from(signedXdr, 'base64').length;
    const result = validatePreSubmissionTx(signedXdr, {
      maxXdrBytes: xdrBytes - 1,
      maxReadOnlyEntries: 1,
    });

    expect(result.valid).toBe(false);
    expect(result.violations).toHaveLength(2);
  });

  it('assertPreSubmissionTxValid returns the result when valid and throws typed errors when invalid', () => {
    const tx = buildTransaction();
    const xdrBytes = Buffer.from(tx.toXDR(), 'base64').length;

    expect(assertPreSubmissionTxValid(tx)).toEqual(validatePreSubmissionTx(tx));

    expect(() => assertPreSubmissionTxValid(tx, { maxXdrBytes: xdrBytes - 1 })).toThrow(
      StellarKitError,
    );
    try {
      assertPreSubmissionTxValid(tx, { maxXdrBytes: xdrBytes - 1 });
    } catch (error) {
      expect(error).toBeInstanceOf(StellarKitError);
      expect((error as StellarKitError).code).toBe(StellarErrorCode.TRANSACTION_TOO_LARGE);
    }

    const signedXdr = buildSorobanXdr(3, 2);
    try {
      assertPreSubmissionTxValid(signedXdr, { maxFootprintEntries: 1 });
    } catch (error) {
      expect(error).toBeInstanceOf(StellarKitError);
      expect((error as StellarKitError).code).toBe(StellarErrorCode.FOOTPRINT_LIMIT_EXCEEDED);
    }
  });

  it('throws TRANSACTION_MALFORMED for invalid base64 XDR', () => {
    try {
      validatePreSubmissionTx('not-valid-xdr');
      expect.unreachable('Expected validation to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(StellarKitError);
      expect((error as StellarKitError).code).toBe(StellarErrorCode.TRANSACTION_MALFORMED);
    }
  });

  it('extracts footprint from fee-bump envelopes and ignores legacy V0 envelopes', () => {
    const feeSource = Keypair.random().publicKey();
    const feeBump = TransactionBuilder.buildFeeBumpTransaction(
      feeSource,
      '200',
      buildTransaction(),
      Networks.TESTNET,
    );
    const feeBumpResult = validatePreSubmissionTx(feeBump.toXDR());
    expect(feeBumpResult.valid).toBe(true);
    expect(feeBumpResult.footprint).toBeNull();

    const sorobanInner = TransactionBuilder.fromXDR(
      buildSorobanXdr(2, 1),
      Networks.TESTNET,
    ) as Transaction;
    const sorobanFeeBump = TransactionBuilder.buildFeeBumpTransaction(
      feeSource,
      '200',
      sorobanInner,
      Networks.TESTNET,
    );
    expect(validatePreSubmissionTx(sorobanFeeBump.toXDR()).footprint).toEqual({
      readOnly: 2,
      readWrite: 1,
      total: 3,
    });

    const sourceKey = Keypair.random().publicKey();
    const v0Tx = new xdr.TransactionV0({
      sourceAccountEd25519: StrKey.decodeEd25519PublicKey(sourceKey),
      fee: 100,
      seqNum: 1n,
      timeBounds: null,
      memo: xdr.Memo.memoNone(),
      operations: [],
      ext: xdr.TransactionV0Ext.v0(),
    });
    const v0Envelope = xdr.TransactionEnvelope.envelopeTypeTxV0(
      new xdr.TransactionV0Envelope({ tx: v0Tx, signatures: [] }),
    );
    const v0Result = validatePreSubmissionTx(v0Envelope.toXDR('base64'));
    expect(v0Result.valid).toBe(true);
    expect(v0Result.footprint).toBeNull();
  });
});
