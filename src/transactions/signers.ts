import { StrKey, Transaction, hash, xdr } from '@stellar/stellar-sdk';
import { getNetwork, type NetworkName } from '../network/config';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';

export interface PreAuthTxSigner {
  key: string;
  preAuthTx: Uint8Array;
}
export interface HashXSigner {
  key: string;
  sha256Hash: Uint8Array;
}
export interface SignedPayloadSigner {
  key: string;
  ed25519SignedPayload: string;
}
export interface SignedPayloadSignerInput {
  ed25519PublicKey: string;
  payload: Uint8Array;
}

function preimageBytes(preimage: Uint8Array | string): Uint8Array {
  if (typeof preimage === 'string') {
    if (!/^(?:[a-fA-F0-9]{2}){0,64}$/.test(preimage))
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Preimage hex must encode 0–64 complete bytes without a prefix.',
      );
    return Uint8Array.from(preimage.match(/../g) ?? [], (pair) => parseInt(pair, 16));
  }
  if (!(preimage instanceof Uint8Array) || preimage.byteLength > 64)
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'Preimage must contain at most 64 bytes.',
    );
  return new Uint8Array(preimage);
}

/** Descriptor can be spread into Operation.setOptions({ signer: { ...descriptor, weight } }). */
export function createPreAuthTxSigner(
  tx: Transaction | string,
  network: NetworkName,
): PreAuthTxSigner {
  try {
    const passphrase = getNetwork(network).networkPassphrase;
    const transaction = typeof tx === 'string' ? new Transaction(tx, passphrase) : tx;
    if (!(transaction instanceof Transaction) || transaction.networkPassphrase !== passphrase)
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Pre-auth transaction must belong to the selected network.',
      );
    const preAuthTx = new Uint8Array(transaction.hash());
    return { key: StrKey.encodePreAuthTx(preAuthTx), preAuthTx };
  } catch (error) {
    throw mapStellarError(error);
  }
}

export function createHashXSigner(preimage: Uint8Array | string): HashXSigner {
  try {
    const sha256Hash = hash(preimageBytes(preimage));
    return { key: StrKey.encodeSha256Hash(sha256Hash), sha256Hash: new Uint8Array(sha256Hash) };
  } catch (error) {
    throw mapStellarError(error);
  }
}

export function createSignedPayloadSigner(input: SignedPayloadSignerInput): SignedPayloadSigner {
  try {
    if (!StrKey.isValidEd25519PublicKey(input.ed25519PublicKey))
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Signed payload requires a valid Ed25519 public key.',
      );
    if (
      !(input.payload instanceof Uint8Array) ||
      input.payload.byteLength < 4 ||
      input.payload.byteLength > 64
    )
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'CAP-40 payload must contain 4–64 bytes.',
      );
    const payload = new xdr.SignerKeyEd25519SignedPayload({
      ed25519: StrKey.decodeEd25519PublicKey(input.ed25519PublicKey),
      payload: new Uint8Array(input.payload),
    });
    const key = StrKey.encodeSignedPayload(payload.toXdr());
    return { key, ed25519SignedPayload: key };
  } catch (error) {
    throw mapStellarError(error);
  }
}

export const buildSignedPayloadSigner = createSignedPayloadSigner;

/** Attach the raw hashX preimage as the decorated signature; never Ed25519-sign its hash. */
export function attachPreimageSignature(
  tx: Transaction,
  preimage: Uint8Array | string,
): Transaction {
  try {
    if (!(tx instanceof Transaction))
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Expected a built Stellar transaction.',
      );
    tx.signHashX(preimageBytes(preimage));
    return tx;
  } catch (error) {
    throw mapStellarError(error);
  }
}
