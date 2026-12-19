import { Operation, StrKey, type Transaction } from '@stellar/stellar-sdk';
import { mapStellarError } from '../errors';
import { assertValidPublicKey } from '../utils/validators';
import type { CommonTxParams } from './helpers';
import { buildOperations, invalid } from './operation-utils';

const MAX_DATA_BYTES = 64;
const MAX_HOME_DOMAIN_BYTES = 32;
const encoder = new TextEncoder();

function utf8Length(value: string): number {
  return encoder.encode(value).length;
}

export interface BuildManageDataParams extends CommonTxParams {
  name: string;
  value: string | Uint8Array | null;
}

export function buildManageData(params: BuildManageDataParams): Transaction {
  try {
    if (typeof params.name !== 'string' || params.name.length === 0)
      invalid('name must be a non-empty string.');
    if (utf8Length(params.name) > MAX_DATA_BYTES)
      invalid(`name must be at most ${MAX_DATA_BYTES} UTF-8 bytes.`);

    let value: string | Buffer | null;
    if (params.value === null) {
      value = null;
    } else if (typeof params.value === 'string') {
      if (utf8Length(params.value) > MAX_DATA_BYTES)
        invalid(`value must be at most ${MAX_DATA_BYTES} UTF-8 bytes.`);
      value = params.value;
    } else if (params.value instanceof Uint8Array) {
      if (params.value.length > MAX_DATA_BYTES)
        invalid(`value must be at most ${MAX_DATA_BYTES} bytes.`);
      value = Buffer.from(params.value);
    } else {
      invalid('value must be a string, Uint8Array, or null.');
    }

    return buildOperations(params, [
      Operation.manageData({
        name: params.name,
        value,
        source: params.source,
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface SetOptionsSigner {
  weight: number;
  ed25519PublicKey?: string;
  sha256Hash?: string;
  preAuthTx?: string;
  ed25519SignedPayload?: string;
}

export interface SetOptionsFlags {
  authRequired?: boolean;
  authRevocable?: boolean;
  authImmutable?: boolean;
  authClawbackEnabled?: boolean;
}

export interface BuildSetOptionsParams extends CommonTxParams {
  masterWeight?: number;
  lowThreshold?: number;
  medThreshold?: number;
  highThreshold?: number;
  homeDomain?: string;
  signer?: SetOptionsSigner;
  setFlags?: number | SetOptionsFlags;
  clearFlags?: number | SetOptionsFlags;
}

function assertByteRange(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 255)
    invalid(`${label} must be an integer from 0 to 255.`);
}

function flagMask(value: number | SetOptionsFlags, label: string): number {
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 0 || value > 255)
      invalid(`${label} must be an integer from 0 to 255.`);
    return value;
  }
  if (!value || typeof value !== 'object') invalid(`${label} must be a number or flag object.`);
  const bits: Array<[keyof SetOptionsFlags, number]> = [
    ['authRequired', 1],
    ['authRevocable', 2],
    ['authImmutable', 4],
    ['authClawbackEnabled', 8],
  ];
  let mask = 0;
  for (const [key, bit] of bits) {
    const flag = value[key];
    if (flag !== undefined && typeof flag !== 'boolean')
      invalid(`${label}.${key} must be a boolean.`);
    if (flag === true) mask |= bit;
  }
  return mask;
}

function validateSigner(signer: SetOptionsSigner): SetOptionsSigner {
  if (!signer || typeof signer !== 'object') invalid('signer must be an object.');
  assertByteRange(signer.weight, 'signer.weight');
  const keys: Array<keyof Omit<SetOptionsSigner, 'weight'>> = [
    'ed25519PublicKey',
    'sha256Hash',
    'preAuthTx',
    'ed25519SignedPayload',
  ];
  const present = keys.filter((key) => signer[key] !== undefined);
  if (present.length !== 1) invalid('signer must set exactly one signer key type.');
  const key = present[0];
  if (key === undefined) invalid('signer must set exactly one signer key type.');
  const raw = signer[key];
  if (typeof raw !== 'string') invalid(`signer.${key} must be a string.`);
  if (key === 'ed25519PublicKey' && !StrKey.isValidEd25519PublicKey(raw))
    invalid('signer.ed25519PublicKey must be a valid G... key.');
  if (key === 'ed25519SignedPayload' && !StrKey.isValidSignedPayload(raw))
    invalid('signer.ed25519SignedPayload must be a valid P... key.');
  if ((key === 'sha256Hash' || key === 'preAuthTx') && !/^[a-fA-F0-9]{64}$/.test(raw))
    invalid(`signer.${key} must be 64 hexadecimal characters.`);
  return signer;
}

export function buildSetOptions(params: BuildSetOptionsParams): Transaction {
  try {
    const options: Record<string, unknown> = {};
    for (const field of [
      'masterWeight',
      'lowThreshold',
      'medThreshold',
      'highThreshold',
    ] as const) {
      const value = params[field];
      if (value !== undefined) {
        assertByteRange(value, field);
        options[field] = value;
      }
    }
    if (params.homeDomain !== undefined) {
      // eslint-disable-next-line no-control-regex
      if (typeof params.homeDomain !== 'string' || !/^[\x00-\x7F]*$/.test(params.homeDomain))
        invalid('homeDomain must be an ASCII string.');
      if (params.homeDomain.length > MAX_HOME_DOMAIN_BYTES)
        invalid(`homeDomain must be at most ${MAX_HOME_DOMAIN_BYTES} ASCII bytes.`);
      options.homeDomain = params.homeDomain;
    }
    if (params.signer !== undefined) options.signer = validateSigner(params.signer);
    if (params.setFlags !== undefined) options.setFlags = flagMask(params.setFlags, 'setFlags');
    if (params.clearFlags !== undefined)
      options.clearFlags = flagMask(params.clearFlags, 'clearFlags');

    return buildOperations(params, [
      Operation.setOptions({
        ...options,
        source: params.source,
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildAccountMergeParams extends CommonTxParams {
  destination: string;
}

export function buildAccountMerge(params: BuildAccountMergeParams): Transaction {
  try {
    const source = assertValidPublicKey(params.source, 'source');
    const destination = assertValidPublicKey(params.destination, 'destination');
    if (source === destination) invalid('Source and destination must be different accounts.');
    return buildOperations(params, [
      Operation.accountMerge({
        destination,
        source,
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}
