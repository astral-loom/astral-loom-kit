import { describe, it, expect } from 'vitest';
import { FeeBumpTransaction, Keypair, Networks } from '@stellar/stellar-sdk';
import { buildPayment } from './helpers';
import { buildFeeBumpTransaction } from './fee-bump';
import { StellarErrorCode, StellarKitError } from '../errors';

const source = Keypair.random();
const feeSourceKeypair = Keypair.random();
const feeSource = feeSourceKeypair.publicKey();
const destination = Keypair.random().publicKey();

function makeInner(network: 'testnet' | 'mainnet' | 'futurenet' = 'testnet') {
  const tx = buildPayment({
    source: source.publicKey(),
    sourceSequence: '1',
    destination,
    assetCode: 'XLM',
    amount: '1',
    network,
  });
  tx.sign(source);
  return tx;
}

describe('buildFeeBumpTransaction', () => {
  it.each(['testnet', 'mainnet', 'futurenet'] as const)(
    'wraps a Transaction instance on %s',
    (network) => {
      const inner = makeInner(network);
      const feeBump = buildFeeBumpTransaction({
        feeSource,
        maxFee: '200',
        innerTransaction: inner,
        network,
      });
      expect(feeBump).toBeInstanceOf(FeeBumpTransaction);
      expect(feeBump.feeSource).toBe(feeSource);
      expect(feeBump.innerTransaction.toXDR()).toBe(inner.toXDR());
      expect(feeBump.networkPassphrase).toBe(
        network === 'mainnet'
          ? Networks.PUBLIC
          : network === 'futurenet'
            ? Networks.FUTURENET
            : Networks.TESTNET,
      );
      feeBump.sign(feeSourceKeypair);
      expect(feeBump.signatures.length).toBe(1);
    },
  );

  it('wraps a base64 signed XDR string and accepts numeric fees', () => {
    const inner = makeInner();
    const feeBump = buildFeeBumpTransaction({
      feeSource,
      maxFee: 200,
      innerTransaction: inner.toXDR(),
      network: 'testnet',
    });
    expect(feeBump).toBeInstanceOf(FeeBumpTransaction);
    expect(feeBump.fee).toBe('400');
  });

  it('rejects double-wrapping, bad XDR, invalid keys and low fees with StellarKitError', () => {
    const inner = makeInner();
    const feeBump = buildFeeBumpTransaction({
      feeSource,
      maxFee: '200',
      innerTransaction: inner,
      network: 'testnet',
    });

    expect(() =>
      buildFeeBumpTransaction({
        feeSource,
        maxFee: '200',
        innerTransaction: feeBump,
        network: 'testnet',
      }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildFeeBumpTransaction({
        feeSource,
        maxFee: '200',
        innerTransaction: feeBump.toXDR(),
        network: 'testnet',
      }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildFeeBumpTransaction({
        feeSource: 'not-a-key',
        maxFee: '200',
        innerTransaction: inner,
        network: 'testnet',
      }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildFeeBumpTransaction({
        feeSource,
        maxFee: '50',
        innerTransaction: inner,
        network: 'testnet',
      }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildFeeBumpTransaction({
        feeSource,
        maxFee: '200',
        innerTransaction: 'bad-xdr',
        network: 'testnet',
      }),
    ).toThrow(StellarKitError);
    try {
      buildFeeBumpTransaction({
        feeSource,
        maxFee: '50',
        innerTransaction: inner,
        network: 'testnet',
      });
    } catch (error) {
      expect((error as StellarKitError).code).toBe(StellarErrorCode.INSUFFICIENT_FEE);
    }
  });
});
