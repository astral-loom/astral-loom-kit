import { describe, it, expect, vi, afterEach } from 'vitest';
import { scValToNative, xdr } from '@stellar/stellar-sdk';
import {
  PasskeySigner,
  buildWebAuthnAuthPayload,
  extractSecp256r1PublicKeyFromAttestation,
  normalizeDerSignatureToCompact64,
} from './passkey';
import { StellarErrorCode, StellarKitError } from '../errors';

const CURVE_ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

function bigIntBytes(value: bigint): Uint8Array {
  const hex = value.toString(16);
  const padded = hex.length % 2 === 0 ? hex : `0${hex}`;
  const bytes = new Uint8Array(padded.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function derInteger(value: bigint): Uint8Array {
  let bytes = bigIntBytes(value);
  if ((bytes[0] ?? 0) & 0x80) bytes = new Uint8Array([0x00, ...bytes]);
  return new Uint8Array([0x02, bytes.length, ...bytes]);
}

function derSignature(r: bigint, s: bigint): Uint8Array {
  const body = new Uint8Array([...derInteger(r), ...derInteger(s)]);
  return new Uint8Array([0x30, body.length, ...body]);
}

function encodeCborLength(major: number, length: number): Uint8Array {
  if (length < 24) return new Uint8Array([(major << 5) | length]);
  return new Uint8Array([(major << 5) | 24, length]);
}

function cborBytes(bytes: Uint8Array): Uint8Array {
  return new Uint8Array([...encodeCborLength(2, bytes.length), ...bytes]);
}

function cborInt(value: number): Uint8Array {
  if (value >= 0) return encodeCborLength(0, value);
  return encodeCborLength(1, -1 - value);
}

function buildCoseKey(x: Uint8Array, y: Uint8Array): Uint8Array {
  const pairs = [
    [...cborInt(1), ...cborInt(2)],
    [...cborInt(3), ...cborInt(-7)],
    [...cborInt(-1), ...cborInt(1)],
    [...cborInt(-2), ...cborBytes(x)],
    [...cborInt(-3), ...cborBytes(y)],
  ];
  return new Uint8Array([...encodeCborLength(5, pairs.length), ...pairs.flat()]);
}

function buildAuthData(flags = 0x41): { authData: Uint8Array; publicKey: Uint8Array } {
  const x = new Uint8Array(32).fill(0x11);
  const y = new Uint8Array(32).fill(0x22);
  const credentialId = new Uint8Array([1, 2, 3, 4]);
  const cose = buildCoseKey(x, y);
  const authData = new Uint8Array([
    ...new Uint8Array(32),
    flags,
    ...new Uint8Array(4),
    ...new Uint8Array(16),
    (credentialId.length >> 8) & 0xff,
    credentialId.length & 0xff,
    ...credentialId,
    ...cose,
  ]);
  return { authData, publicKey: new Uint8Array([0x04, ...x, ...y]) };
}

function buildAttestation(authData: Uint8Array): Uint8Array {
  const key = new TextEncoder().encode('authData');
  return new Uint8Array([0xa1, ...encodeCborLength(3, key.length), ...key, ...cborBytes(authData)]);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('passkey helpers', () => {
  describe('normalizeDerSignatureToCompact64', () => {
    it('converts DER into low-S 64-byte r || s', () => {
      const compact = normalizeDerSignatureToCompact64(derSignature(1n, 2n));
      expect(compact).toHaveLength(64);
      expect(compact[31]).toBe(1);
      expect(compact[63]).toBe(2);

      const highS = CURVE_ORDER - 2n;
      const normalized = normalizeDerSignatureToCompact64(derSignature(1n, highS));
      expect(normalized[63]).toBe(2);
    });

    it('rejects malformed DER with StellarKitError', () => {
      expect(() => normalizeDerSignatureToCompact64(new Uint8Array([0x30, 0x01]))).toThrow(
        StellarKitError,
      );
      expect(() => normalizeDerSignatureToCompact64(new Uint8Array([1, 2, 3]))).toThrow(
        StellarKitError,
      );
      try {
        normalizeDerSignatureToCompact64(derSignature(0n, 1n));
      } catch (error) {
        expect(error).toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
      }
    });
  });

  describe('extractSecp256r1PublicKeyFromAttestation', () => {
    it('extracts an uncompressed 65-byte public key from raw authData and attestation CBOR', () => {
      const { authData, publicKey } = buildAuthData();
      expect(extractSecp256r1PublicKeyFromAttestation(authData)).toEqual(publicKey);
      expect(extractSecp256r1PublicKeyFromAttestation(buildAttestation(authData))).toEqual(
        publicKey,
      );
    });

    it('rejects missing credential data and malformed payloads', () => {
      const { authData } = buildAuthData(0x01);
      expect(() => extractSecp256r1PublicKeyFromAttestation(authData)).toThrow(StellarKitError);
      expect(() => extractSecp256r1PublicKeyFromAttestation(new Uint8Array([0xa1, 0x01]))).toThrow(
        StellarKitError,
      );
    });
  });

  describe('buildWebAuthnAuthPayload', () => {
    it('encodes authenticator data, client data, and compact signature as ScVal map', () => {
      const payload = buildWebAuthnAuthPayload({
        authenticatorData: new Uint8Array([1, 2]),
        clientDataJSON: new TextEncoder().encode('{}'),
        signature: derSignature(1n, 2n),
      });
      expect(payload.type).toBe('scvMap');
      const entries = payload.value as xdr.ScMapEntry[];
      expect(entries).toHaveLength(3);
      const signatureEntry = entries.find((entry) => scValToNative(entry.key) === 'signature');
      expect(scValToNative(signatureEntry!.val)).toHaveLength(64);
    });

    it('rejects wrong signature length', () => {
      expect(() =>
        buildWebAuthnAuthPayload({
          authenticatorData: new Uint8Array(),
          clientDataJSON: new Uint8Array(),
          signature: new Uint8Array(10),
        }),
      ).toThrow(StellarKitError);
    });
  });

  describe('PasskeySigner', () => {
    it('throws StellarKitError when navigator.credentials is unavailable', async () => {
      vi.stubGlobal('navigator', undefined);
      const signer = new PasskeySigner();
      await expect(signer.sign({ challenge: new Uint8Array([1]) })).rejects.toMatchObject({
        code: StellarErrorCode.WALLET_NOT_INSTALLED,
      });
      await expect(signer.createCredential()).rejects.toBeInstanceOf(StellarKitError);
    });

    it('normalizes signatures returned by a mocked WebAuthn credential', async () => {
      const compact = new Uint8Array(64).fill(1);
      const get = vi.fn().mockResolvedValue({
        rawId: new Uint8Array([9, 9]).buffer,
        response: {
          authenticatorData: new Uint8Array([3, 4]).buffer,
          clientDataJSON: new TextEncoder().encode('{}').buffer,
          signature: derSignature(1n, 2n).buffer,
        },
      });
      vi.stubGlobal('navigator', { credentials: { get, create: vi.fn() } });
      const signer = new PasskeySigner();
      expect(signer.isSupported()).toBe(true);
      const assertion = await signer.sign({ challenge: new Uint8Array([1, 2, 3]) });
      expect(assertion.signature).toHaveLength(64);
      expect(assertion.signature).not.toEqual(compact);
      expect(assertion.credentialId).toEqual(new Uint8Array([9, 9]));
      const payload = signer.buildAuthPayload(assertion);
      expect(payload.type).toBe('scvMap');
    });

    it('extracts a credential public key from mocked registration', async () => {
      const { authData, publicKey } = buildAuthData();
      const create = vi.fn().mockResolvedValue({
        rawId: new Uint8Array([7, 7]).buffer,
        response: { attestationObject: buildAttestation(authData).buffer },
      });
      vi.stubGlobal('navigator', { credentials: { get: vi.fn(), create } });
      const signer = new PasskeySigner({ rpId: 'example.com' });
      const credential = await signer.createCredential({ userName: 'alice' });
      expect(credential.publicKey).toEqual(publicKey);
    });
  });
});
