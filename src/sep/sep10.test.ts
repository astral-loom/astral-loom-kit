import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Keypair, Networks, Transaction, WebAuth } from '@stellar/stellar-sdk';
import { authenticateSep10, decodeJwtPayload } from './sep10';
import { clearStellarTomlCache } from './toml';
import { StellarErrorCode, StellarKitError } from '../errors';
import { WalletAdapter } from '../wallets';

function createFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.signature`;
}

function createMockAdapter(clientKeypair: Keypair): WalletAdapter {
  return {
    connect: vi.fn(async () => clientKeypair.publicKey()),
    getPublicKey: vi.fn(async () => clientKeypair.publicKey()),
    isConnected: vi.fn(async () => true),
    signTransaction: vi.fn(async (tx: Transaction) => {
      tx.sign(clientKeypair);
      return tx.toXDR();
    }),
  };
}

describe('SEP-0010 Web Authentication client', () => {
  const serverKeypair = Keypair.random();
  const clientKeypair = Keypair.random();
  const domain = 'anchor.example.com';
  const webAuthEndpoint = 'https://auth.example.com/auth';

  beforeEach(() => {
    clearStellarTomlCache();
  });

  it('completes full SEP-0010 handshake with stellar.toml discovery and decodes JWT claims', async () => {
    const challengeXdr = WebAuth.buildChallengeTx(
      serverKeypair,
      clientKeypair.publicKey(),
      domain,
      300,
      Networks.TESTNET,
      'auth.example.com',
    );
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const jwt = createFakeJwt({
      sub: clientKeypair.publicKey(),
      iss: webAuthEndpoint,
      iat: exp - 3600,
      exp,
    });

    const adapter = createMockAdapter(clientKeypair);
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === `https://${domain}/.well-known/stellar.toml`) {
        return new Response(
          `WEB_AUTH_ENDPOINT = "${webAuthEndpoint}"\nSIGNING_KEY = "${serverKeypair.publicKey()}"\n`,
          { status: 200 },
        );
      }
      if (url.startsWith(`${webAuthEndpoint}?account=${clientKeypair.publicKey()}`)) {
        return new Response(
          JSON.stringify({
            transaction: challengeXdr,
            network_passphrase: Networks.TESTNET,
          }),
          { status: 200 },
        );
      }
      if (url === webAuthEndpoint && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as { transaction: string };
        expect(parsed.transaction).toBeTruthy();
        return new Response(JSON.stringify({ token: jwt }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    const result = await authenticateSep10({
      domain,
      adapter,
      network: 'testnet',
      fetchFn,
    });

    expect(result.token).toBe(jwt);
    expect(result.claims.sub).toBe(clientKeypair.publicKey());
    expect(result.claims.iss).toBe(webAuthEndpoint);
    expect(result.claims.exp).toBe(exp);
    expect(result.expiresAt?.getTime()).toBe(exp * 1000);
    expect(adapter.signTransaction).toHaveBeenCalledTimes(1);
  });

  it('rejects tampered challenge transactions BEFORE prompting wallet signing', async () => {
    const rogueServer = Keypair.random();
    const tamperedChallengeXdr = WebAuth.buildChallengeTx(
      rogueServer, // signed by wrong server key
      clientKeypair.publicKey(),
      domain,
      300,
      Networks.TESTNET,
      'auth.example.com',
    );

    const adapter = createMockAdapter(clientKeypair);
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ transaction: tamperedChallengeXdr }), { status: 200 }),
      );

    await expect(
      authenticateSep10({
        domain,
        adapter,
        network: 'testnet',
        webAuthEndpoint,
        signingKey: serverKeypair.publicKey(),
        fetchFn,
      }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.BAD_AUTH,
    });

    expect(adapter.signTransaction).not.toHaveBeenCalled();
  });

  it('rejects a challenge response for a different network before wallet signing', async () => {
    const challengeXdr = WebAuth.buildChallengeTx(
      serverKeypair,
      clientKeypair.publicKey(),
      domain,
      300,
      Networks.TESTNET,
      'auth.example.com',
    );
    const adapter = createMockAdapter(clientKeypair);
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          transaction: challengeXdr,
          network_passphrase: Networks.PUBLIC,
        }),
        { status: 200 },
      ),
    );

    await expect(
      authenticateSep10({
        domain,
        adapter,
        network: 'testnet',
        webAuthEndpoint,
        signingKey: serverKeypair.publicKey(),
        fetchFn,
      }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.BAD_AUTH,
    });

    expect(adapter.signTransaction).not.toHaveBeenCalled();
  });

  it('maps wallet rejection through mapStellarError', async () => {
    const challengeXdr = WebAuth.buildChallengeTx(
      serverKeypair,
      clientKeypair.publicKey(),
      domain,
      300,
      Networks.TESTNET,
      'auth.example.com',
    );

    const adapter = createMockAdapter(clientKeypair);
    adapter.signTransaction = vi.fn(async () => {
      throw new Error('User declined to sign transaction');
    });

    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ transaction: challengeXdr }), { status: 200 }),
      );

    await expect(
      authenticateSep10({
        domain,
        adapter,
        network: 'testnet',
        webAuthEndpoint,
        signingKey: serverKeypair.publicKey(),
        fetchFn,
      }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });
  });

  it('rejects malformed JWTs in decodeJwtPayload with StellarKitError', () => {
    expect(() => decodeJwtPayload('')).toThrow(StellarKitError);
    expect(() => decodeJwtPayload('not-a-jwt')).toThrow(StellarKitError);
    expect(() => decodeJwtPayload('a.!!!.c')).toThrow(StellarKitError);
  });

  it('normalizes homeDomain/clientDomain params and returns null expiresAt when exp is missing', async () => {
    const challengeXdr = WebAuth.buildChallengeTx(
      serverKeypair,
      clientKeypair.publicKey(),
      'wallet.example.com',
      300,
      Networks.TESTNET,
      'auth.example.com',
    );
    const jwt = createFakeJwt({ sub: clientKeypair.publicKey(), iss: webAuthEndpoint });
    const adapter = createMockAdapter(clientKeypair);
    const seenUrls: string[] = [];
    const fetchFn = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      seenUrls.push(url);
      if (url === `https://${domain}/.well-known/stellar.toml`) {
        return new Response(
          `WEB_AUTH_ENDPOINT = "${webAuthEndpoint}"\nSIGNING_KEY = "${serverKeypair.publicKey()}"\n`,
          { status: 200 },
        );
      }
      if (init?.method === 'POST') {
        return new Response(JSON.stringify({ token: jwt }), { status: 200 });
      }
      if (url.startsWith(`${webAuthEndpoint}?`)) {
        return new Response(JSON.stringify({ transaction: challengeXdr }), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    const result = await authenticateSep10({
      domain,
      adapter,
      network: 'testnet',
      homeDomain: 'https://wallet.example.com/some/path',
      clientDomain: 'https://client.example.com/',
      fetchFn,
    });

    expect(result.expiresAt).toBeNull();
    expect(result.claims.sub).toBe(clientKeypair.publicKey());
    const challengeUrl = seenUrls.find((url) => url.startsWith(`${webAuthEndpoint}?`));
    expect(challengeUrl).toBeDefined();
    const query = new URL(challengeUrl ?? webAuthEndpoint).searchParams;
    expect(query.get('account')).toBe(clientKeypair.publicKey());
    expect(query.get('home_domain')).toBe('wallet.example.com');
    expect(query.get('client_domain')).toBe('client.example.com');
  });

  it('falls back to adapter.connect when getPublicKey returns null', async () => {
    const challengeXdr = WebAuth.buildChallengeTx(
      serverKeypair,
      clientKeypair.publicKey(),
      domain,
      300,
      Networks.TESTNET,
      'auth.example.com',
    );
    const exp = Math.floor(Date.now() / 1000) + 60;
    const jwt = createFakeJwt({ sub: clientKeypair.publicKey(), exp });
    const adapter = createMockAdapter(clientKeypair);
    adapter.getPublicKey = vi.fn(async () => null);
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ transaction: challengeXdr }), { status: 200 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ token: jwt }), { status: 200 }));

    const result = await authenticateSep10({
      domain,
      adapter,
      network: 'testnet',
      webAuthEndpoint,
      signingKey: serverKeypair.publicKey(),
      fetchFn,
    });

    expect(adapter.connect).toHaveBeenCalledTimes(1);
    expect(adapter.getPublicKey).toHaveBeenCalledTimes(1);
    expect(result.token).toBe(jwt);
    expect(result.expiresAt).toBeInstanceOf(Date);
  });

  it('rejects adapter errors and invalid client public keys before requesting a challenge', async () => {
    const directOptions = {
      domain,
      network: 'testnet' as const,
      webAuthEndpoint,
      signingKey: serverKeypair.publicKey(),
    };
    const fetchFn = vi.fn<typeof fetch>();

    const invalidAdapter = createMockAdapter(clientKeypair);
    invalidAdapter.getPublicKey = vi.fn(async () => 'NOT_A_KEY');
    invalidAdapter.connect = vi.fn(async () => 'STILL_NOT_A_KEY');
    await expect(
      authenticateSep10({ ...directOptions, adapter: invalidAdapter, fetchFn }),
    ).rejects.toMatchObject({ code: StellarErrorCode.BAD_AUTH });

    const throwingAdapter = createMockAdapter(clientKeypair);
    throwingAdapter.getPublicKey = vi.fn(async () => {
      throw new Error('User rejected the request');
    });
    await expect(
      authenticateSep10({ ...directOptions, adapter: throwingAdapter, fetchFn }),
    ).rejects.toMatchObject({ code: StellarErrorCode.USER_REJECTED });

    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('validates domains, endpoints, discovery results, and signing keys', async () => {
    const adapter = createMockAdapter(clientKeypair);

    await expect(
      authenticateSep10({ domain: '', adapter, network: 'testnet' }),
    ).rejects.toMatchObject({ code: StellarErrorCode.TRANSACTION_MALFORMED });
    await expect(
      authenticateSep10({ domain: 'exa mple.com', adapter, network: 'testnet' }),
    ).rejects.toMatchObject({ code: StellarErrorCode.TRANSACTION_MALFORMED });
    await expect(
      authenticateSep10({
        domain,
        adapter,
        network: 'testnet',
        homeDomain: 'https://[invalid',
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.TRANSACTION_MALFORMED });

    const directBase = {
      domain,
      adapter,
      network: 'testnet' as const,
      signingKey: serverKeypair.publicKey(),
    };
    await expect(
      authenticateSep10({ ...directBase, webAuthEndpoint: 'not a url' }),
    ).rejects.toMatchObject({ code: StellarErrorCode.TRANSACTION_MALFORMED });
    await expect(
      authenticateSep10({ ...directBase, webAuthEndpoint: 'http://auth.example.com/auth' }),
    ).rejects.toMatchObject({ code: StellarErrorCode.TRANSACTION_MALFORMED });
    await expect(
      authenticateSep10({ ...directBase, webAuthEndpoint: 'ftp://auth.example.com/auth' }),
    ).rejects.toMatchObject({ code: StellarErrorCode.TRANSACTION_MALFORMED });

    const discoveryFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('VERSION = "2.0.0"\n', { status: 200 }))
      .mockResolvedValueOnce(
        new Response(`WEB_AUTH_ENDPOINT = "${webAuthEndpoint}"\nSIGNING_KEY = "invalid-key"\n`, {
          status: 200,
        }),
      );
    await expect(
      authenticateSep10({ domain, adapter, network: 'testnet', fetchFn: discoveryFetch }),
    ).rejects.toMatchObject({ code: StellarErrorCode.UNKNOWN_ERROR });
    clearStellarTomlCache();
    await expect(
      authenticateSep10({ domain, adapter, network: 'testnet', fetchFn: discoveryFetch }),
    ).rejects.toMatchObject({ code: StellarErrorCode.BAD_AUTH });

    const rejectedAdapter = createMockAdapter(clientKeypair);
    rejectedAdapter.getPublicKey = vi.fn(async () => {
      throw new Error('User rejected the request');
    });
    await expect(
      authenticateSep10({
        domain,
        adapter: rejectedAdapter,
        network: 'testnet',
        webAuthEndpoint: 'http://auth.example.com/auth',
        signingKey: serverKeypair.publicKey(),
        allowHttp: true,
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.USER_REJECTED });
  });

  it('validates JWT payload structure and supports browser atob decoding', () => {
    const payload = { sub: 'user', name: 'café' };
    const jwt = createFakeJwt(payload);
    expect(decodeJwtPayload(jwt)).toEqual(payload);

    expect(() => decodeJwtPayload('   ')).toThrow(StellarKitError);
    expect(() => decodeJwtPayload('only.two')).toThrow(StellarKitError);
    expect(() => decodeJwtPayload('a..c')).toThrow(StellarKitError);
    const invalidJson = `h.${Buffer.from('not json').toString('base64url')}.s`;
    expect(() => decodeJwtPayload(invalidJson)).toThrow(StellarKitError);
    for (const raw of ['[1,2]', 'null', '"str"', '42']) {
      const token = `h.${Buffer.from(raw).toString('base64url')}.s`;
      expect(() => decodeJwtPayload(token)).toThrow(StellarKitError);
    }

    try {
      vi.stubGlobal('Buffer', undefined);
      expect(decodeJwtPayload(jwt)).toEqual(payload);
      vi.stubGlobal('atob', undefined);
      expect(() => decodeJwtPayload(jwt)).toThrow(StellarKitError);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('handles challenge and token HTTP error detail formats and malformed responses', async () => {
    const adapter = createMockAdapter(clientKeypair);
    const direct = {
      domain,
      adapter,
      network: 'testnet' as const,
      webAuthEndpoint,
      signingKey: serverKeypair.publicKey(),
    };
    const validChallenge = WebAuth.buildChallengeTx(
      serverKeypair,
      clientKeypair.publicKey(),
      domain,
      300,
      Networks.TESTNET,
      'auth.example.com',
    );

    const errorBodies = [
      [JSON.stringify({ error: 'invalid_account' }), 'invalid_account'],
      [JSON.stringify({ detail: 'detail message' }), 'detail message'],
      [JSON.stringify({ message: 'message detail' }), 'message detail'],
      ['plain failure text', 'plain failure text'],
    ] as const;
    for (const [body, expected] of errorBodies) {
      const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status: 400 }));
      await expect(authenticateSep10({ ...direct, fetchFn })).rejects.toThrow(expected);
    }

    const emptyStatusFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 502, statusText: 'Bad Gateway' }));
    await expect(authenticateSep10({ ...direct, fetchFn: emptyStatusFetch })).rejects.toThrow(
      'Bad Gateway',
    );

    const emptyNoStatusFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 400, statusText: '' }));
    await expect(authenticateSep10({ ...direct, fetchFn: emptyNoStatusFetch })).rejects.toThrow(
      'HTTP 400',
    );

    const textThrowTextFetch = vi.fn<typeof fetch>().mockResolvedValue({
      ok: false,
      status: 503,
      statusText: '',
      text: async () => {
        throw new Error('body unreadable');
      },
    } as unknown as Response);
    await expect(authenticateSep10({ ...direct, fetchFn: textThrowTextFetch })).rejects.toThrow(
      'HTTP 503',
    );

    const textThrowStatusFetch = vi.fn<typeof fetch>().mockResolvedValue({
      ok: false,
      status: 503,
      statusText: 'Service Unavailable',
      text: async () => {
        throw new Error('body unreadable');
      },
    } as unknown as Response);
    await expect(authenticateSep10({ ...direct, fetchFn: textThrowStatusFetch })).rejects.toThrow(
      'Service Unavailable',
    );

    await expect(
      authenticateSep10({
        ...direct,
        fetchFn: vi.fn<typeof fetch>().mockRejectedValue(new Error('socket hang up')),
      }),
    ).rejects.toBeInstanceOf(StellarKitError);

    await expect(
      authenticateSep10({
        ...direct,
        fetchFn: vi.fn<typeof fetch>().mockResolvedValue(new Response('not json', { status: 200 })),
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.TRANSACTION_MALFORMED });

    await expect(
      authenticateSep10({
        ...direct,
        fetchFn: vi
          .fn<typeof fetch>()
          .mockResolvedValue(new Response(JSON.stringify({}), { status: 200 })),
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.TRANSACTION_MALFORMED });

    await expect(
      authenticateSep10({
        ...direct,
        fetchFn: vi.fn<typeof fetch>().mockResolvedValue(
          new Response(
            JSON.stringify({
              transaction: validChallenge,
              network_passphrase: 'Other Network ; 2020',
            }),
            { status: 200 },
          ),
        ),
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.BAD_AUTH });

    const tokenFetch = (second: Response | Error) => {
      const fn = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ transaction: validChallenge }), { status: 200 }),
        );
      if (second instanceof Error) {
        fn.mockRejectedValueOnce(second);
      } else {
        fn.mockResolvedValueOnce(second);
      }
      return fn;
    };

    await expect(
      authenticateSep10({
        ...direct,
        fetchFn: tokenFetch(
          new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }),
        ),
      }),
    ).rejects.toThrow('invalid_grant');

    const tokenTextThrow = {
      ok: false,
      status: 500,
      statusText: '',
      text: async () => {
        throw new Error('unreadable');
      },
    } as unknown as Response;
    await expect(
      authenticateSep10({ ...direct, fetchFn: tokenFetch(tokenTextThrow) }),
    ).rejects.toThrow('HTTP 500');

    await expect(
      authenticateSep10({ ...direct, fetchFn: tokenFetch(new Error('network down')) }),
    ).rejects.toBeInstanceOf(StellarKitError);

    await expect(
      authenticateSep10({
        ...direct,
        fetchFn: tokenFetch(new Response('not json', { status: 200 })),
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.BAD_AUTH });

    await expect(
      authenticateSep10({
        ...direct,
        fetchFn: tokenFetch(new Response(JSON.stringify({}), { status: 200 })),
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.BAD_AUTH });
  });

  it('maps challenge verification expiry and client account mismatches', async () => {
    const direct = {
      domain,
      adapter: createMockAdapter(clientKeypair),
      network: 'testnet' as const,
      webAuthEndpoint,
      signingKey: serverKeypair.publicKey(),
    };
    const realNow = Date.now();
    const expiredChallenge = WebAuth.buildChallengeTx(
      serverKeypair,
      clientKeypair.publicKey(),
      domain,
      300,
      Networks.TESTNET,
      'auth.example.com',
    );
    const expiredFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ transaction: expiredChallenge }), { status: 200 }),
      );
    vi.useFakeTimers();
    vi.setSystemTime(realNow + 3_600_000);
    try {
      await expect(authenticateSep10({ ...direct, fetchFn: expiredFetch })).rejects.toMatchObject({
        code: StellarErrorCode.TX_EXPIRED,
      });
    } finally {
      vi.useRealTimers();
    }

    const otherKeypair = Keypair.random();
    const otherChallenge = WebAuth.buildChallengeTx(
      serverKeypair,
      otherKeypair.publicKey(),
      domain,
      300,
      Networks.TESTNET,
      'auth.example.com',
    );
    const mismatchFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response(JSON.stringify({ transaction: otherChallenge }), { status: 200 }),
      );
    await expect(authenticateSep10({ ...direct, fetchFn: mismatchFetch })).rejects.toMatchObject({
      code: StellarErrorCode.BAD_AUTH,
      message: expect.stringContaining('client account mismatch'),
    });
  });
});
