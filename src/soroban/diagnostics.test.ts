import { describe, it, expect } from 'vitest';
import { Address, xdr } from '@stellar/stellar-sdk';
import { decodeContractEventsFromMeta, decodeDiagnosticEvents } from './diagnostics';
import { StellarKitError } from '../errors';

const contractAddress = Address.contract(Buffer.alloc(32, 5));
const contractId = contractAddress.toString();
const rawContractId = (contractAddress.toScAddress() as xdr.ScAddressContract).contractId;

function makeContractEvent(
  topics: xdr.ScVal[],
  data: xdr.ScVal,
  type: xdr.ContractEventType = xdr.ContractEventType.contract,
  id: xdr.ContractId | null = rawContractId,
): xdr.ContractEvent {
  return new xdr.ContractEvent({
    ext: xdr.ExtensionPoint.v0(),
    contractId: id,
    type,
    body: xdr.ContractEventBody.v0(new xdr.ContractEventV0({ topics, data })),
  });
}

function buildV4Meta(
  events: xdr.ContractEvent[],
  diagnostics: xdr.DiagnosticEvent[],
): xdr.TransactionMeta {
  return xdr.TransactionMeta.v4(
    new xdr.TransactionMetaV4({
      ext: xdr.ExtensionPoint.v0(),
      txChangesBefore: [],
      operations: [],
      txChangesAfter: [],
      sorobanMeta: null,
      events: events.map(
        (event) =>
          new xdr.TransactionEvent({
            stage: xdr.TransactionEventStage.transactionEventStageBeforeAllTxs,
            event,
          }),
      ),
      diagnosticEvents: diagnostics,
    }),
  );
}

describe('decodeDiagnosticEvents', () => {
  it('decodes v4 contract and diagnostic events from base64 XDR', () => {
    const contractEvent = makeContractEvent(
      [xdr.ScVal.scvSymbol('transfer')],
      xdr.ScVal.scvU64(42n),
    );
    const systemEvent = makeContractEvent(
      [xdr.ScVal.scvSymbol('fn_call')],
      xdr.ScVal.scvVoid(),
      xdr.ContractEventType.diagnostic,
      null,
    );
    const meta = buildV4Meta(
      [contractEvent],
      [
        new xdr.DiagnosticEvent({ inSuccessfulContractCall: true, event: contractEvent }),
        new xdr.DiagnosticEvent({ inSuccessfulContractCall: true, event: systemEvent }),
      ],
    );
    const events = decodeDiagnosticEvents(meta.toXdr('base64'));
    expect(events.length).toBeGreaterThanOrEqual(2);
    const contract = events.find((event) => event.type === 'contract');
    expect(contract?.contractId).toBe(contractId);
    expect(contract?.topics).toEqual(['transfer']);
    expect(contract?.value).toBe(42n);
    expect(contract?.inSuccessfulContractCall).toBe(true);
    expect(contract?.isContractEvent).toBe(true);
    const diagnostic = events.find((event) => event.type === 'diagnostic');
    expect(diagnostic?.isContractEvent).toBe(false);
    expect(diagnostic?.contractId).toBeUndefined();
  });

  it('decodes v3 soroban meta events and diagnostics', () => {
    const contractEvent = makeContractEvent([xdr.ScVal.scvSymbol('mint')], xdr.ScVal.scvU32(7));
    const sorobanMeta = new xdr.SorobanTransactionMeta({
      ext: xdr.SorobanTransactionMetaExt.v0(),
      events: [contractEvent],
      returnValue: xdr.ScVal.scvVoid(),
      diagnosticEvents: [
        new xdr.DiagnosticEvent({ inSuccessfulContractCall: false, event: contractEvent }),
      ],
    });
    const meta = xdr.TransactionMeta.v3(
      new xdr.TransactionMetaV3({
        ext: xdr.ExtensionPoint.v0(),
        txChangesBefore: [],
        operations: [],
        txChangesAfter: [],
        sorobanMeta,
      }),
    );
    const events = decodeDiagnosticEvents(meta);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe('contract');
    expect(events[0]?.topics).toEqual(['mint']);
    expect(events[0]?.value).toBe(7);
    expect(events[0]?.inSuccessfulContractCall).toBe(false);
  });

  it('returns an empty array for classic transaction meta', () => {
    const meta = xdr.TransactionMeta.operations([]);
    expect(decodeDiagnosticEvents(meta)).toEqual([]);
    expect(decodeContractEventsFromMeta(meta)).toEqual([]);
  });

  it('maps malformed XDR to StellarKitError', () => {
    expect(() => decodeDiagnosticEvents('%%%not-xdr%%%')).toThrow(StellarKitError);
    expect(() => decodeContractEventsFromMeta('%%%not-xdr%%%')).toThrow(StellarKitError);
  });
});

describe('decodeContractEventsFromMeta', () => {
  it('returns only contract events with a contract ID', () => {
    const contractEvent = makeContractEvent(
      [xdr.ScVal.scvSymbol('approve')],
      xdr.ScVal.scvBool(true),
    );
    const diagOnly = makeContractEvent(
      [xdr.ScVal.scvSymbol('fn_return')],
      xdr.ScVal.scvVoid(),
      xdr.ContractEventType.diagnostic,
      null,
    );
    const meta = buildV4Meta(
      [contractEvent],
      [new xdr.DiagnosticEvent({ inSuccessfulContractCall: true, event: diagOnly })],
    );
    const events = decodeContractEventsFromMeta(meta.toXdr('base64'));
    expect(events).toHaveLength(1);
    expect(events[0]?.contractId).toBe(contractId);
    expect(events[0]?.type).toBe('contract');
    expect(events[0]?.topics).toEqual(['approve']);
    expect(events[0]?.value).toBe(true);
    expect(() => JSON.stringify(events)).not.toThrow();
  });
});
