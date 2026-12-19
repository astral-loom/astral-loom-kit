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
});
