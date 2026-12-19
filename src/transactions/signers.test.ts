import { describe, expect, it } from 'vitest';
import {
  Account,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  hash,
  xdr,
} from '@stellar/stellar-sdk';
import {
  attachPreimageSignature,
  buildSignedPayloadSigner,
  createHashXSigner,
  createPreAuthTxSigner,
  createSignedPayloadSigner,
} from './signers';
import { StellarKitError } from '../errors';


function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const source = Keypair.random().publicKey();
const tx = () =>
  new TransactionBuilder(new Account(source, '1'), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.manageData({ name: 'test', value: null }))
    .setTimeout(0)
    .build();

describe('advanced signer helpers', () => {
  it('creates a network-bound T signer directly usable by setOptions', () => {
    const transaction = tx(),
      signer = createPreAuthTxSigner(transaction, 'testnet');
    expect(signer.key.startsWith('T')).toBe(true);
    expect(StrKey.decodePreAuthTx(signer.key)).toEqual(transaction.hash());
    expect(createPreAuthTxSigner(transaction.toXDR(), 'testnet').key).toBe(signer.key);
    expect(Operation.setOptions({ signer: { ...signer, weight: 1 } })).toBeInstanceOf(
      xdr.Operation,
    );
    expect(() => createPreAuthTxSigner(transaction, 'mainnet')).toThrow(StellarKitError);
  });
  it('creates X hash signers and attaches actual preimage bytes with the correct hint', () => {
    const preimage = new Uint8Array(32).fill(7),
      signer = createHashXSigner(preimage),
      transaction = tx();
    expect(StrKey.decodeSha256Hash(signer.key)).toEqual(hash(preimage));
    expect(createHashXSigner(Buffer.from(preimage).toString('hex')).key).toBe(signer.key);
    expect(Operation.setOptions({ signer: { ...signer, weight: 2 } })).toBeInstanceOf(
      xdr.Operation,
    );
    expect(attachPreimageSignature(transaction, preimage)).toBe(transaction);
    const decorated = getTestItem(transaction.signatures, 0).toXdrObject();
    expect(decorated.signature).toEqual(preimage);
    expect(decorated.hint).toEqual(hash(preimage).slice(-4));
    expect(transaction.signatures).toHaveLength(1);
  });
  it.each([4, 32, 64])('creates a valid P signer with a %s-byte CAP-40 payload', (length) => {
    const payload = new Uint8Array(length).fill(9);
    const signer = createSignedPayloadSigner({ ed25519PublicKey: source, payload });
    expect(StrKey.isValidSignedPayload(signer.key)).toBe(true);
    const decoded = xdr.SignerKeyEd25519SignedPayload.fromXdr(
      StrKey.decodeSignedPayload(signer.key),
    );
    expect(decoded.payload).toEqual(payload);
    expect(decoded.ed25519.toXdr()).toEqual(StrKey.decodeEd25519PublicKey(source));
    expect(Operation.setOptions({ signer: { ...signer, weight: 1 } })).toBeInstanceOf(
      xdr.Operation,
    );
    expect(buildSignedPayloadSigner({ ed25519PublicKey: source, payload }).key).toBe(signer.key);
  });
  it.each([0, 1, 3, 65])('rejects a %s-byte CAP-40 payload', (length) => {
    expect(() =>
      createSignedPayloadSigner({ ed25519PublicKey: source, payload: new Uint8Array(length) }),
    ).toThrow(StellarKitError);
  });
  it('rejects invalid keys and malformed/oversized preimages before mutating the transaction', () => {
    expect(() =>
      createSignedPayloadSigner({ ed25519PublicKey: 'bad', payload: new Uint8Array(4) }),
    ).toThrow(StellarKitError);
    const transaction = tx();
    for (const preimage of ['a', 'gg', '0x00', new Uint8Array(65)]) {
      expect(() => createHashXSigner(preimage)).toThrow(StellarKitError);
      expect(() => attachPreimageSignature(transaction, preimage)).toThrow(StellarKitError);
    }
    expect(transaction.signatures).toHaveLength(0);
    attachPreimageSignature(transaction, '');
    expect(transaction.signatures).toHaveLength(1);
  });
});
