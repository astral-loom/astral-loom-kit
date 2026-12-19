import { xdr } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';

/** Order of the NIST P-256 (secp256r1) curve. */
const SECP256R1_ORDER = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const SECP256R1_HALF_ORDER = SECP256R1_ORDER >> 1n;
const SECP256R1_COORDINATE_BYTES = 32;

export interface WebAuthnAuthPayloadInput {
  authenticatorData: Uint8Array;
  clientDataJSON: Uint8Array;
  /** Compact 64-byte `r || s` signature, or an ASN.1 DER signature. */
  signature: Uint8Array;
}

export interface PasskeyCredentialResult {
  credentialId: Uint8Array;
  /** Uncompressed 65-byte secp256r1 public key (`0x04 || x || y`). */
  publicKey: Uint8Array;
  attestationObject: Uint8Array;
}

export interface PasskeyAssertionResult {
  credentialId: Uint8Array;
  authenticatorData: Uint8Array;
  clientDataJSON: Uint8Array;
  /** Canonical low-S 64-byte `r || s` signature. */
  signature: Uint8Array;
}

export interface PasskeySignerOptions {
  /** Relying party ID. Defaults to the current hostname in browsers. */
  rpId?: string;
  /** Relying party display name. Defaults to `Astral Loom`. */
  rpName?: string;
  /** WebAuthn timeout in milliseconds. */
  timeout?: number;
}

function toBytes(value: ArrayBuffer | ArrayBufferView | Uint8Array): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return new Uint8Array(value);
}

function bigIntToFixedBytes(value: bigint, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let remaining = value;
  for (let i = length - 1; i >= 0; i--) {
    out[i] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  return out;
}

function readDerLength(bytes: Uint8Array, offset: number): { length: number; next: number } {
  if (offset >= bytes.length) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Truncated DER signature length.');
  }
  const first = bytes[offset]!;
  if ((first & 0x80) === 0) {
    return { length: first, next: offset + 1 };
  }
  const count = first & 0x7f;
  if (count === 0 || count > 4 || offset + 1 + count > bytes.length) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Invalid DER signature length.');
  }
  let length = 0;
  for (let i = 0; i < count; i++) {
    length = (length << 8) | bytes[offset + 1 + i]!;
  }
  return { length, next: offset + 1 + count };
}

function readDerInteger(bytes: Uint8Array, offset: number): { value: bigint; next: number } {
  if (offset >= bytes.length || bytes[offset] !== 0x02) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Invalid DER integer tag.');
  }
  const { length, next } = readDerLength(bytes, offset + 1);
  const start = next;
  const end = start + length;
  if (length === 0 || end > bytes.length) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Truncated DER integer.');
  }
  const intBytes = bytes.subarray(start, end);
  if ((intBytes[0]! & 0x80) !== 0) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'DER integer must be positive.');
  }
  let value = 0n;
  for (const byte of intBytes) {
    value = (value << 8n) | BigInt(byte);
  }
  return { value, next: end };
}

/**
 * Converts an ASN.1 DER ECDSA signature into the canonical low-S 64-byte
 * `r || s` form required by Soroban's `secp256r1_verify`.
 */
export function normalizeDerSignatureToCompact64(signature: Uint8Array | ArrayBuffer): Uint8Array {
  try {
    const bytes = toBytes(signature);
    if (bytes.length < 2 || bytes[0] !== 0x30) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Invalid DER signature sequence.');
    }
    const { length, next } = readDerLength(bytes, 1);
    if (next + length > bytes.length) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Truncated DER signature.');
    }
    const rPart = readDerInteger(bytes, next);
    const sPart = readDerInteger(bytes, rPart.next);
    if (rPart.value <= 0n || rPart.value >= SECP256R1_ORDER) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'ECDSA r value is out of range.');
    }
    let s = sPart.value;
    if (s <= 0n || s >= SECP256R1_ORDER) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'ECDSA s value is out of range.');
    }
    if (s > SECP256R1_HALF_ORDER) {
      s = SECP256R1_ORDER - s;
    }
    const out = new Uint8Array(SECP256R1_COORDINATE_BYTES * 2);
    out.set(bigIntToFixedBytes(rPart.value, SECP256R1_COORDINATE_BYTES), 0);
    out.set(bigIntToFixedBytes(s, SECP256R1_COORDINATE_BYTES), SECP256R1_COORDINATE_BYTES);
    return out;
  } catch (error) {
    throw mapStellarError(error);
  }
}

interface CborDecoded {
  value: unknown;
  next: number;
}

function decodeCborAt(bytes: Uint8Array, offset: number): CborDecoded {
  if (offset >= bytes.length) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Truncated CBOR payload.');
  }
  const initial = bytes[offset++]!;
  const major = initial >> 5;
  const additional = initial & 0x1f;
  let value: number;
  let next = offset;
  if (additional < 24) {
    value = additional;
  } else if (additional === 24) {
    if (next >= bytes.length)
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Truncated CBOR length.');
    value = bytes[next++]!;
  } else if (additional === 25) {
    if (next + 2 > bytes.length)
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Truncated CBOR length.');
    value = (bytes[next]! << 8) | bytes[next + 1]!;
    next += 2;
  } else if (additional === 26) {
    if (next + 4 > bytes.length)
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Truncated CBOR length.');
    value =
      ((bytes[next]! << 24) |
        (bytes[next + 1]! << 16) |
        (bytes[next + 2]! << 8) |
        bytes[next + 3]!) >>>
      0;
    next += 4;
  } else {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Unsupported CBOR encoding.');
  }

  switch (major) {
    case 0:
      return { value, next };
    case 1:
      return { value: -1 - value, next };
    case 2: {
      const end = next + value;
      if (end > bytes.length)
        throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Truncated CBOR byte string.');
      return { value: bytes.slice(next, end), next: end };
    }
    case 3: {
      const end = next + value;
      if (end > bytes.length)
        throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Truncated CBOR text string.');
      const text = new TextDecoder().decode(bytes.slice(next, end));
      return { value: text, next: end };
    }
    case 4: {
      const items: unknown[] = [];
      let cursor = next;
      for (let i = 0; i < value; i++) {
        const item = decodeCborAt(bytes, cursor);
        items.push(item.value);
        cursor = item.next;
      }
      return { value: items, next: cursor };
    }
    case 5: {
      const map = new Map<unknown, unknown>();
      let cursor = next;
      for (let i = 0; i < value; i++) {
        const key = decodeCborAt(bytes, cursor);
        const val = decodeCborAt(bytes, key.next);
        map.set(key.value, val.value);
        cursor = val.next;
      }
      return { value: map, next: cursor };
    }
    case 7:
      if (additional === 20) return { value: false, next };
      if (additional === 21) return { value: true, next };
      if (additional === 22 || additional === 23) return { value: null, next };
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Unsupported CBOR simple value.');
    default:
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Unsupported CBOR major type.');
  }
}

function parseCosePublicKey(bytes: Uint8Array, offset: number): Uint8Array {
  const decoded = decodeCborAt(bytes, offset);
  if (!(decoded.value instanceof Map)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'COSE public key must be a CBOR map.',
    );
  }
  const cose = decoded.value as Map<unknown, unknown>;
  const kty = cose.get(1);
  const alg = cose.get(3);
  const crv = cose.get(-1);
  const x = cose.get(-2);
  const y = cose.get(-3);
  if (kty !== 2 || alg !== -7 || crv !== 1) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'Attestation credential key must be an ES256 (P-256) COSE key.',
    );
  }
  if (
    !(x instanceof Uint8Array) ||
    !(y instanceof Uint8Array) ||
    x.length !== SECP256R1_COORDINATE_BYTES ||
    y.length !== SECP256R1_COORDINATE_BYTES
  ) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'COSE public key coordinates must be 32 bytes each.',
    );
  }
  const publicKey = new Uint8Array(65);
  publicKey[0] = 0x04;
  publicKey.set(x, 1);
  publicKey.set(y, 33);
  return publicKey;
}

/**
 * Extracts the uncompressed 65-byte secp256r1 public key from a WebAuthn
 * attestation object (or raw authenticator data).
 */
export function extractSecp256r1PublicKeyFromAttestation(
  attestation: Uint8Array | ArrayBuffer,
): Uint8Array {
  try {
    const bytes = toBytes(attestation);
    let authData: Uint8Array = bytes;
    if (bytes.length > 0 && (bytes[0]! & 0xe0) === 0xa0) {
      const decoded = decodeCborAt(bytes, 0);
      if (!(decoded.value instanceof Map)) {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'Attestation object must be a CBOR map.',
        );
      }
      const candidate = (decoded.value as Map<unknown, unknown>).get('authData');
      if (!(candidate instanceof Uint8Array)) {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'Attestation object has no authData.',
        );
      }
      authData = candidate;
    }
    if (authData.length < 37 + 16 + 2) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Authenticator data is too short.');
    }
    const flags = authData[32]!;
    if ((flags! & 0x40) === 0) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Authenticator data does not include attested credential data.',
      );
    }
    let offset = 37 + 16;
    const credIdLength = (authData[offset]! << 8) | authData[offset + 1]!;
    offset += 2 + credIdLength;
    return parseCosePublicKey(authData, offset);
  } catch (error) {
    throw mapStellarError(error);
  }
}

function ensureWebAuthnAvailable(): CredentialsContainer {
  const credentials =
    typeof navigator !== 'undefined' && navigator && 'credentials' in navigator
      ? navigator.credentials
      : undefined;
  if (!credentials) {
    throw new StellarKitError(
      StellarErrorCode.WALLET_NOT_INSTALLED,
      'WebAuthn is not available in this environment.',
    );
  }
  return credentials;
}

/**
 * Encodes WebAuthn authenticator data, client data JSON, and a canonical
 * 64-byte low-S signature into an `ScVal` map for Soroban `__check_auth`.
 */
export function buildWebAuthnAuthPayload(input: WebAuthnAuthPayloadInput): xdr.ScVal {
  try {
    const signature =
      input.signature.length === 64
        ? input.signature
        : normalizeDerSignatureToCompact64(input.signature);
    if (signature.length !== 64) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'WebAuthn signature must be exactly 64 bytes in compact r || s form.',
      );
    }
    return xdr.ScVal.scvMap([
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('authenticator_data'),
        val: xdr.ScVal.scvBytes(Buffer.from(input.authenticatorData)),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('client_data_json'),
        val: xdr.ScVal.scvBytes(Buffer.from(input.clientDataJSON)),
      }),
      new xdr.ScMapEntry({
        key: xdr.ScVal.scvSymbol('signature'),
        val: xdr.ScVal.scvBytes(Buffer.from(signature)),
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * WebAuthn passkey helper for Soroban smart wallets that verify secp256r1
 * signatures with `__check_auth`.
 */
export class PasskeySigner {
  private readonly rpId?: string;
  private readonly rpName: string;
  private readonly timeout: number;

  constructor(options: PasskeySignerOptions = {}) {
    if (options.rpId !== undefined) this.rpId = options.rpId;
    this.rpName = options.rpName ?? 'Astral Loom';
    this.timeout = options.timeout ?? 60_000;
  }

  isSupported(): boolean {
    return typeof navigator !== 'undefined' && Boolean(navigator.credentials);
  }

  buildAuthPayload(input: WebAuthnAuthPayloadInput): xdr.ScVal {
    return buildWebAuthnAuthPayload(input);
  }

  async createCredential(
    options: { userName?: string; displayName?: string } = {},
  ): Promise<PasskeyCredentialResult> {
    try {
      const credentials = ensureWebAuthnAvailable();
      const rpId = this.rpId ?? (typeof location !== 'undefined' ? location.hostname : undefined);
      const credential = (await credentials.create({
        publicKey: {
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          rp: { name: this.rpName, ...(rpId ? { id: rpId } : {}) },
          user: {
            id: crypto.getRandomValues(new Uint8Array(16)),
            name: options.userName ?? 'passkey-user',
            displayName: options.displayName ?? options.userName ?? 'Passkey User',
          },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            residentKey: 'preferred',
            userVerification: 'preferred',
          },
          attestation: 'direct',
          timeout: this.timeout,
        },
      })) as PublicKeyCredential | null;
      if (!credential) {
        throw new StellarKitError(
          StellarErrorCode.USER_REJECTED,
          'Passkey registration was cancelled.',
        );
      }
      const response = credential.response as AuthenticatorAttestationResponse;
      const attestationObject = toBytes(response.attestationObject);
      return {
        credentialId: toBytes(credential.rawId),
        publicKey: extractSecp256r1PublicKeyFromAttestation(attestationObject),
        attestationObject,
      };
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  async sign(options: {
    challenge: Uint8Array | ArrayBuffer;
    credentialId?: Uint8Array | ArrayBuffer;
    allowCredentials?: PublicKeyCredentialDescriptor[];
  }): Promise<PasskeyAssertionResult> {
    try {
      const credentials = ensureWebAuthnAvailable();
      const allowCredentials =
        options.allowCredentials ??
        (options.credentialId
          ? [{ type: 'public-key' as const, id: toBytes(options.credentialId) as BufferSource }]
          : undefined);
      const credential = (await credentials.get({
        publicKey: {
          challenge: toBytes(options.challenge) as BufferSource,
          timeout: this.timeout,
          ...(allowCredentials ? { allowCredentials } : {}),
          userVerification: 'preferred',
        },
      })) as PublicKeyCredential | null;
      if (!credential) {
        throw new StellarKitError(
          StellarErrorCode.USER_REJECTED,
          'Passkey assertion was cancelled.',
        );
      }
      const response = credential.response as AuthenticatorAssertionResponse;
      return {
        credentialId: toBytes(credential.rawId),
        authenticatorData: toBytes(response.authenticatorData),
        clientDataJSON: toBytes(response.clientDataJSON),
        signature: normalizeDerSignatureToCompact64(response.signature),
      };
    } catch (error) {
      throw mapStellarError(error);
    }
  }
}
