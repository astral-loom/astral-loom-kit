import { xdr, Address, StrKey } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { scValToJs } from './helpers';

type AnyRecord = Record<string, unknown>;

const LEDGER_KEY_TYPE_NUMBERS: Record<number, string> = {
  0: 'account',
  1: 'trustline',
  2: 'offer',
  3: 'data',
  4: 'claimableBalance',
  5: 'liquidityPool',
  6: 'contractData',
  7: 'contractCode',
  8: 'configSetting',
  9: 'ttl',
};

/**
 * Classification of a decoded footprint or state change ledger key.
 *
 * `contractInstance` marks a contract data key for the contract instance entry.
 * `persistent` and `temporary` mark contract data keys by durability.
 */
export type FootprintKeyType =
  | 'contractCode'
  | 'contractInstance'
  | 'persistent'
  | 'temporary'
  | 'account'
  | 'trustline'
  | 'offer'
  | 'data'
  | 'claimableBalance'
  | 'liquidityPool'
  | 'configSetting'
  | 'ttl'
  | 'unknown';

/**
 * A human-readable decoded ledger key from a simulation footprint or state change.
 *
 * @example
 * ```ts
 * import type { DecodedFootprintKey } from 'astral-loom-kit';
 *
 * const key: DecodedFootprintKey = {
 *   type: 'persistent',
 *   contractId: 'CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR',
 *   key: 'counter',
 * };
 * ```
 */
export interface DecodedFootprintKey {
  /** Classification of the ledger key. */
  type: FootprintKeyType;
  /** Contract address (C...) for contract data and contract code keys when available. */
  contractId?: string;
  /** Account public key (G...) for account and trustline keys. */
  accountId?: string;
  /** Account or contract address for account-based keys. */
  address?: string;
  /** Decoded ScVal key for contract data entries. */
  key?: unknown;
  /** Durability of a contract data entry. */
  durability?: 'persistent' | 'temporary';
  /** Human-readable asset for trustline keys, for example `USDC:G...` or `native`. */
  asset?: string;
  /** Hex-encoded hash for contract code, TTL or pool keys. */
  hash?: string;
  /** Additional decoded fields for other ledger key types. */
  details?: Record<string, unknown>;
}

/**
 * A decoded state change entry from a simulation response.
 *
 * @example
 * ```ts
 * import type { DecodedStateChange } from 'astral-loom-kit';
 *
 * const change: DecodedStateChange = {
 *   type: 'updated',
 *   key: { type: 'persistent', key: 'counter' },
 *   before: 1,
 *   after: 2,
 * };
 * ```
 */
export interface DecodedStateChange {
  /** Change type reported by the simulation. */
  type: 'created' | 'updated' | 'deleted' | 'restored' | 'state';
  /** Decoded ledger key that was changed. */
  key: DecodedFootprintKey;
  /** Decoded value before the change, or `null` when the entry did not exist. */
  before: unknown;
  /** Decoded value after the change, or `null` when the entry was removed. */
  after: unknown;
}

/**
 * Counts that summarize a footprint diff.
 *
 * @example
 * ```ts
 * import type { FootprintDiffSummary } from 'astral-loom-kit';
 *
 * const summary: FootprintDiffSummary = {
 *   readOnlyCount: 1,
 *   readWriteCount: 1,
 *   createdCount: 0,
 *   updatedCount: 1,
 *   deletedCount: 0,
 *   totalFootprintKeys: 2,
 *   totalStateChanges: 1,
 *   byType: { persistent: 1, contractCode: 1 },
 * };
 * ```
 */
export interface FootprintDiffSummary {
  /** Number of read-only footprint keys. */
  readOnlyCount: number;
  /** Number of read-write footprint keys. */
  readWriteCount: number;
  /** Number of state changes that created an entry. */
  createdCount: number;
  /** Number of state changes that updated or restored an entry. */
  updatedCount: number;
  /** Number of state changes that deleted an entry. */
  deletedCount: number;
  /** Total number of footprint keys across read-only and read-write sets. */
  totalFootprintKeys: number;
  /** Total number of state change entries. */
  totalStateChanges: number;
  /** Count of footprint keys grouped by decoded key type. */
  byType: Record<string, number>;
}

/**
 * Result of comparing a simulation footprint and its state changes.
 *
 * @example
 * ```ts
 * import { diffSimulationFootprint } from 'astral-loom-kit';
 *
 * const diff = diffSimulationFootprint(simulation);
 * console.log(diff.summary.readWriteCount, diff.updated.length);
 * ```
 */
export interface FootprintDiff {
  /** Decoded read-only footprint keys. */
  readOnlyKeys: DecodedFootprintKey[];
  /** Decoded read-write footprint keys. */
  readWriteKeys: DecodedFootprintKey[];
  /** State changes that created a ledger entry. */
  created: DecodedStateChange[];
  /** State changes that updated or restored a ledger entry. */
  updated: DecodedStateChange[];
  /** State changes that deleted a ledger entry. */
  deleted: DecodedStateChange[];
  /** Counts grouped by footprint key type and state change type. */
  summary: FootprintDiffSummary;
}

function asRecord(value: unknown): AnyRecord | undefined {
  return typeof value === 'object' && value !== null ? (value as AnyRecord) : undefined;
}

function getField(source: unknown, field: string): unknown {
  const rec = asRecord(source);
  if (!rec) return undefined;
  const value = rec[field];
  if (typeof value === 'function') {
    try {
      return (value as () => unknown).call(rec);
    } catch {
      return undefined;
    }
  }
  return value;
}

function getUnionValue(source: unknown, field: string): unknown {
  const direct = getField(source, field);
  if (direct !== undefined) return direct;

  const rec = asRecord(source);
  const valueFn = rec?.value;
  if (typeof valueFn === 'function') {
    try {
      const inner = (valueFn as () => unknown).call(rec);
      const innerField = getField(inner, field);
      return innerField !== undefined ? innerField : inner;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function variantName(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return LEDGER_KEY_TYPE_NUMBERS[value];
  const rec = asRecord(value);
  if (!rec) return undefined;
  if (typeof rec.name === 'string') return rec.name;
  if (typeof rec.type === 'string') return rec.type;
  if (typeof rec.type === 'number') return LEDGER_KEY_TYPE_NUMBERS[rec.type];
  const switchFn = rec.switch;
  if (typeof switchFn === 'function') {
    try {
      return variantName((switchFn as () => unknown).call(rec));
    } catch {
      return undefined;
    }
  }
  if (typeof rec.value === 'number') return LEDGER_KEY_TYPE_NUMBERS[rec.value];
  return undefined;
}

function normalizeLedgerKeyType(name: string | undefined): string {
  if (!name) return 'unknown';
  const compact = name.replace(/[^a-z0-9]/gi, '').toLowerCase();
  switch (compact) {
    case 'account':
      return 'account';
    case 'trustline':
      return 'trustline';
    case 'offer':
      return 'offer';
    case 'data':
      return 'data';
    case 'claimablebalance':
      return 'claimableBalance';
    case 'liquiditypool':
      return 'liquidityPool';
    case 'contractdata':
      return 'contractData';
    case 'contractcode':
      return 'contractCode';
    case 'configsetting':
      return 'configSetting';
    case 'ttl':
      return 'ttl';
    default:
      return 'unknown';
  }
}

function decodeDurability(value: unknown): 'persistent' | 'temporary' | undefined {
  const name = (variantName(value) ?? '').toLowerCase();
  if (name.includes('persistent')) return 'persistent';
  if (name.includes('temporary')) return 'temporary';
  const rec = asRecord(value);
  const numeric =
    typeof value === 'number' ? value : typeof rec?.value === 'number' ? rec.value : undefined;
  if (numeric === 1) return 'persistent';
  if (numeric === 0) return 'temporary';
  return undefined;
}

function toBytes(value: unknown): Uint8Array | undefined {
  if (value instanceof Uint8Array) return value;
  const rec = asRecord(value);
  if (!rec) return undefined;
  if (rec.ed25519 !== undefined) {
    const nested = toBytes(rec.ed25519);
    if (nested) return nested;
  }
  if (rec.value instanceof Uint8Array) return rec.value;
  const toXdrObject = rec.toXdrObject;
  if (typeof toXdrObject === 'function') {
    try {
      const wire = (toXdrObject as () => unknown).call(value);
      if (wire instanceof Uint8Array) return wire;
      const wireRec = asRecord(wire);
      if (wireRec?.value instanceof Uint8Array) return wireRec.value;
      if (wireRec?.ed25519 !== undefined) {
        const nested = toBytes(wireRec.ed25519);
        if (nested) return nested;
      }
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function decodePublicKey(publicKey: unknown): string | undefined {
  const bytes = toBytes(publicKey);
  if (!bytes) return undefined;
  try {
    return StrKey.encodeEd25519PublicKey(bytes);
  } catch {
    return undefined;
  }
}

function decodeScAddress(
  address: unknown,
): { address?: string; contractId?: string; accountId?: string } | undefined {
  if (!address) return undefined;
  const type = (variantName(address) ?? '').toLowerCase();
  try {
    const encoded = Address.fromScAddress(address as xdr.ScAddress).toString();
    if (type.includes('contract')) return { address: encoded, contractId: encoded };
    return { address: encoded, accountId: encoded };
  } catch {
    const contractBytes = toBytes(getField(address, 'contractId'));
    if (contractBytes) {
      try {
        const encoded = StrKey.encodeContract(contractBytes);
        return { address: encoded, contractId: encoded };
      } catch {
        return undefined;
      }
    }
    const accountBytes = toBytes(getField(address, 'accountId'));
    if (accountBytes) {
      const encoded = decodePublicKey(accountBytes);
      if (encoded) return { address: encoded, accountId: encoded };
    }
    return undefined;
  }
}

function decodeAssetCode(value: unknown): string | undefined {
  if (typeof value === 'string') return stripTrailingNulls(value);
  const bytes = toBytes(value);
  if (!bytes) return undefined;
  try {
    return stripTrailingNulls(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
}

function decodeTrustLineAsset(asset: unknown): string | undefined {
  if (!asset) return undefined;
  const type = (variantName(asset) ?? '').toLowerCase();
  if (type.includes('native')) return 'native';

  const alpha4 = getUnionValue(asset, 'alphaNum4');
  if (type.includes('alphanum4') || alpha4) {
    const source = alpha4 ?? asset;
    const code = decodeAssetCode(getField(source, 'assetCode'));
    const issuer = decodePublicKey(getField(source, 'issuer'));
    if (code && issuer) return `${code}:${issuer}`;
  }

  const alpha12 = getUnionValue(asset, 'alphaNum12');
  if (type.includes('alphanum12') || alpha12) {
    const source = alpha12 ?? asset;
    const code = decodeAssetCode(getField(source, 'assetCode'));
    const issuer = decodePublicKey(getField(source, 'issuer'));
    if (code && issuer) return `${code}:${issuer}`;
  }

  const poolId =
    getUnionValue(asset, 'liquidityPoolId') ??
    getField(getField(asset, 'liquidityPool'), 'liquidityPoolId');
  const poolBytes = toBytes(poolId);
  if (poolBytes) return `liquidityPool:${bytesToHex(poolBytes)}`;

  return type || undefined;
}

function decodeScValKey(scVal: unknown): { key: unknown; isContractInstance: boolean } {
  const type = (variantName(scVal) ?? '').toLowerCase();
  if (type.includes('ledgerkeycontractinstance')) {
    return { key: 'contractInstance', isContractInstance: true };
  }
  if (type.includes('ledgerkeynonce')) {
    return { key: 'nonce', isContractInstance: false };
  }
  try {
    return { key: scValToJs(scVal as xdr.ScVal), isContractInstance: false };
  } catch {
    return { key: type || undefined, isContractInstance: false };
  }
}

function decodeLedgerKey(key: unknown): DecodedFootprintKey {
  const rawName = variantName(key);
  const keyType = normalizeLedgerKeyType(rawName);

  switch (keyType) {
    case 'account': {
      const account = getUnionValue(key, 'account');
      const accountId = decodePublicKey(
        getField(account, 'accountId') ?? getField(account, 'accountID'),
      );
      return accountId ? { type: 'account', accountId, address: accountId } : { type: 'account' };
    }
    case 'trustline': {
      const trustLine = getUnionValue(key, 'trustLine');
      const accountId = decodePublicKey(
        getField(trustLine, 'accountId') ?? getField(trustLine, 'accountID'),
      );
      const asset = decodeTrustLineAsset(getField(trustLine, 'asset'));
      const decoded: DecodedFootprintKey = { type: 'trustline' };
      if (accountId) {
        decoded.accountId = accountId;
        decoded.address = accountId;
      }
      if (asset) decoded.asset = asset;
      return decoded;
    }
    case 'contractCode': {
      const contractCode = getUnionValue(key, 'contractCode');
      const hashBytes = toBytes(getField(contractCode, 'hash'));
      return hashBytes
        ? { type: 'contractCode', hash: bytesToHex(hashBytes) }
        : { type: 'contractCode' };
    }
    case 'contractData': {
      const contractData = getUnionValue(key, 'contractData');
      const scAddress = getField(contractData, 'contract');
      const addressInfo = decodeScAddress(scAddress);
      const durability = decodeDurability(getField(contractData, 'durability'));
      const decodedKey = decodeScValKey(getField(contractData, 'key'));

      const decoded: DecodedFootprintKey = {
        type: decodedKey.isContractInstance ? 'contractInstance' : (durability ?? 'persistent'),
      };
      if (durability) decoded.durability = durability;
      if (addressInfo?.contractId) decoded.contractId = addressInfo.contractId;
      if (addressInfo?.address) decoded.address = addressInfo.address;
      if (!decodedKey.isContractInstance && decodedKey.key !== undefined) {
        decoded.key = decodedKey.key;
      }
      return decoded;
    }
    case 'offer':
    case 'data':
    case 'claimableBalance':
    case 'liquidityPool':
    case 'configSetting':
    case 'ttl': {
      const fieldName = keyType === 'offer' ? 'offer' : keyType;
      const inner = getUnionValue(key, fieldName) ?? key;
      return { type: keyType, details: sanitize(inner) as Record<string, unknown> };
    }
    default:
      return { type: 'unknown' };
  }
}

function sanitize(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
    return value;
  if (value instanceof Uint8Array) return bytesToHex(value);
  if (depth > 6) return undefined;

  if (Array.isArray(value)) {
    return value.map((item) => sanitize(item, depth + 1));
  }

  const rec = asRecord(value);
  if (!rec) return String(value);

  const toXdrObject = rec.toXdrObject;
  if (typeof toXdrObject === 'function') {
    try {
      return sanitize((toXdrObject as () => unknown).call(value), depth + 1);
    } catch {
      // Fall through to plain object traversal.
    }
  }

  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(rec)) {
    if (typeof item === 'function' || key.startsWith('_')) continue;
    out[key] = sanitize(item, depth + 1);
  }
  return out;
}

function normalizeEntryDataType(name: string | undefined): string {
  if (!name) return '';
  const compact = name.replace(/[^a-z0-9]/gi, '').toLowerCase();
  if (compact.includes('contractdata')) return 'contractData';
  if (compact.includes('contractcode')) return 'contractCode';
  return compact;
}

function parseLedgerEntry(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const ledgerEntryType = xdr.LedgerEntry as unknown as {
    fromXdr?: (input: string, format: string) => unknown;
  };
  if (typeof ledgerEntryType.fromXdr !== 'function') return value;
  try {
    return ledgerEntryType.fromXdr(value, 'base64');
  } catch {
    return value;
  }
}

function decodeEntryValue(entry: unknown): unknown {
  const parsed = parseLedgerEntry(entry);
  if (parsed === null || parsed === undefined) return null;

  const data = getField(parsed, 'data') ?? parsed;
  const dataType = normalizeEntryDataType(variantName(data));
  if (dataType === 'contractData') {
    const contractData = getUnionValue(data, 'contractData') ?? data;
    const value = getField(contractData, 'val');
    if (value !== undefined) {
      try {
        return scValToJs(value as xdr.ScVal);
      } catch {
        return sanitize(value);
      }
    }
  }

  return sanitize(data);
}

function parseLedgerKey(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const ledgerKeyType = xdr.LedgerKey as unknown as {
    fromXdr?: (input: string, format: string) => unknown;
  };
  if (typeof ledgerKeyType.fromXdr !== 'function') return value;
  try {
    return ledgerKeyType.fromXdr(value, 'base64');
  } catch {
    return value;
  }
}

function decodeChangeType(change: unknown): DecodedStateChange['type'] {
  const raw = getField(change, 'type');
  const numeric =
    typeof raw === 'number'
      ? raw
      : typeof asRecord(raw)?.value === 'number'
        ? (asRecord(raw)?.value as number)
        : undefined;
  const name = (typeof raw === 'string' ? raw : (variantName(raw) ?? '')).toLowerCase();

  if (numeric === 0 || name.includes('created')) return 'created';
  if (numeric === 1 || name.includes('updated')) return 'updated';
  if (numeric === 2 || name.includes('removed') || name.includes('deleted')) return 'deleted';
  if (numeric === 4 || name.includes('restored')) return 'restored';
  return 'state';
}

function extractFootprint(simulation: unknown): { readOnly: unknown[]; readWrite: unknown[] } {
  const sim = asRecord(simulation);
  if (!sim) {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      'A simulation response object is required.',
    );
  }

  const transactionData = sim.transactionData;
  if (!transactionData) {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      'Simulation response is missing transactionData.',
    );
  }

  const td = asRecord(transactionData);
  const getReadOnly = td?.getReadOnly;
  const getReadWrite = td?.getReadWrite;
  if (typeof getReadOnly === 'function' && typeof getReadWrite === 'function') {
    const readOnly = (getReadOnly as () => unknown).call(transactionData);
    const readWrite = (getReadWrite as () => unknown).call(transactionData);
    return {
      readOnly: Array.isArray(readOnly) ? readOnly : [],
      readWrite: Array.isArray(readWrite) ? readWrite : [],
    };
  }

  const resourcesField = td?.resources;
  const resources =
    typeof resourcesField === 'function'
      ? (resourcesField as () => unknown).call(transactionData)
      : resourcesField;
  const resourcesRec = asRecord(resources);

  let footprintField = resourcesRec?.footprint;
  if (typeof footprintField === 'function') {
    footprintField = (footprintField as () => unknown).call(resources);
  }
  const footprintRec = asRecord(footprintField);

  const readOnly = footprintRec?.readOnly;
  const readWrite = footprintRec?.readWrite;
  return {
    readOnly: Array.isArray(readOnly) ? readOnly : [],
    readWrite: Array.isArray(readWrite) ? readWrite : [],
  };
}

/**
 * Compare a Soroban simulation footprint with its state changes.
 *
 * The function decodes `transactionData` footprint keys into human-readable
 * ledger key objects. Contract data keys are classified as contract instance,
 * persistent or temporary, and contract code, account and trustline keys are
 * classified by their ledger type. State change before/after values for
 * contract data entries are decoded with `scValToJs`.
 *
 * Read-only simulations with no writes return empty `readWriteKeys`,
 * `created`, `updated` and `deleted` arrays.
 *
 * @param simulation - Parsed or raw Soroban simulation response containing `transactionData` and optional `stateChanges`.
 * @returns The decoded footprint keys, grouped state changes and a summary.
 * @throws {StellarKitError} When the simulation is invalid or a simulation error is present.
 *
 * @example
 * ```ts
 * import { diffSimulationFootprint } from 'astral-loom-kit';
 *
 * const diff = diffSimulationFootprint(simulation);
 * console.log(diff.readOnlyKeys, diff.readWriteKeys);
 * console.log(diff.summary.totalFootprintKeys);
 * ```
 */
export function diffSimulationFootprint(simulation: unknown): FootprintDiff {
  try {
    const sim = asRecord(simulation);
    if (!sim) {
      throw new StellarKitError(
        StellarErrorCode.VALIDATION_ERROR,
        'A simulation response object is required.',
      );
    }

    if (typeof sim.error === 'string') {
      throw StellarKitError.fromMapped(mapStellarError(simulation));
    }

    const { readOnly, readWrite } = extractFootprint(simulation);
    const readOnlyKeys = readOnly.map((key) => decodeLedgerKey(parseLedgerKey(key)));
    const readWriteKeys = readWrite.map((key) => decodeLedgerKey(parseLedgerKey(key)));

    const rawChanges = Array.isArray(sim.stateChanges) ? sim.stateChanges : [];
    const created: DecodedStateChange[] = [];
    const updated: DecodedStateChange[] = [];
    const deleted: DecodedStateChange[] = [];

    for (const rawChange of rawChanges) {
      const type = decodeChangeType(rawChange);
      const change: DecodedStateChange = {
        type,
        key: decodeLedgerKey(parseLedgerKey(getField(rawChange, 'key'))),
        before: decodeEntryValue(getField(rawChange, 'before')),
        after: decodeEntryValue(getField(rawChange, 'after')),
      };

      if (type === 'created') {
        created.push(change);
      } else if (type === 'deleted') {
        deleted.push(change);
      } else if (type === 'updated' || type === 'restored') {
        updated.push(change);
      }
    }

    const byType: Record<string, number> = {};
    for (const key of [...readOnlyKeys, ...readWriteKeys]) {
      byType[key.type] = (byType[key.type] ?? 0) + 1;
    }

    return {
      readOnlyKeys,
      readWriteKeys,
      created,
      updated,
      deleted,
      summary: {
        readOnlyCount: readOnlyKeys.length,
        readWriteCount: readWriteKeys.length,
        createdCount: created.length,
        updatedCount: updated.length,
        deletedCount: deleted.length,
        totalFootprintKeys: readOnlyKeys.length + readWriteKeys.length,
        totalStateChanges: rawChanges.length,
        byType,
      },
    };
  } catch (error) {
    throw StellarKitError.from(error);
  }
}

/**
 * Convert a ledger key to its human-readable decoded shape.
 *
 * @param key - Ledger key as an xdr object or base64 string.
 * @returns The decoded footprint key.
 *
 * @example
 * ```ts
 * import { decodeFootprintKey } from 'astral-loom-kit';
 *
 * const decoded = decodeFootprintKey(ledgerKey);
 * console.log(decoded.type);
 * ```
 */
export function decodeFootprintKey(key: unknown): DecodedFootprintKey {
  try {
    return decodeLedgerKey(parseLedgerKey(key));
  } catch (error) {
    throw StellarKitError.from(error);
  }
}

function stripTrailingNulls(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 0) {
    end -= 1;
  }
  return value.slice(0, end);
}
