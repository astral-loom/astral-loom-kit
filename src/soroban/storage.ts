import { Address, StrKey, nativeToScVal, rpc, xdr } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { createSorobanServer, type NetworkName } from '../network';
import { scValToJs } from './helpers';

export type ContractDataDurabilityOption = 'persistent' | 'temporary';

export interface GetContractStorageParams {
  contractId: string;
  key?: xdr.ScVal | string | number | bigint | boolean;
  durability?: ContractDataDurabilityOption;
  network: NetworkName;
  rpcUrl?: string;
  server?: rpc.Server;
}

export interface GetContractInstanceParams {
  contractId: string;
  network: NetworkName;
  rpcUrl?: string;
  server?: rpc.Server;
}

export interface ContractStorageResult<T = unknown> {
  exists: boolean;
  value?: T;
  rawVal?: xdr.ScVal;
  liveUntilLedgerSeq?: number;
  lastModifiedLedgerSeq?: number;
  remainingLedgers?: number;
  latestLedger?: number;
}

export type ContractExecutableInfo =
  { type: 'wasm'; wasmHash: string } | { type: 'stellarAsset' } | { type: string };

export interface ContractInstanceValue {
  executable: ContractExecutableInfo;
  storage: Map<unknown, unknown>;
}

function validateContractId(contractId: string): void {
  if (typeof contractId !== 'string' || !StrKey.isValidContract(contractId)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `Invalid Soroban contract ID: ${String(contractId)}`,
    );
  }
}

function resolveDurability(
  durability: ContractDataDurabilityOption | undefined,
): xdr.ContractDataDurability {
  if (durability === undefined || durability === 'persistent') {
    return xdr.ContractDataDurability.persistent;
  }
  if (durability === 'temporary') {
    return xdr.ContractDataDurability.temporary;
  }
  throw new StellarKitError(
    StellarErrorCode.INVALID_INPUT,
    `Invalid contract data durability: ${String(durability)}. Use "persistent" or "temporary".`,
  );
}

function toStorageKey(key: xdr.ScVal | string | number | bigint | boolean | undefined): xdr.ScVal {
  if (key === undefined) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'A storage key is required for getContractStorage().',
    );
  }
  if (xdr.ScVal.is(key)) {
    return key;
  }
  return nativeToScVal(key);
}

function hashToHex(hash: unknown): string {
  if (hash && typeof hash === 'object' && 'value' in hash) {
    const value = (hash as { value: unknown }).value;
    if (value instanceof Uint8Array) {
      return Buffer.from(value).toString('hex');
    }
    if (typeof value === 'string') {
      return value;
    }
  }
  if (hash instanceof Uint8Array) {
    return Buffer.from(hash).toString('hex');
  }
  return String(hash);
}

function buildMetadata(
  entry: rpc.Api.LedgerEntryResult,
  latestLedger: number | undefined,
): Pick<
  ContractStorageResult,
  'liveUntilLedgerSeq' | 'lastModifiedLedgerSeq' | 'remainingLedgers' | 'latestLedger'
> {
  const liveUntilLedgerSeq = entry.liveUntilLedgerSeq;
  const lastModifiedLedgerSeq = entry.lastModifiedLedgerSeq;
  const remainingLedgers =
    liveUntilLedgerSeq !== undefined && latestLedger !== undefined
      ? Math.max(0, liveUntilLedgerSeq - latestLedger)
      : undefined;
  return {
    ...(liveUntilLedgerSeq !== undefined ? { liveUntilLedgerSeq } : {}),
    ...(lastModifiedLedgerSeq !== undefined ? { lastModifiedLedgerSeq } : {}),
    ...(remainingLedgers !== undefined ? { remainingLedgers } : {}),
    ...(latestLedger !== undefined ? { latestLedger } : {}),
  };
}

async function queryContractDataEntry(params: GetContractStorageParams): Promise<{
  entry?: rpc.Api.LedgerEntryResult | undefined;
  latestLedger?: number | undefined;
}> {
  try {
    validateContractId(params.contractId);
    const durability = resolveDurability(params.durability);
    const key = toStorageKey(params.key);
    const contract = new Address(params.contractId).toScAddress();
    const ledgerKey = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({ contract, key, durability }),
    );
    const server = params.server ?? createSorobanServer(params.network, params.rpcUrl);
    const response = await server.getLedgerEntries(ledgerKey);
    return {
      entry: response.entries?.[0],
      latestLedger: response.latestLedger,
    };
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * Reads a single contract data entry (persistent or temporary) directly from
 * Soroban RPC without simulation, decoding its value and TTL metadata.
 */
export async function getContractStorage<T = unknown>(
  params: GetContractStorageParams,
): Promise<ContractStorageResult<T>> {
  try {
    const { entry, latestLedger } = await queryContractDataEntry(params);
    if (!entry || !entry.val) {
      return { exists: false };
    }
    const data = entry.val;
    if (data.type !== 'contractData') {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Ledger entry is not contract data.',
      );
    }
    const rawVal = data.contractData.val;
    return {
      exists: true,
      value: scValToJs<T>(rawVal),
      rawVal,
      ...buildMetadata(entry, latestLedger),
    };
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * Reads and decodes a contract instance entry, including its executable type
 * and storage map, with TTL metadata.
 */
export async function getContractInstance(
  params: GetContractInstanceParams,
): Promise<ContractStorageResult<ContractInstanceValue>> {
  try {
    const { entry, latestLedger } = await queryContractDataEntry({
      ...params,
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: 'persistent',
    });
    if (!entry || !entry.val) {
      return { exists: false };
    }
    const data = entry.val;
    if (data.type !== 'contractData') {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Ledger entry is not contract data.',
      );
    }
    const rawVal = data.contractData.val;
    if (rawVal.type !== 'scvContractInstance') {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Contract instance entry does not contain a contract instance value.',
      );
    }
    const instance = rawVal.instance;
    const executableXdr = instance.executable;
    let executable: ContractExecutableInfo;
    if (executableXdr.type === 'contractExecutableWasm') {
      executable = { type: 'wasm', wasmHash: hashToHex(executableXdr.wasmHash) };
    } else if (executableXdr.type === 'contractExecutableStellarAsset') {
      executable = { type: 'stellarAsset' };
    } else {
      executable = { type: executableXdr.type };
    }

    const storage = new Map<unknown, unknown>();
    for (const mapEntry of instance.storage ?? []) {
      storage.set(scValToJs(mapEntry.key), scValToJs(mapEntry.val));
    }

    return {
      exists: true,
      value: { executable, storage },
      rawVal,
      ...buildMetadata(entry, latestLedger),
    };
  } catch (error) {
    throw mapStellarError(error);
  }
}
