import { describe, it, expect, vi } from 'vitest';
import { Horizon, type Transaction } from '@stellar/stellar-sdk';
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

  it('fills defaults when Horizon omits optional transaction fields', async () => {
    const txHash = '33'.repeat(32);
    const mockServer = {
      submitTransaction: vi.fn().mockResolvedValue({}),
      transactions: vi.fn(),
    } as unknown as Horizon.Server;

    const result = await submitClassicTxWithRetry({
      transaction: createMockTransaction(txHash),
      network: 'testnet',
      server: mockServer,
    });

    expect(result).toEqual({
      hash: txHash,
      ledger: 0,
      successful: true,
      envelopeXdr: '',
      resultXdr: '',
      resultMetaXdr: '',
    });
  });

  it('creates a Horizon server from network options when no server is supplied', async () => {
    const txHash = '44'.repeat(32);
    const submitSpy = vi.spyOn(Horizon.Server.prototype, 'submitTransaction').mockResolvedValue({
      hash: txHash,
      ledger: 77,
      successful: true,
      envelope_xdr: 'env',
      result_xdr: 'res',
      result_meta_xdr: 'meta',
    } as never);

    try {
      const result = await submitClassicTxWithRetry({
        transaction: createMockTransaction(txHash),
        network: 'testnet',
        horizonUrl: 'https://horizon.example.com',
      });
      expect(result.hash).toBe(txHash);
      expect(submitSpy).toHaveBeenCalledTimes(1);
    } finally {
      submitSpy.mockRestore();
    }
  });

  it('recovers from timeout error variants and response status 504', async () => {
    const recoverableErrors: unknown[] = [
      { code: 'ETIMEDOUT' },
      { code: 'econnaborted' },
      { code: 'ERR_NETWORK' },
      { message: 'Gateway Timeout' },
      { message: 'request timeout' },
      { message: 'HTTP 504' },
      { status: 504 },
      { response: { status: 504 } },
    ];

    for (const rejection of recoverableErrors) {
      const txHash = '55'.repeat(32);
      const pollCall = vi.fn().mockResolvedValue({
        hash: txHash,
        ledger: 12,
        successful: true,
        envelope_xdr: 'env',
        result_xdr: 'res',
        result_meta_xdr: 'meta',
      });
      const mockServer = {
        submitTransaction: vi.fn().mockRejectedValue(rejection),
        transactions: () => ({
          transaction: () => ({ call: pollCall }),
        }),
      } as unknown as Horizon.Server;

      const result = await submitClassicTxWithRetry({
        transaction: createMockTransaction(txHash),
        network: 'testnet',
        server: mockServer,
        pollIntervalMs: 0,
        maxPollAttempts: 2,
      });
      expect(result.hash).toBe(txHash);
      expect(pollCall).toHaveBeenCalledTimes(1);
    }
  });

  it('immediately rejects non-recoverable non-object and generic error shapes', async () => {
    const definitiveErrors: unknown[] = [
      'boom',
      null,
      { code: 123 },
      { message: 123 },
      { status: 400 },
      { response: { status: 400 } },
    ];

    for (const rejection of definitiveErrors) {
      const transactions = vi.fn();
      const mockServer = {
        submitTransaction: vi.fn().mockRejectedValue(rejection),
        transactions,
      } as unknown as Horizon.Server;

      await expect(
        submitClassicTxWithRetry({
          transaction: createMockTransaction(),
          network: 'testnet',
          server: mockServer,
        }),
      ).rejects.toBeInstanceOf(StellarKitError);
      expect(transactions).not.toHaveBeenCalled();
    }
  });

  it('uses the default abort reason when signal.reason is undefined', async () => {
    const fakeSignal = {
      aborted: true,
      reason: undefined,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as AbortSignal;
    const mockServer = {
      submitTransaction: vi.fn(),
      transactions: vi.fn(),
    } as unknown as Horizon.Server;

    await expect(
      submitClassicTxWithRetry({
        transaction: createMockTransaction(),
        network: 'testnet',
        server: mockServer,
        signal: fakeSignal,
      }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.UNKNOWN_ERROR,
      message: 'Transaction submission was aborted.',
      isRetryable: false,
    });
  });

  it('aborts when the signal fires after a 504 before polling starts', async () => {
    const controller = new AbortController();
    const mockServer = {
      submitTransaction: vi.fn().mockImplementation(async () => {
        controller.abort(new Error('cancelled after timeout'));
        throw { response: { status: 504 } };
      }),
      transactions: vi.fn(),
    } as unknown as Horizon.Server;

    await expect(
      submitClassicTxWithRetry({
        transaction: createMockTransaction(),
        network: 'testnet',
        server: mockServer,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.UNKNOWN_ERROR,
      message: 'Transaction submission was aborted.',
    });
    expect(mockServer.transactions).not.toHaveBeenCalled();
  });

  it('aborts while sleeping between poll attempts', async () => {
    const controller = new AbortController();
    const pollCall = vi.fn().mockRejectedValue({ response: { status: 404 } });
    const mockServer = {
      submitTransaction: vi.fn().mockRejectedValue({ response: { status: 504 } }),
      transactions: () => ({
        transaction: () => ({ call: pollCall }),
      }),
    } as unknown as Horizon.Server;

    const promise = submitClassicTxWithRetry({
      transaction: createMockTransaction(),
      network: 'testnet',
      server: mockServer,
      pollIntervalMs: 1000,
      maxPollAttempts: 3,
      signal: controller.signal,
    });

    await vi.waitFor(() => expect(pollCall).toHaveBeenCalledTimes(1));
    controller.abort(new Error('mid-sleep abort'));

    await expect(promise).rejects.toMatchObject({
      code: StellarErrorCode.UNKNOWN_ERROR,
      message: 'Transaction submission was aborted.',
    });
    expect(pollCall).toHaveBeenCalledTimes(1);
  });

  it('re-checks abort state immediately before polling', async () => {
    let checks = 0;
    const fakeSignal = {
      get aborted() {
        checks += 1;
        return checks >= 5;
      },
      reason: new Error('late abort'),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as AbortSignal;
    const pollCall = vi.fn().mockRejectedValue({ response: { status: 404 } });
    const mockServer = {
      submitTransaction: vi.fn().mockRejectedValue({ response: { status: 504 } }),
      transactions: () => ({
        transaction: () => ({ call: pollCall }),
      }),
    } as unknown as Horizon.Server;

    await expect(
      submitClassicTxWithRetry({
        transaction: createMockTransaction(),
        network: 'testnet',
        server: mockServer,
        pollIntervalMs: 0,
        maxPollAttempts: 3,
        signal: fakeSignal,
      }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.UNKNOWN_ERROR,
      message: 'Transaction submission was aborted.',
    });
    expect(pollCall).toHaveBeenCalledTimes(1);
  });

  it('maps definitive polling errors and recovers from transient poll timeouts', async () => {
    const txHash = '66'.repeat(32);
    const definitivePoll = vi.fn().mockRejectedValue({
      response: {
        status: 400,
        data: {
          status: 400,
          extras: { result_codes: { transaction: 'tx_bad_auth' } },
        },
      },
    });
    const definitiveServer = {
      submitTransaction: vi.fn().mockRejectedValue({ response: { status: 504 } }),
      transactions: () => ({
        transaction: () => ({ call: definitivePoll }),
      }),
    } as unknown as Horizon.Server;

    await expect(
      submitClassicTxWithRetry({
        transaction: createMockTransaction(txHash),
        network: 'testnet',
        server: definitiveServer,
        pollIntervalMs: 0,
        maxPollAttempts: 3,
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.BAD_AUTH });
    expect(definitivePoll).toHaveBeenCalledTimes(1);

    const transientPoll = vi
      .fn()
      .mockRejectedValueOnce({ response: { status: 504 } })
      .mockResolvedValueOnce({
        hash: txHash,
        ledger: 88,
        successful: true,
        envelope_xdr: 'env-3',
        result_xdr: 'res-3',
        result_meta_xdr: 'meta-3',
      });
    const transientServer = {
      submitTransaction: vi.fn().mockRejectedValue({ response: { status: 504 } }),
      transactions: () => ({
        transaction: () => ({ call: transientPoll }),
      }),
    } as unknown as Horizon.Server;

    const result = await submitClassicTxWithRetry({
      transaction: createMockTransaction(txHash),
      network: 'testnet',
      server: transientServer,
      pollIntervalMs: 0,
      maxPollAttempts: 3,
    });
    expect(result.hash).toBe(txHash);
    expect(transientPoll).toHaveBeenCalledTimes(2);
  });
});
