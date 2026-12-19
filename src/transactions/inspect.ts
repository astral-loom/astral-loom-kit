import {
  FeeBumpTransaction,
  Memo,
  Networks,
  Transaction,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { NetworkName, getNetwork } from '../network';

export interface InspectedSignature {
  hint: string;
  signatureBase64: string;
}

export interface InspectedMemo {
  type: string;
  value: string | null;
}

export interface InspectedPreconditions {
  timeBounds: { minTime: string; maxTime: string } | null;
  ledgerBounds: { minLedger: number; maxLedger: number } | null;
  minAccountSequence: string | null;
  minAccountSequenceAge: number | null;
  minAccountSequenceLedgerGap: number | null;
  extraSigners: string[];
}

export interface InspectedOperation {
  type: string;
  source?: string;
  details: Record<string, unknown>;
}

export interface InspectedSorobanResources {
  footprint: {
    readOnly: number;
    readWrite: number;
    total: number;
  };
  instructions: number;
  diskReadBytes: number;
  writeBytes: number;
  resourceFee: string;
}

export interface InspectedTransaction {
  envelopeType: 'v0' | 'v1' | 'fee_bump';
  hash?: string;
  source: string;
  sequence: string;
  fee: string;
  memo: InspectedMemo;
  preconditions: InspectedPreconditions;
  signatures: InspectedSignature[];
  operations: InspectedOperation[];
  soroban: InspectedSorobanResources | null;
  feeBump?: {
    feeSource: string;
    fee: string;
    signatures: InspectedSignature[];
    innerTransaction: InspectedTransaction;
  };
}

/**
 * Recursively normalizes values so BigInt and binary fields are JSON-safe.
 */
function sanitizeForJson(value: unknown): unknown {
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (value instanceof Uint8Array) {
    return Buffer.from(value).toString('hex');
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeForJson);
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined && typeof v !== 'function') {
        out[k] = sanitizeForJson(v);
      }
    }
    return out;
  }
  return value;
}

function extractSignatures(signatures: readonly xdr.DecoratedSignature[]): InspectedSignature[] {
  return signatures.map((sig) => {
    const hint = Buffer.from(sig.hint.toXDR()).toString('hex');
    const rawSigXdr = Buffer.from(sig.signature.toXDR());
    // DecoratedSignature.signature is XDR varopaque (4-byte length prefix + signature bytes)
    const sigBytes = rawSigXdr.length > 4 ? rawSigXdr.subarray(4) : rawSigXdr;
    return {
      hint,
      signatureBase64: sigBytes.toString('base64'),
    };
  });
}

function extractMemo(memo: Memo): InspectedMemo {
  if (!memo || memo.type === 'none') {
    return { type: 'none', value: null };
  }
  const rawValue = memo.value;
  if (rawValue === null || rawValue === undefined) {
    return { type: memo.type, value: null };
  }
  if (rawValue instanceof Uint8Array) {
    if (memo.type === 'text') {
      return { type: memo.type, value: Buffer.from(rawValue).toString('utf8') };
    }
    return { type: memo.type, value: Buffer.from(rawValue).toString('hex') };
  }
  return { type: memo.type, value: String(rawValue) };
}

function extractPreconditions(tx: Transaction): InspectedPreconditions {
  const tb = tx.timeBounds;
  const lb = tx.ledgerBounds;
  return {
    timeBounds: tb ? { minTime: String(tb.minTime), maxTime: String(tb.maxTime) } : null,
    ledgerBounds: lb ? { minLedger: Number(lb.minLedger), maxLedger: Number(lb.maxLedger) } : null,
    minAccountSequence: tx.minAccountSequence ? String(tx.minAccountSequence) : null,
    minAccountSequenceAge:
      tx.minAccountSequenceAge !== undefined && tx.minAccountSequenceAge !== null
        ? Number(tx.minAccountSequenceAge)
        : null,
    minAccountSequenceLedgerGap:
      tx.minAccountSequenceLedgerGap !== undefined && tx.minAccountSequenceLedgerGap !== null
        ? Number(tx.minAccountSequenceLedgerGap)
        : null,
    extraSigners: Array.isArray(tx.extraSigners)
      ? tx.extraSigners.map((signer) => Buffer.from(signer.toXDR()).toString('hex'))
      : [],
  };
}

function extractOperations(tx: Transaction): InspectedOperation[] {
  return tx.operations.map((op) => {
    const record = op as unknown as Record<string, unknown>;
    const type = typeof record.type === 'string' ? record.type : 'unknown';
    const source = typeof record.source === 'string' ? record.source : undefined;
    const details: Record<string, unknown> = {};

    for (const [key, val] of Object.entries(record)) {
      if (key === 'type' || key === 'source' || val === undefined) {
        continue;
      }
      details[key] = sanitizeForJson(val);
    }

    return source ? { type, source, details } : { type, details };
  });
}

function extractSorobanResources(
  envelope: xdr.TransactionEnvelope,
): InspectedSorobanResources | null {
  let txExt: xdr.TransactionExt | null = null;
  if (envelope.type === 'envelopeTypeTx') {
    txExt = envelope.v1.tx.ext;
  } else if (envelope.type === 'envelopeTypeTxFeeBump') {
    const inner = envelope.feeBump.tx.innerTx;
    if (inner.type === 'envelopeTypeTx') {
      txExt = inner.v1.tx.ext;
    }
  }

  if (!txExt || txExt.type !== 'sorobanData') {
    return null;
  }

  const data = txExt.sorobanData;
  const footprint = data.resources.footprint;
  const readOnly = footprint.readOnly.length;
  const readWrite = footprint.readWrite.length;

  return {
    footprint: {
      readOnly,
      readWrite,
      total: readOnly + readWrite,
    },
    instructions: Number(data.resources.instructions),
    diskReadBytes: Number(data.resources.diskReadBytes),
    writeBytes: Number(data.resources.writeBytes),
    resourceFee: String(data.resourceFee),
  };
}

function buildInspectedStandardTx(
  tx: Transaction,
  envelope: xdr.TransactionEnvelope,
  envelopeType: 'v0' | 'v1',
  includeHash: boolean,
): InspectedTransaction {
  return {
    envelopeType,
    ...(includeHash ? { hash: Buffer.from(tx.hash()).toString('hex') } : {}),
    source: tx.source,
    sequence: String(tx.sequence),
    fee: String(tx.fee),
    memo: extractMemo(tx.memo),
    preconditions: extractPreconditions(tx),
    signatures: extractSignatures(tx.signatures),
    operations: extractOperations(tx),
    soroban: extractSorobanResources(envelope),
  };
}

/**
 * Decodes any base64-encoded Stellar `TransactionEnvelope` XDR string (v0, v1,
 * fee-bump, classic, or Soroban) into a clean, JSON-safe typed summary.
 * Pass `network` to compute the network-specific transaction hash.
 */
export function inspectTransactionXdr(
  xdrString: string,
  network?: NetworkName,
): InspectedTransaction {
  try {
    if (typeof xdrString !== 'string' || !xdrString.trim()) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Transaction XDR must be a non-empty base64 string.',
      );
    }

    const trimmed = xdrString.trim();
    const passphrase = network ? getNetwork(network).networkPassphrase : Networks.PUBLIC;
    const includeHash = Boolean(network);

    let envelope: xdr.TransactionEnvelope;
    let decoded: Transaction | FeeBumpTransaction;
    try {
      envelope = xdr.TransactionEnvelope.fromXDR(trimmed, 'base64');
      decoded = TransactionBuilder.fromXDR(trimmed, passphrase);
    } catch (error) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Transaction XDR could not be decoded.',
        error,
      );
    }

    if (decoded instanceof FeeBumpTransaction) {
      const innerSummary = buildInspectedStandardTx(
        decoded.innerTransaction,
        envelope,
        'v1',
        includeHash,
      );
      const feeBumpSignatures = extractSignatures(decoded.signatures);

      return {
        envelopeType: 'fee_bump',
        ...(includeHash ? { hash: Buffer.from(decoded.hash()).toString('hex') } : {}),
        source: innerSummary.source,
        sequence: innerSummary.sequence,
        fee: String(decoded.fee),
        memo: innerSummary.memo,
        preconditions: innerSummary.preconditions,
        signatures: feeBumpSignatures,
        operations: innerSummary.operations,
        soroban: innerSummary.soroban,
        feeBump: {
          feeSource: decoded.feeSource,
          fee: String(decoded.fee),
          signatures: feeBumpSignatures,
          innerTransaction: innerSummary,
        },
      };
    }

    const envType: 'v0' | 'v1' = envelope.type === 'envelopeTypeTxV0' ? 'v0' : 'v1';
    return buildInspectedStandardTx(decoded, envelope, envType, includeHash);
  } catch (error) {
    throw mapStellarError(error);
  }
}
