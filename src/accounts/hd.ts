import { Keypair } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';

const HARDENED_OFFSET = 0x80000000;
const MAX_INDEX = 0x7fffffff;
const MIN_SEED_BYTES = 16;
const MAX_SEED_BYTES = 64;
const MASTER_KEY = new TextEncoder().encode('ed25519 seed');

interface HdNode {
  key: Uint8Array;
  chainCode: Uint8Array;
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      'The Web Crypto API is not available in this environment.',
    );
  }
  return subtle;
}

async function hmacSha512(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const subtle = getSubtle();
  const cryptoKey = await subtle.importKey(
    'raw',
    key as unknown as BufferSource,
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign'],
  );
  const signature = await subtle.sign('HMAC', cryptoKey, data as unknown as BufferSource);
  return new Uint8Array(signature);
}

function assertValidSeed(seedBytes: Uint8Array): Uint8Array {
  if (!(seedBytes instanceof Uint8Array)) {
    throw new StellarKitError(StellarErrorCode.VALIDATION_ERROR, 'Seed must be a Uint8Array.');
  }
  if (seedBytes.length < MIN_SEED_BYTES || seedBytes.length > MAX_SEED_BYTES) {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      `Seed must be between ${MIN_SEED_BYTES} and ${MAX_SEED_BYTES} bytes, got ${seedBytes.length}.`,
    );
  }
  return seedBytes;
}

function assertAccountIndex(accountIndex: number): void {
  if (
    typeof accountIndex !== 'number' ||
    !Number.isInteger(accountIndex) ||
    accountIndex < 0 ||
    accountIndex > MAX_INDEX
  ) {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      'Account index must be a non-negative integer no greater than 2147483647.',
    );
  }
}

/**
 * Parse a hardened SLIP-0010 derivation path such as `m/44'/148'/0'`.
 * Every segment after the master marker must be hardened (end with `'`).
 */
function parseDerivationPath(path: string): number[] {
  if (typeof path !== 'string' || path.length === 0) {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      'Derivation path must be a non-empty string.',
    );
  }

  const parts = path.split('/');
  if (parts[0] !== 'm') {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      `Derivation path must start with "m", got "${path}".`,
    );
  }

  const segments = parts.slice(1);
  if (segments.length === 0) return [];

  return segments.map((segment) => {
    if (!/^\d+'$/.test(segment)) {
      throw new StellarKitError(
        StellarErrorCode.VALIDATION_ERROR,
        `Invalid derivation path segment "${segment}". Ed25519 only supports hardened segments such as 0'.`,
      );
    }
    const index = Number(segment.slice(0, -1));
    if (!Number.isSafeInteger(index) || index < 0 || index > MAX_INDEX) {
      throw new StellarKitError(
        StellarErrorCode.VALIDATION_ERROR,
        `Derivation index ${segment} is out of range. It must be between 0 and 2147483647.`,
      );
    }
    return index;
  });
}

async function deriveMasterNode(seed: Uint8Array): Promise<HdNode> {
  const digest = await hmacSha512(MASTER_KEY, seed);
  return {
    key: digest.slice(0, 32),
    chainCode: digest.slice(32),
  };
}

async function deriveChildNode(parent: HdNode, index: number): Promise<HdNode> {
  const data = new Uint8Array(1 + 32 + 4);
  data[0] = 0x00;
  data.set(parent.key, 1);
  new DataView(data.buffer).setUint32(33, index + HARDENED_OFFSET, false);

  const digest = await hmacSha512(parent.chainCode, data);
  return {
    key: digest.slice(0, 32),
    chainCode: digest.slice(32),
  };
}

function keypairFromNode(node: HdNode): Keypair {
  return Keypair.fromRawEd25519Seed(node.key as unknown as Buffer);
}

/**
 * Derive a Stellar keypair from a raw BIP-39 seed using the hardened
 * SLIP-0010 Ed25519 path for a Stellar account (`m/44'/148'/{accountIndex}'`).
 *
 * This function uses the Web Crypto API, so it works in Node.js and modern
 * browsers without Node-only crypto polyfills. It returns a promise because
 * Web Crypto HMAC operations are asynchronous.
 *
 * @param seedBytes - Raw BIP-39 seed bytes. Must be a `Uint8Array` between 16 and 64 bytes long.
 * @param accountIndex - Non-negative integer Stellar account index (0 to 2147483647).
 * @returns A promise that resolves to the derived Stellar `Keypair`.
 * @throws {StellarKitError} When the seed or account index is invalid, or when key derivation fails.
 *
 * @example
 * ```ts
 * import { deriveStellarKeypairFromSeed } from 'astral-loom-kit';
 *
 * const seed = Uint8Array.from({ length: 64 }, (_, i) => i);
 * const keypair = await deriveStellarKeypairFromSeed(seed, 0);
 * console.log(keypair.publicKey());
 * ```
 */
export async function deriveStellarKeypairFromSeed(
  seedBytes: Uint8Array,
  accountIndex: number,
): Promise<Keypair> {
  try {
    assertValidSeed(seedBytes);
    assertAccountIndex(accountIndex);
    return await derivePath(seedBytes, `m/44'/148'/${accountIndex}'`);
  } catch (error) {
    throw StellarKitError.from(error);
  }
}

/**
 * Derive a Stellar keypair from a raw BIP-39 seed and a hardened derivation
 * path such as `m/44'/148'/0'`.
 *
 * All path segments after `m` must be hardened (end with `'`). Non-hardened
 * segments, negative values and indices above 2147483647 are rejected with a
 * `StellarKitError`.
 *
 * @param seedBytes - Raw BIP-39 seed bytes. Must be a `Uint8Array` between 16 and 64 bytes long.
 * @param path - Hardened SLIP-0010 derivation path, for example `m/44'/148'/0'`.
 * @returns A promise that resolves to the derived Stellar `Keypair`.
 * @throws {StellarKitError} When the seed or path is invalid, or when key derivation fails.
 *
 * @example
 * ```ts
 * import { derivePath } from 'astral-loom-kit';
 *
 * const seed = new Uint8Array(64);
 * const keypair = await derivePath(seed, "m/44'/148'/0'");
 * console.log(keypair.secret());
 * ```
 */
export async function derivePath(seedBytes: Uint8Array, path: string): Promise<Keypair> {
  try {
    const seed = assertValidSeed(seedBytes);
    const indices = parseDerivationPath(path);

    let node = await deriveMasterNode(seed);
    for (const index of indices) {
      node = await deriveChildNode(node, index);
    }

    return keypairFromNode(node);
  } catch (error) {
    throw StellarKitError.from(error);
  }
}
