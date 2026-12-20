import { describe, it, expect, vi } from 'vitest';
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import { MultiSigCoordinator } from './multisig';
import { KeypairAdapter } from './keypair';
import { StellarErrorCode, StellarKitError } from '../errors';

const treasury = Keypair.random();
const alice = Keypair.random();
const bob = Keypair.random();
const carol = Keypair.random();

function unsigned(memoSeed = '1'): Transaction {
  return new TransactionBuilder(new Account(treasury.publicKey(), memoSeed), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.payment({
        destination: Keypair.random().publicKey(),
        asset: Asset.native(),
        amount: '10',
      }),
    )
    .setTimeout(0)
    .build();
}

function signedBy(tx: Transaction, ...keys: Keypair[]): string {
  const copy = TransactionBuilder.fromXDR(tx.toXDR(), Networks.TESTNET) as Transaction;
  keys.forEach((k) => copy.sign(k));
  return copy.toXDR();
}

const SIGNERS = [
  { key: alice.publicKey(), weight: 2 },
  { key: bob.publicKey(), weight: 1 },
  { key: carol.publicKey(), weight: 1 },
];

function errorOf(fn: () => unknown): StellarKitError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(StellarKitError);
    return e as StellarKitError;
  }
  throw new Error('expected a throw');
}

describe('MultiSigCoordinator', () => {
  it('collects signatures until the threshold is met and merges them into one envelope', () => {
    const tx = unsigned();
    const coordinator = new MultiSigCoordinator({
      transaction: tx,
      network: 'testnet',
      signers: SIGNERS,
      requiredThreshold: 3,
    });
    expect(coordinator.isReady()).toBe(false);
    expect(coordinator.getRemainingWeight()).toBe(3);

    expect(coordinator.addSignedEnvelope(signedBy(tx, bob))).toEqual([bob.publicKey()]);
    expect(coordinator.getRemainingWeight()).toBe(2);
    expect(coordinator.addSignedEnvelope(signedBy(tx, alice))).toEqual([alice.publicKey()]);
    expect(coordinator.getRemainingWeight()).toBe(0);
    expect(coordinator.isReady()).toBe(true);
    expect(coordinator.getCollectedSigners()).toEqual([
      { key: bob.publicKey(), weight: 1 },
      { key: alice.publicKey(), weight: 2 },
    ]);

    const merged = TransactionBuilder.fromXDR(
      coordinator.toEnvelopeXdr(),
      Networks.TESTNET,
    ) as Transaction;
    expect(Buffer.from(merged.hash()).equals(Buffer.from(tx.hash()))).toBe(true);
    expect(merged.signatures).toHaveLength(2);
    expect(bob.verify(tx.hash(), Buffer.from(merged.signatures[0]!.signature.value))).toBe(true);
    expect(alice.verify(tx.hash(), Buffer.from(merged.signatures[1]!.signature.value))).toBe(true);
  });

  it('deduplicates the same signer sent twice and inside one envelope', () => {
    const tx = unsigned();
    const coordinator = new MultiSigCoordinator({
      transaction: tx.toXDR(),
      network: 'testnet',
      signers: SIGNERS,
      requiredThreshold: 3,
    });
    coordinator.addSignedEnvelope(signedBy(tx, bob));
    expect(coordinator.addSignedEnvelope(signedBy(tx, bob, bob))).toEqual([]);
    expect(coordinator.getRemainingWeight()).toBe(2);
    expect(
      TransactionBuilder.fromXDR(coordinator.toEnvelopeXdr(), Networks.TESTNET).signatures,
    ).toHaveLength(1);
  });

  it('rejects an envelope for a different transaction', () => {
    const coordinator = new MultiSigCoordinator({
      transaction: unsigned('1'),
      network: 'testnet',
      signers: SIGNERS,
      requiredThreshold: 3,
    });
    const error = errorOf(() => coordinator.addSignedEnvelope(signedBy(unsigned('2'), alice)));
    expect(error.code).toBe(StellarErrorCode.BAD_AUTH);
    expect(error.message).toContain('hash');
    expect(coordinator.getCollectedSigners()).toEqual([]);
  });

  it('rejects a forged signature and keeps nothing from that envelope', () => {
    const tx = unsigned();
    const coordinator = new MultiSigCoordinator({
      transaction: tx,
      network: 'testnet',
      signers: SIGNERS,
      requiredThreshold: 3,
    });
    const envelope = TransactionBuilder.fromXDR(signedBy(tx, bob), Networks.TESTNET) as Transaction;
    // A signature carrying alice's hint but made by someone else.
    envelope.signatures.push(
      new xdr.DecoratedSignature({
        hint: alice.signDecorated(tx.hash()).hint,
        signature: Keypair.random().signDecorated(tx.hash()).signature,
      }),
    );
    const error = errorOf(() => coordinator.addSignedEnvelope(envelope.toXDR()));
    expect(error.code).toBe(StellarErrorCode.BAD_AUTH);
    expect(coordinator.getCollectedSigners()).toEqual([]);
  });

  it('rejects a valid signature from a key that is not a signer of the account', () => {
    const tx = unsigned();
    const coordinator = new MultiSigCoordinator({
      transaction: tx,
      network: 'testnet',
      signers: SIGNERS,
      requiredThreshold: 3,
    });
    const error = errorOf(() => coordinator.addSignedEnvelope(signedBy(tx, Keypair.random())));
    expect(error.code).toBe(StellarErrorCode.BAD_AUTH);
  });

  it('rejects base64 that is not a transaction envelope', () => {
    const coordinator = new MultiSigCoordinator({
      transaction: unsigned(),
      network: 'testnet',
      signers: SIGNERS,
      requiredThreshold: 1,
    });
    expect(errorOf(() => coordinator.addSignedEnvelope('bm90IGFuIGVudmVsb3Bl')).code).toBe(
      StellarErrorCode.INVALID_INPUT,
    );
  });

  it('signs with a WalletAdapter', async () => {
    const tx = unsigned();
    const coordinator = new MultiSigCoordinator({
      transaction: tx,
      network: 'testnet',
      signers: SIGNERS,
      requiredThreshold: 2,
    });
    await expect(coordinator.signWithAdapter(new KeypairAdapter(alice))).resolves.toEqual([
      alice.publicKey(),
    ]);
    expect(coordinator.isReady()).toBe(true);
  });

  it('maps an adapter rejection', async () => {
    const coordinator = new MultiSigCoordinator({
      transaction: unsigned(),
      network: 'testnet',
      signers: SIGNERS,
      requiredThreshold: 2,
    });
    const adapter = {
      connect: vi.fn(),
      getPublicKey: vi.fn().mockResolvedValue(alice.publicKey()),
      isConnected: vi.fn(),
      signTransaction: vi.fn().mockRejectedValue(new Error('User rejected the request')),
    };
    const error = await coordinator.signWithAdapter(adapter).catch((e: unknown) => e);
    expect((error as StellarKitError).code).toBe(StellarErrorCode.USER_REJECTED);
  });

  it('without a signer list counts the source account and the adapter key, each at weight 1', async () => {
    const tx = unsigned();
    const coordinator = new MultiSigCoordinator({ transaction: tx, network: 'testnet' });
    expect(coordinator.getRemainingWeight()).toBe(1);
    expect(coordinator.addSignedEnvelope(signedBy(tx, treasury))).toEqual([treasury.publicKey()]);
    expect(coordinator.isReady()).toBe(true);
    await expect(coordinator.signWithAdapter(new KeypairAdapter(alice))).resolves.toEqual([
      alice.publicKey(),
    ]);
    expect(coordinator.getCollectedSigners()).toEqual([
      { key: treasury.publicKey(), weight: 1 },
      { key: alice.publicKey(), weight: 1 },
    ]);
  });

  it('keeps valid signatures already on the starting transaction', () => {
    const tx = TransactionBuilder.fromXDR(
      signedBy(unsigned(), carol),
      Networks.TESTNET,
    ) as Transaction;
    const coordinator = new MultiSigCoordinator({
      transaction: tx,
      network: 'testnet',
      signers: SIGNERS,
      requiredThreshold: 3,
    });
    expect(coordinator.getCollectedSigners()).toEqual([{ key: carol.publicKey(), weight: 1 }]);
  });

  it.each([
    [{ requiredThreshold: -1 }, 'negative threshold'],
    [{ requiredThreshold: 1.5 }, 'fractional threshold'],
    [{ signers: [{ key: 'GBAD', weight: 1 }] }, 'invalid signer key'],
    [{ signers: [{ key: alice.publicKey(), weight: 256 }] }, 'weight over 255'],
  ])('rejects bad options (%s)', (options, _label) => {
    expect(
      errorOf(
        () =>
          new MultiSigCoordinator({
            transaction: unsigned(),
            network: 'testnet',
            signers: SIGNERS,
            ...options,
          }),
      ).code,
    ).toBe(StellarErrorCode.INVALID_INPUT);
  });

  it('rejects a fee-bump envelope as the starting transaction', () => {
    const inner = TransactionBuilder.fromXDR(
      signedBy(unsigned(), treasury),
      Networks.TESTNET,
    ) as Transaction;
    const feeBump = TransactionBuilder.buildFeeBumpTransaction(
      alice,
      '200',
      inner,
      Networks.TESTNET,
    );
    expect(
      errorOf(() => new MultiSigCoordinator({ transaction: feeBump.toXDR(), network: 'testnet' }))
        .code,
    ).toBe(StellarErrorCode.INVALID_INPUT);
  });
});
