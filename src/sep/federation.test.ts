import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { resolveFederationAddress, reverseResolveFederation } from './federation';
import { clearStellarTomlCache } from './toml';
import { StellarErrorCode, StellarKitError } from '../errors';

describe('SEP-0002 federation resolver', () => {
  const validAccount = Keypair.random().publicKey();

  beforeEach(() => {
    clearStellarTomlCache();
  });

  it('resolves a forward federation address (user*domain.com) with optional memo', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url === 'https://stellar.org/.well-known/stellar.toml') {
        return new Response('FEDERATION_SERVER = "https://fed.stellar.org/federation"\n', {
          status: 200,
        });
      }
      if (url === 'https://fed.stellar.org/federation?q=alice*stellar.org&type=name') {
        return new Response(
          JSON.stringify({
            stellar_address: 'alice*stellar.org',
            account_id: validAccount,
            memo_type: 'id',
            memo: '42',
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const record = await resolveFederationAddress('alice*stellar.org', { fetchFn });
    expect(record).toEqual({
      accountId: validAccount,
      stellarAddress: 'alice*stellar.org',
      memoType: 'id',
      memo: '42',
    });
  });

  it('resolves a reverse federation lookup (G... public key)', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url === 'https://example.org/.well-known/stellar.toml') {
        return new Response('FEDERATION_SERVER = "https://fed.example.org/federation"\n', {
          status: 200,
        });
      }
      if (url === `https://fed.example.org/federation?q=${validAccount}&type=id`) {
        return new Response(
          JSON.stringify({
            stellar_address: 'bob*example.org',
            account_id: validAccount,
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const record = await reverseResolveFederation(validAccount, 'example.org', { fetchFn });
    expect(record).toEqual({
      accountId: validAccount,
      stellarAddress: 'bob*example.org',
    });
  });

  it('rejects invalid federation syntax and invalid public keys with StellarKitError', async () => {
    await expect(resolveFederationAddress('alice')).rejects.toThrow(StellarKitError);
    await expect(resolveFederationAddress('*stellar.org')).rejects.toThrow(StellarKitError);
    await expect(resolveFederationAddress('alice*localhost')).rejects.toThrow(StellarKitError);
    await expect(resolveFederationAddress('a*b*c.com')).rejects.toThrow(StellarKitError);
    await expect(reverseResolveFederation('INVALID_KEY', 'example.org')).rejects.toThrow(
      StellarKitError,
    );
  });

  it('rejects missing FEDERATION_SERVER and invalid returned account_id', async () => {
    const missingServerFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('VERSION = "2.0.0"\n', { status: 200 }));

    await expect(
      resolveFederationAddress('alice*nofed.example.com', { fetchFn: missingServerFetch }),
    ).rejects.toThrow(StellarKitError);

    const badAccountFetch = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('stellar.toml')) {
        return new Response('FEDERATION_SERVER = "https://fed.bad.example.com/fed"\n', {
          status: 200,
        });
      }
      return new Response(
        JSON.stringify({
          stellar_address: 'alice*bad.example.com',
          account_id: 'NOT_A_VALID_G_KEY',
        }),
        { status: 200 },
      );
    });

    await expect(
      resolveFederationAddress('alice*bad.example.com', { fetchFn: badAccountFetch }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.TRANSACTION_MALFORMED,
    });
  });

  it('passes AbortSignal through to fetchFn', async () => {
    const controller = new AbortController();
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
      expect(init?.signal).toBe(controller.signal);
      throw new Error('Aborted');
    });

    await expect(
      resolveFederationAddress('alice*abort.example.com', {
        fetchFn,
        signal: controller.signal,
      }),
    ).rejects.toThrow(StellarKitError);
  });
});
