import { describe, it, expect, vi } from 'vitest';
import type { Horizon, Transaction } from '@stellar/stellar-sdk';
import { submitClassicTxWithRetry } from './submit';
import { StellarErrorCode, StellarKitError } from '../errors/mapper';

function createMockTransaction(hashHex = 'ab'.repeat(32)): Transaction {
  return {
    hash: () => Buffer.from(hashHex, 'hex'),
  } as unknown as Transaction;
}

describe('submitClassicTxWithRetry', () => {
  it('returns typed result immediately on successful submission', async () => {
    const txHash = '11'.repeat(32);
    const mockServer = {
      submitTransaction: vi.fn().mockResolvedValue({
        hash: txHash,
        ledger: 42000,
        successful: true,
        envelope_xdr: 'env-xdr',
        result_xdr: 'res-xdr',
        result_meta_xdr: 'meta-xdr',
      }),
      transactions: vi.fn(),
    } as unknown as Horizon.Server;

    const result = await submitClassicTxWithRetry({
      transaction: createMockTransaction(txHash),
      network: 'testnet',
      server: mockServer,
    });

    expect(result).toEqual({
      hash: txHash,
      ledger: 42000,
      successful: true,
      envelopeXdr: 'env-xdr',
      resultXdr: 'res-xdr',
      resultMetaXdr: 'meta-xdr',
    });
    expect(mockServer.transactions).not.toHaveBeenCalled();
  });

  it('recovers cleanly from HTTP 504 timeout by polling until confirmed', async () => {
    const txHash = '22'.repeat(32);
    const pollCall = vi
      .fn()
      .mockRejectedValueOnce({ response: { status: 404 } })
      .mockResolvedValueOnce({
        hash: txHash,
        ledger_attr: 55000,
        successful: true,
        envelope_xdr: 'env-2',
        result_xdr: 'res-2',
        result_meta_xdr: 'meta-2',
      });

    const mockServer = {
      submitTransaction: vi.fn().mockRejectedValue({
        response: { status: 504, data: { status: 504, title: 'Timeout' } },
      }),
      transactions: () => ({
        transaction: (hash: string) => {
          expect(hash).toBe(txHash);
          return { call: pollCall };
        },
      }),
    } as unknown as Horizon.Server;

    const result = await submitClassicTxWithRetry({
      transaction: createMockTransaction(txHash),
      network: 'testnet',
      server: mockServer,
      pollIntervalMs: 1,
      maxPollAttempts: 3,
    });

    expect(pollCall).toHaveBeenCalledTimes(2);
    expect(result).toEqual({
      hash: txHash,
      ledger: 55000,
      successful: true,
      envelopeXdr: 'env-2',
      resultXdr: 'res-2',
      resultMetaXdr: 'meta-2',
    });
  });

  it('immediately throws mapped StellarKitError without retrying on definitive 400 rejections', async () => {
    const mockTransactions = vi.fn();
    const mockServer = {
      submitTransaction: vi.fn().mockRejectedValue({
        response: {
          status: 400,
          data: {
            status: 400,
            extras: {
              result_codes: {
                transaction: 'tx_bad_auth',
              },
            },
          },
        },
      }),
      transactions: mockTransactions,
    } as unknown as Horizon.Server;

    await expect(
      submitClassicTxWithRetry({
        transaction: createMockTransaction(),
        network: 'testnet',
        server: mockServer,
        pollIntervalMs: 1,
        maxPollAttempts: 5,
      }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.BAD_AUTH,
      isRetryable: false,
      resultCodes: { transaction: 'tx_bad_auth' },
    });

    expect(mockTransactions).not.toHaveBeenCalled();
  });

  it('honors AbortSignal cancellation cleanly', async () => {
    const controller = new AbortController();
    controller.abort();

    const mockServer = {
      submitTransaction: vi.fn(),
      transactions: vi.fn(),
    } as unknown as Horizon.Server;

    await expect(
      submitClassicTxWithRetry({
        transaction: createMockTransaction(),
        network: 'testnet',
        server: mockServer,
        signal: controller.signal,
      }),
    ).rejects.toThrow(StellarKitError);

    expect(mockServer.submitTransaction).not.toHaveBeenCalled();
  });

  it('throws mapped StellarKitError when maxPollAttempts expires after 504', async () => {
    const pollCall = vi.fn().mockRejectedValue({ response: { status: 404 } });
    const mockServer = {
      submitTransaction: vi.fn().mockRejectedValue({
        response: { status: 504, data: { status: 504, title: 'Gateway Timeout' } },
      }),
      transactions: () => ({
        transaction: () => ({ call: pollCall }),
      }),
    } as unknown as Horizon.Server;

    await expect(
      submitClassicTxWithRetry({
        transaction: createMockTransaction(),
        network: 'testnet',
        server: mockServer,
        pollIntervalMs: 1,
        maxPollAttempts: 2,
      }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.NETWORK_TIMEOUT,
      isRetryable: true,
    });

    expect(pollCall).toHaveBeenCalledTimes(2);
  });
});
