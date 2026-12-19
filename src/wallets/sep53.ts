import { hash, Keypair, StrKey } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';

/** The prefix SEP-53 puts before a message so a signature cannot be replayed as a transaction. */
export const SEP53_MESSAGE_PREFIX = 'Stellar Signed Message:\n';

/** SHA-256 of `"Stellar Signed Message:\n"` followed by the message's UTF-8 bytes: what gets signed. */
export function sep53Hash(message: string | Uint8Array): Buffer {
  const body = typeof message === 'string' ? Buffer.from(message, 'utf8') : Buffer.from(message);
  return Buffer.from(hash(Buffer.concat([Buffer.from(SEP53_MESSAGE_PREFIX, 'utf8'), body])));
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Decodes a base64 Ed25519 signature, refusing anything that is not exactly 64 bytes. */
export function decodeSep53Signature(signature: string): Buffer {
  const value = signature.trim();
  if (!value || value.length % 4 !== 0 || !BASE64.test(value)) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'The signature is not valid base64.');
  }
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length !== 64) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `An Ed25519 signature is 64 bytes; this one decodes to ${bytes.length}.`,
    );
  }
  return bytes;
}

export interface VerifySep53MessageParams {
  /** The `G...` address that is supposed to have signed. */
  publicKey: string;
  /** The message as the user saw it. */
  message: string;
  /** The base64 signature a wallet returned from `signMessage`. */
  signature: string;
}

/**
 * Whether `signature` is `publicKey`'s SEP-53 signature of `message`. A tampered message or a
 * different key gives `false`; a malformed signature or public key throws `StellarKitError`
 * with `INVALID_INPUT`, since those are input errors rather than failed checks.
 */
export function verifySep53Message({
  publicKey,
  message,
  signature,
}: VerifySep53MessageParams): boolean {
  if (!StrKey.isValidEd25519PublicKey(publicKey)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'The public key is not a valid G... address.',
    );
  }
  const bytes = decodeSep53Signature(signature);
  return Keypair.fromPublicKey(publicKey).verify(sep53Hash(message), bytes);
}
