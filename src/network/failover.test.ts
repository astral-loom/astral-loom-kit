import { describe, it, expect, vi } from 'vitest';
import { FailoverHorizonClient, FailoverNetworkClient, FailoverSorobanClient } from './failover';
import { StellarErrorCode, StellarKitError } from '../errors/mapper';

interface MockClient {
  url: string;
}

describe('FailoverNetworkClient / FailoverSorobanClient / FailoverHorizonClient', () => {
  it('validates endpoints and rejects empty lists or insecure HTTP without allowHttp', () => {
    expect(
      () => new FailoverNetworkClient<MockClient>({ endpoints: [] }, (url) => ({ url })),
    ).toThrow(StellarKitError);

    expect(
      () =>
        new FailoverNetworkClient<MockClient>({ endpoints: ['http://insecure.local'] }, (url) => ({
          url,
        })),
    ).toThrow(StellarKitError);

    const allowed = new FailoverNetworkClient<MockClient>(
      { endpoints: ['http://localhost:8000'], allowHttp: true },
      (url) => ({ url }),
    );
    expect(allowed.getEndpointHealth()).toHaveLength(1);
    expect(allowed.getEndpointHealth()[0].healthy).toBe(true);
  });

  it('fails over transparently to secondary endpoint on 503, 429, and network errors', async () => {
    const client = new FailoverNetworkClient<MockClient>(
      {
        endpoints: ['https://primary.rpc.example', 'https://backup.rpc.example'],
        failureThreshold: 1,
        cooldownMs: 10_000,
      },
      (url) => ({ url }),
    );

    const calledUrls: string[] = [];
    const result = await client.execute(async (c) => {
      calledUrls.push(c.url);
      if (c.url === 'https://primary.rpc.example') {
        throw { response: { status: 503 } };
      }
      return 'ok-from-backup';
    });

    expect(result).toBe('ok-from-backup');
    expect(calledUrls).toEqual(['https://primary.rpc.example', 'https://backup.rpc.example']);

    const health = client.getEndpointHealth();
    expect(health[0].healthy).toBe(false);
    expect(health[0].totalFailures).toBe(1);
    expect(health[1].healthy).toBe(true);
    expect(health[1].totalRequests).toBe(1);
  });

  it('fails over on HTTP 429 with Retry-After and respects retryAfterMs cooldown', async () => {
    let clock = 100_000;
    const client = new FailoverNetworkClient<MockClient>(
      {
        endpoints: ['https://rpc-1.example', 'https://rpc-2.example'],
        failureThreshold: 1,
        cooldownMs: 5_000,
        now: () => clock,
      },
      (url) => ({ url }),
    );

    const result = await client.execute(async (c) => {
      if (c.url === 'https://rpc-1.example') {
        throw { response: { status: 429, headers: { 'Retry-After': '15' } } };
      }
      return 'served-by-rpc-2';
    });

    expect(result).toBe('served-by-rpc-2');
    const health = client.getEndpointHealth();
    expect(health[0].healthy).toBe(false);
    expect(health[0].cooldownUntil).toBe(115_000);

    // Advance past 5s default cooldown but before 15s Retry-After — still in cooldown
    clock += 10_000;
    expect(client.getEndpointHealth()[0].healthy).toBe(false);

    // Advance past 15s Retry-After — primary is re-enabled
    clock += 6_000;
    expect(client.getEndpointHealth()[0].healthy).toBe(true);
  });

  it('uses an injected Clock for deterministic endpoint cooldowns', async () => {
    let currentTime = 50_000;
    const clock = { now: () => currentTime };
    const client = new FailoverNetworkClient<MockClient>(
      {
        endpoints: ['https://primary.clock.example', 'https://backup.clock.example'],
        failureThreshold: 1,
        cooldownMs: 5_000,
        clock,
      },
      (url) => ({ url }),
    );

    await expect(
      client.execute(async (c) => {
        if (c.url === 'https://primary.clock.example') {
          throw { response: { status: 503 } };
        }
        return 'backup';
      }),
    ).resolves.toBe('backup');

    expect(client.getEndpointHealth()[0].cooldownUntil).toBe(55_000);

    currentTime = 55_000;
    expect(client.getEndpointHealth()[0].healthy).toBe(true);
  });

  it('does NOT fail over on deterministic 400 client or simulation errors', async () => {
    const client = new FailoverNetworkClient<MockClient>(
      {
        endpoints: ['https://primary.rpc.example', 'https://backup.rpc.example'],
        failureThreshold: 1,
      },
      (url) => ({ url }),
    );

    const calledUrls: string[] = [];
    await expect(
      client.execute(async (c) => {
        calledUrls.push(c.url);
        throw {
          response: {
            data: {
              status: 400,
              title: 'Transaction Malformed',
            },
          },
        };
      }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.TRANSACTION_MALFORMED,
    });

    // Only primary was called; backup was never tried and primary remains healthy
    expect(calledUrls).toEqual(['https://primary.rpc.example']);
    expect(client.getEndpointHealth()[0].healthy).toBe(true);
    expect(client.getEndpointHealth()[0].totalFailures).toBe(0);
  });

  it('re-enables cooled-down primary endpoint after the configured cooldown window', async () => {
    let clock = 1_000;
    const client = new FailoverNetworkClient<MockClient>(
      {
        endpoints: ['https://primary.example', 'https://secondary.example'],
        failureThreshold: 2,
        cooldownMs: 30_000,
        now: () => clock,
      },
      (url) => ({ url }),
    );

    let primaryDown = true;
    const op = async (c: MockClient) => {
      if (c.url === 'https://primary.example' && primaryDown) {
        throw { code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' };
      }
      return c.url;
    };

    // 2 consecutive failures trip the primary circuit breaker
    expect(await client.execute(op)).toBe('https://secondary.example');
    expect(await client.execute(op)).toBe('https://secondary.example');
    expect(client.getEndpointHealth()[0].healthy).toBe(false);

    // While in cooldown, primary is skipped even if it recovers
    primaryDown = false;
    clock += 10_000;
    expect(await client.execute(op)).toBe('https://secondary.example');

    // After cooldown window expires, primary is automatically re-enabled and preferred
    clock += 25_000;
    expect(await client.execute(op)).toBe('https://primary.example');
    expect(client.getEndpointHealth()[0].healthy).toBe(true);
  });

  it('fails over when an endpoint exceeds timeoutMs', async () => {
    const client = new FailoverNetworkClient<MockClient>(
      {
        endpoints: ['https://slow.example', 'https://fast.example'],
        timeoutMs: 30,
        failureThreshold: 1,
      },
      (url) => ({ url }),
    );

    const result = await client.execute(async (c) => {
      if (c.url === 'https://slow.example') {
        await new Promise((resolve) => setTimeout(resolve, 200));
        return 'too-late';
      }
      return 'fast-ok';
    });

    expect(result).toBe('fast-ok');
    expect(client.getEndpointHealth()[0].healthy).toBe(false);
  });

  it('instantiates FailoverSorobanClient and FailoverHorizonClient with real SDK servers', () => {
    const soroban = new FailoverSorobanClient({
      endpoints: ['https://soroban-testnet.stellar.org', 'https://rpc-futurenet.stellar.org'],
    });
    const horizon = new FailoverHorizonClient({
      endpoints: ['https://horizon-testnet.stellar.org', 'https://horizon.stellar.org'],
    });

    expect(soroban.getEndpointHealth()).toHaveLength(2);
    expect(horizon.getEndpointHealth()).toHaveLength(2);
    soroban.resetHealth();
    expect(soroban.getEndpointHealth().every((h) => h.healthy)).toBe(true);
    expect(vi.isMockFunction(soroban.execute)).toBe(false);
  });
});
