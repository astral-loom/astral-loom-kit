import { describe, it, expect } from 'vitest';
import {
  Account,
  Address,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  StrKey,
} from '@stellar/stellar-sdk';
import { summarizeTransactionForSigning } from './summary';
import { StellarKitError } from '../errors';

const source = Keypair.random().publicKey();
const destination = Keypair.random().publicKey();

function buildTx(configure: (builder: TransactionBuilder) => TransactionBuilder) {
  const base = new TransactionBuilder(new Account(source, '1'), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  });
  return configure(base).setTimeout(60).build();
}

describe('summarizeTransactionForSigning', () => {
  it('summarizes classic payment transactions', () => {
    const tx = buildTx((builder) =>
      builder.addOperation(Operation.payment({ destination, asset: Asset.native(), amount: '5' })),
    );
    const summary = summarizeTransactionForSigning(tx, 'testnet');
    expect(summary.isFeeBump).toBe(false);
    expect(summary.sourceAccount).toBe(source);
    expect(summary.operations).toHaveLength(1);
    expect(summary.operations[0]?.type).toBe('payment');
    expect(summary.operations[0]?.destination).toBe(destination);
    expect(summary.operations[0]?.amount).toBe('5.0000000');
    expect(summary.fee).toBe('0.00001');
    expect(summary.risks.some((risk) => risk.code === 'INFINITE_TIMEOUT')).toBe(false);
  });

  it('accepts base64 XDR strings and summarizes multi-op transactions', () => {
    const tx = buildTx((builder) =>
      builder
        .addOperation(Operation.payment({ destination, asset: Asset.native(), amount: '1' }))
        .addOperation(Operation.createAccount({ destination, startingBalance: '2' }))
        .addOperation(
          Operation.changeTrust({
            asset: new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'),
            limit: '100',
          }),
        ),
    );
    const summary = summarizeTransactionForSigning(tx.toXDR(), 'testnet');
    expect(summary.operations.map((op) => op.type)).toEqual([
      'payment',
      'createAccount',
      'changeTrust',
    ]);
    expect(summary.feeStroops).toBe('300');
  });

  it('summarizes fee-bump transactions with fee payer', () => {
    const inner = buildTx((builder) =>
      builder.addOperation(Operation.payment({ destination, asset: Asset.native(), amount: '1' })),
    );
    const feeSource = Keypair.random();
    const feeBump = TransactionBuilder.buildFeeBumpTransaction(
      feeSource,
      '20000000',
      inner,
      Networks.TESTNET,
    );
    const summary = summarizeTransactionForSigning(feeBump, 'testnet');
    expect(summary.isFeeBump).toBe(true);
    expect(summary.feePayer).toBe(feeSource.publicKey());
    expect(summary.fee).toBe('4');
    expect(summary.risks.some((risk) => risk.code === 'HIGH_FEE')).toBe(true);
  });

  it('decodes Soroban invokeHostFunction operations with BigInt-safe args', () => {
    const contractId = StrKey.encodeContract(Buffer.alloc(32, 7));
    const tx = buildTx((builder) =>
      builder.addOperation(
        Operation.invokeContractFunction({
          contract: contractId,
          function: 'transfer',
          args: [new Address(source).toScVal(), nativeToScVal(5n, { type: 'i128' })],
        }),
      ),
    );
    const summary = summarizeTransactionForSigning(tx, 'testnet');
    const op = summary.operations[0];
    expect(op?.type).toBe('invokeHostFunction');
    expect(op?.soroban?.contractId).toBe(contractId);
    expect(op?.soroban?.method).toBe('transfer');
    expect(() => JSON.stringify(summary)).not.toThrow();
  });

  it('flags risky operations and infinite timeouts', () => {
    const tx = buildTx((builder) =>
      builder
        .addOperation(Operation.accountMerge({ destination }))
        .addOperation(Operation.setOptions({ masterWeight: 0, setFlags: 4 })),
    );
    const summary = summarizeTransactionForSigning(tx, 'testnet');
    const codes = summary.risks.map((risk) => risk.code);
    expect(codes).toContain('ACCOUNT_MERGE');
    expect(codes).toContain('MASTER_WEIGHT_ZERO');
    expect(codes).toContain('AUTH_IMMUTABLE');
    expect(summary.risks.find((risk) => risk.code === 'ACCOUNT_MERGE')?.severity).toBe('critical');
    expect(summary.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it('flags infinite time bounds when timeout is 0', () => {
    const tx = new TransactionBuilder(new Account(source, '1'), {
      fee: '100',
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.payment({ destination, asset: Asset.native(), amount: '1' }))
      .setTimeout(0)
      .build();
    const summary = summarizeTransactionForSigning(tx, 'testnet');
    expect(summary.expiration).toBe('none');
    expect(summary.risks.some((risk) => risk.code === 'INFINITE_TIMEOUT')).toBe(true);
  });

  it('maps malformed XDR inputs through StellarKitError', () => {
    expect(() => summarizeTransactionForSigning('not-valid-xdr', 'testnet')).toThrow(
      StellarKitError,
    );
  });
});
