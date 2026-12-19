import { StrKey, scValToNative, xdr } from '@stellar/stellar-sdk';
import { mapStellarError } from '../errors';

/** Event category decoded from a transaction meta payload. */
export type DiagnosticEventType = 'contract' | 'system' | 'diagnostic';

/** A single decoded event from `resultMetaXdr`. */
export interface DecodedDiagnosticEvent {
  /** Event type: contract, system, or diagnostic. */
  type: DiagnosticEventType;
  /** Contract ID (C...) for contract-scoped events, or `undefined` for system events. */
  contractId?: string;
  /** Decoded topic values. */
  topics: unknown[];
  /** Decoded event body value. */
  value: unknown;
  /** True when the event was emitted inside a successful contract call. */
  inSuccessfulContractCall: boolean;
  /** True when the event type is `contract`. */
  isContractEvent: boolean;
}

/** A decoded contract event (a `DecodedDiagnosticEvent` with `type === 'contract'`). */
export interface DecodedMetaContractEvent extends DecodedDiagnosticEvent {
  type: 'contract';
  contractId: string;
}

export type TransactionMetaInput = string | Uint8Array | xdr.TransactionMeta;

function parseTransactionMeta(input: TransactionMetaInput): xdr.TransactionMeta {
  try {
    if (typeof input === 'string') {
      return xdr.TransactionMeta.fromXdr(input, 'base64');
    }
    if (input instanceof Uint8Array) {
      return xdr.TransactionMeta.fromXdr(input);
    }
    if (!xdr.TransactionMeta.is(input)) {
      throw new Error('Expected an xdr.TransactionMeta instance or base64 XDR string.');
    }
    return input;
  } catch (error) {
    throw mapStellarError(error);
  }
}

function contractIdToString(contractId: xdr.ContractId | null): string | undefined {
  if (!contractId) {
    return undefined;
  }
  try {
    return StrKey.encodeContract(Buffer.from(contractId.value));
  } catch {
    return undefined;
  }
}

function normalizeType(type: xdr.ContractEventType): DiagnosticEventType {
  const name = type.name;
  if (name === 'contract') {
    return 'contract';
  }
  if (name === 'diagnostic') {
    return 'diagnostic';
  }
  return 'system';
}

function decodeEvent(
  event: xdr.ContractEvent,
  inSuccessfulContractCall: boolean,
): DecodedDiagnosticEvent {
  try {
    const body = event.body;
    const bodyValue = body.value ?? body.v0;
    const topics = (bodyValue?.topics ?? []).map((topic) => scValToNative(topic));
    const value = bodyValue ? scValToNative(bodyValue.data) : undefined;
    const type = normalizeType(event.type);
    const contractId = contractIdToString(event.contractId);
    const decoded: DecodedDiagnosticEvent = {
      type,
      topics,
      value,
      inSuccessfulContractCall,
      isContractEvent: type === 'contract',
    };
    if (contractId !== undefined) {
      decoded.contractId = contractId;
    }
    return decoded;
  } catch (error) {
    throw mapStellarError(error);
  }
}

function eventKey(event: xdr.ContractEvent): string {
  try {
    return event.toXdr('base64');
  } catch {
    return '';
  }
}

function collectRawEvents(meta: xdr.TransactionMeta): {
  diagnostics: Array<{ event: xdr.ContractEvent; inSuccessfulContractCall: boolean }>;
  events: Array<{ event: xdr.ContractEvent; inSuccessfulContractCall: boolean }>;
} {
  if (meta.type === 'v3') {
    const sorobanMeta = meta.v3.sorobanMeta;
    if (!sorobanMeta) {
      return { diagnostics: [], events: [] };
    }
    return {
      diagnostics: (sorobanMeta.diagnosticEvents ?? []).map((entry) => ({
        event: entry.event,
        inSuccessfulContractCall: entry.inSuccessfulContractCall,
      })),
      events: (sorobanMeta.events ?? []).map((event) => ({
        event,
        inSuccessfulContractCall: true,
      })),
    };
  }
  if (meta.type === 'v4') {
    return {
      diagnostics: (meta.v4.diagnosticEvents ?? []).map((entry) => ({
        event: entry.event,
        inSuccessfulContractCall: entry.inSuccessfulContractCall,
      })),
      events: (meta.v4.events ?? []).map((entry) => ({
        event: entry.event,
        inSuccessfulContractCall: true,
      })),
    };
  }
  return { diagnostics: [], events: [] };
}

/**
 * Decodes diagnostic events (including contract events) from a transaction's
 * `resultMetaXdr` (TransactionMeta v3/v4). Classic envelopes return an empty array.
 */
export function decodeDiagnosticEvents(
  resultMetaXdr: TransactionMetaInput,
): DecodedDiagnosticEvent[] {
  const meta = parseTransactionMeta(resultMetaXdr);
  const { diagnostics, events } = collectRawEvents(meta);
  const decoded: DecodedDiagnosticEvent[] = [];
  const seen = new Set<string>();

  for (const entry of diagnostics) {
    const key = eventKey(entry.event);
    if (key) {
      seen.add(key);
    }
    decoded.push(decodeEvent(entry.event, entry.inSuccessfulContractCall));
  }

  for (const entry of events) {
    const key = eventKey(entry.event);
    if (key && seen.has(key)) {
      continue;
    }
    decoded.push(decodeEvent(entry.event, entry.inSuccessfulContractCall));
  }

  return decoded;
}

/**
 * Decodes only emitted contract events (type `contract`) from `resultMetaXdr`.
 * Classic envelopes return an empty array.
 */
export function decodeContractEventsFromMeta(
  resultMetaXdr: TransactionMetaInput,
): DecodedMetaContractEvent[] {
  const meta = parseTransactionMeta(resultMetaXdr);
  const { events, diagnostics } = collectRawEvents(meta);
  const decoded: DecodedMetaContractEvent[] = [];
  const seen = new Set<string>();

  const pushContractEvent = (event: xdr.ContractEvent, inSuccessfulContractCall: boolean): void => {
    const result = decodeEvent(event, inSuccessfulContractCall);
    if (result.type !== 'contract' || !result.contractId) {
      return;
    }
    const key = eventKey(event);
    if (key && seen.has(key)) {
      return;
    }
    if (key) {
      seen.add(key);
    }
    decoded.push({ ...result, type: 'contract', contractId: result.contractId });
  };

  for (const entry of events) {
    pushContractEvent(entry.event, entry.inSuccessfulContractCall);
  }
  if (decoded.length === 0) {
    for (const entry of diagnostics) {
      pushContractEvent(entry.event, entry.inSuccessfulContractCall);
    }
  }

  return decoded;
}
