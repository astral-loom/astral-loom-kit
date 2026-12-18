import { rpc } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';

export interface EstimateSorobanResourcesOptions {
  /** Safety buffer in basis points. Defaults to 1000 (+10%). */
  feeBufferBps?: number;
}

export interface SorobanResourceEstimate {
  minResourceFee: string;
  recommendedFee: string;
  feeBufferBps: number;
  footprint: {
    readOnly: number;
    readWrite: number;
    total: number;
  };
  instructions: number;
  diskReadBytes: number;
  writeBytes: number;
  resources: {
    instructions: number;
    diskReadBytes: number;
    writeBytes: number;
  };
  restoreRequired: boolean;
  restorePreamble?: {
    minResourceFee: string;
    recommendedFee: string;
  };
}

export type SorobanSimulationResponse =
  rpc.Api.SimulateTransactionSuccessResponse | rpc.Api.SimulateTransactionRestoreResponse;

interface ResourceData {
  readOnly: unknown;
  readWrite: unknown;
  instructions: unknown;
  diskReadBytes: unknown;
  writeBytes: unknown;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function toCount(value: unknown): number {
  if (typeof value === 'bigint') {
    return Number(value);
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : 0;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return 0;
}

function lengthOf(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

function extractResourceData(transactionData: unknown): ResourceData {
  if (!transactionData) {
    return {
      readOnly: [],
      readWrite: [],
      instructions: 0,
      diskReadBytes: 0,
      writeBytes: 0,
    };
  }
  let data: unknown = transactionData;
  const builder = asRecord(transactionData);
  if (builder && typeof builder.build === 'function') {
    data = (builder.build as () => unknown).call(transactionData);
  }
  const dataRecord = asRecord(data) ?? {};
  const resources = asRecord(dataRecord.resources) ?? dataRecord;
  const footprint = asRecord(resources.footprint) ?? asRecord(dataRecord.footprint) ?? {};
  return {
    readOnly: footprint.readOnly,
    readWrite: footprint.readWrite,
    instructions: resources.instructions ?? 0,
    diskReadBytes: resources.diskReadBytes ?? 0,
    writeBytes: resources.writeBytes ?? 0,
  };
}

function parseStroops(value: unknown, label: string): bigint {
  if (value === undefined || value === null || value === '') {
    return 0n;
  }
  if (typeof value === 'bigint') {
    if (value < 0n) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, `${label} must be non-negative.`);
    }
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        `${label} must be a non-negative integer.`,
      );
    }
    return BigInt(value);
  }
  if (typeof value !== 'string' || !/^\d+$/.test(value.trim())) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${label} must be a non-negative integer string.`,
    );
  }
  return BigInt(value.trim());
}

function applyBuffer(fee: bigint, feeBufferBps: number): string {
  const denominator = 10000n;
  const numerator = fee * (denominator + BigInt(feeBufferBps));
  return ((numerator + denominator - 1n) / denominator).toString();
}

/**
 * Extracts Soroban CPU, memory, footprint and fee details from a simulation
 * response and computes a buffered recommended fee using exact BigInt math.
 */
export function estimateSorobanResources(
  simulation: SorobanSimulationResponse,
  options: EstimateSorobanResourcesOptions = {},
): SorobanResourceEstimate {
  try {
    const record = asRecord(simulation);
    if (!record) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'simulation must be a simulateTransaction response object.',
      );
    }
    if (typeof record.error === 'string' && record.error) {
      throw mapStellarError(record);
    }

    const feeBufferBps = options.feeBufferBps ?? 1000;
    if (!Number.isInteger(feeBufferBps) || feeBufferBps < 0) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'feeBufferBps must be a non-negative integer.',
      );
    }

    const minResourceFee = parseStroops(record.minResourceFee, 'minResourceFee');
    const extracted = extractResourceData(record.transactionData);
    const readOnly = lengthOf(extracted.readOnly);
    const readWrite = lengthOf(extracted.readWrite);
    const instructions = toCount(extracted.instructions);
    const diskReadBytes = toCount(extracted.diskReadBytes);
    const writeBytes = toCount(extracted.writeBytes);

    const restorePreambleRecord = asRecord(record.restorePreamble);
    const restoreRequired = restorePreambleRecord !== null;
    let restorePreamble: SorobanResourceEstimate['restorePreamble'];
    if (restorePreambleRecord) {
      const restoreFee = parseStroops(
        restorePreambleRecord.minResourceFee,
        'restorePreamble.minResourceFee',
      );
      restorePreamble = {
        minResourceFee: restoreFee.toString(),
        recommendedFee: applyBuffer(restoreFee, feeBufferBps),
      };
    }

    return {
      minResourceFee: minResourceFee.toString(),
      recommendedFee: applyBuffer(minResourceFee, feeBufferBps),
      feeBufferBps,
      footprint: {
        readOnly,
        readWrite,
        total: readOnly + readWrite,
      },
      instructions,
      diskReadBytes,
      writeBytes,
      resources: {
        instructions,
        diskReadBytes,
        writeBytes,
      },
      restoreRequired,
      ...(restorePreamble ? { restorePreamble } : {}),
    };
  } catch (error) {
    throw mapStellarError(error);
  }
}
