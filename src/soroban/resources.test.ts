import { describe, it, expect } from 'vitest';
import { Keypair, SorobanDataBuilder, xdr } from '@stellar/stellar-sdk';
import { estimateSorobanResources } from './resources';
import { StellarErrorCode, StellarKitError } from '../errors';

function makeData(readOnlyCount: number, readWriteCount: number) {
  const key = () =>
    xdr.LedgerKey.account(
      new xdr.LedgerKeyAccount({
        accountId: xdr.AccountId.publicKeyTypeEd25519(Keypair.random().rawPublicKey()),
      }),
    );
  return new SorobanDataBuilder()
    .setResources(123456, 4096, 2048)
    .setReadOnly(Array.from({ length: readOnlyCount }, key))
    .setReadWrite(Array.from({ length: readWriteCount }, key))
    .build();
}

describe('estimateSorobanResources', () => {
  it('extracts footprint and resources and buffers fees with exact BigInt math', () => {
    const simulation = {
      minResourceFee: '1000000000000000001',
      transactionData: new SorobanDataBuilder(makeData(2, 3)),
    };
    const estimate = estimateSorobanResources(simulation as never, { feeBufferBps: 1000 });
    expect(estimate.minResourceFee).toBe('1000000000000000001');
    expect(estimate.recommendedFee).toBe('1100000000000000002');
    expect(estimate.feeBufferBps).toBe(1000);
    expect(estimate.footprint).toEqual({ readOnly: 2, readWrite: 3, total: 5 });
    expect(estimate.instructions).toBe(123456);
    expect(estimate.diskReadBytes).toBe(4096);
    expect(estimate.writeBytes).toBe(2048);
    expect(estimate.resources).toEqual({
      instructions: 123456,
      diskReadBytes: 4096,
      writeBytes: 2048,
    });
    expect(estimate.restoreRequired).toBe(false);
  });

  it('handles restore responses and missing optional fields gracefully', () => {
    const estimate = estimateSorobanResources(
      {
        minResourceFee: '1000',
        transactionData: undefined,
        restorePreamble: { minResourceFee: '2500', transactionData: undefined },
      } as never,
      { feeBufferBps: 500 },
    );
    expect(estimate.restoreRequired).toBe(true);
    expect(estimate.footprint).toEqual({ readOnly: 0, readWrite: 0, total: 0 });
    expect(estimate.recommendedFee).toBe('1050');
    expect(estimate.restorePreamble).toEqual({
      minResourceFee: '2500',
      recommendedFee: '2625',
    });
  });

  it('throws StellarKitError on invalid simulation or invalid buffer', () => {
    expect(() => estimateSorobanResources(null as never)).toThrow(StellarKitError);
    expect(() =>
      estimateSorobanResources({ minResourceFee: '1000', transactionData: undefined } as never, {
        feeBufferBps: -1,
      }),
    ).toThrow(StellarKitError);
    try {
      estimateSorobanResources({ error: 'simulation failed' } as never);
    } catch (error) {
      expect((error as StellarKitError).code).toBe(StellarErrorCode.SIMULATION_FAILED);
    }
  });
});
