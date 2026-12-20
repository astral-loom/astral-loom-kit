import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { KeypairAdapter } from './keypair';
import { StellarErrorCode, StellarKitError } from '../errors';
import { buildAndSignTransaction } from '../transactions';

function buildTransaction(source: string, passphrase: string = Networks.TESTNET): Transaction {
  return new TransactionBuilder(new Account(source, '10'), {
    fee: '100',
    networkPassphrase: passphrase,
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

function isSignedBy(xdr: string, keypair: Keypair): boolean {
  const signed = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
  return signed.signatures.some((s) => keypair.verify(signed.hash(), s.signature));
}

describe('KeypairAdapter', () => {
  it('accepts a Keypair or a secret seed', async () => {
    const keypair = Keypair.random();
    for (const adapter of [new KeypairAdapter(keypair), new KeypairAdapter(keypair.secret())]) {
      await expect(adapter.connect()).resolves.toBe(keypair.publicKey());
      await expect(adapter.getPublicKey()).resolves.toBe(keypair.publicKey());
      await expect(adapter.isConnected()).resolves.toBe(true);
    }
  });

  it('rejects invalid signers without echoing the input', () => {
    const publicOnly = Keypair.fromPublicKey(Keypair.random().publicKey());
    const typo = `${Keypair.random().secret().slice(0, -1)}!`;
    for (const signer of ['', typo, publicOnly]) {
      let thrown: unknown;
      try {
        new KeypairAdapter(signer);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(StellarKitError);
      expect((thrown as StellarKitError).code).toBe(StellarErrorCode.INVALID_INPUT);
      if (typo === signer) expect((thrown as Error).message).not.toContain(typo.slice(0, 20));
    }
  });

  it('returns a verifiable signature and leaves the input unsigned', async () => {
    const keypair = Keypair.random();
    const transaction = buildTransaction(keypair.publicKey());
    const xdr = await new KeypairAdapter(keypair).signTransaction(transaction, 'testnet');
    expect(isSignedBy(xdr, keypair)).toBe(true);
    expect(transaction.signatures).toHaveLength(0);
  });

  it('signs fee bump transactions', async () => {
    const keypair = Keypair.random();
    const inner = buildTransaction(Keypair.random().publicKey());
    const feeBump = TransactionBuilder.buildFeeBumpTransaction(
      keypair.publicKey(),
      '200',
      inner,
      Networks.TESTNET,
    );
    const xdr = await new KeypairAdapter(keypair).signTransaction(feeBump, 'testnet');
    expect(isSignedBy(xdr, keypair)).toBe(true);
  });

  it('works with buildAndSignTransaction', async () => {
    const keypair = Keypair.random();
    const { signedXdr } = await buildAndSignTransaction({
      network: 'testnet',
      adapter: new KeypairAdapter(keypair),
      build: () => buildTransaction(keypair.publicKey()),
    });
    expect(isSignedBy(signedXdr, keypair)).toBe(true);
  });

  it('refuses a transaction built for another network', async () => {
    const keypair = Keypair.random();
    await expect(
      new KeypairAdapter(keypair).signTransaction(
        buildTransaction(keypair.publicKey(), Networks.PUBLIC),
        'testnet',
      ),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
  });

  it('cannot sign or reconnect after disconnect', async () => {
    const keypair = Keypair.random();
    const adapter = new KeypairAdapter(keypair);
    adapter.disconnect();
    await expect(adapter.isConnected()).resolves.toBe(false);
    await expect(adapter.getPublicKey()).resolves.toBeNull();
    await expect(adapter.connect()).rejects.toBeInstanceOf(StellarKitError);
    await expect(
      adapter.signTransaction(buildTransaction(keypair.publicKey()), 'testnet'),
    ).rejects.toMatchObject({ code: StellarErrorCode.BAD_AUTH });
  });

  it('never exposes the secret key', () => {
    const keypair = Keypair.random();
    const adapter = new KeypairAdapter(keypair.secret());
    const output = [
      JSON.stringify(adapter),
      inspect(adapter, { showHidden: true, depth: 10 }),
      JSON.stringify(Object.entries(adapter)),
      String(Object.getOwnPropertyNames(adapter)),
    ].join('\n');
    expect(output).not.toContain(keypair.secret());
    expect(output).not.toContain('secret');
    expect(JSON.parse(JSON.stringify(adapter))).toEqual({
      type: 'KeypairAdapter',
      publicKey: keypair.publicKey(),
    });
  });
});
