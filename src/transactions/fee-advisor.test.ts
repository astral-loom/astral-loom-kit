import { describe, it, expect, vi } from 'vitest';
import type { Horizon } from '@stellar/stellar-sdk';
import { FeeAdvisor } from './fee-advisor';
import { StellarErrorCode, StellarKitError } from '../errors';

function makeDistribution(overrides: Record<string, string> = {}) {
  return {
    max: '10000',
    min: '100',
    mode: '100',
    p10: '100',
    p20: '100',
    p30: '100',
    p40: '100',
    p50: '100',
    p60: '200',
    p70: '300',
    p80: '400',
    p90: '500',
    p95: '1000',
    p99: '2000',
    ...overrides,
  };
}

function makeStats(overrides: Record<string, unknown> = {}) {
  return {
    last_ledger: '1234',
    last_ledger_base_fee: '100',
    ledger_capacity_usage: '0.25',
    fee_charged: makeDistribution(),
    max_fee: makeDistribution({ p90: '700', p99: '3000' }),
    ...overrides,
  };
}

function makeMockServer(stats = makeStats()) {
  return {
    feeStats: vi.fn().mockResolvedValue(stats),
  } as unknown as Horizon.Server & { feeStats: ReturnType<typeof vi.fn> };
}

describe('FeeAdvisor', () => {
  it('maps economy/standard/priority tiers to Horizon percentiles', async () => {
    const server = makeMockServer();
    const advisor = new FeeAdvisor({ server });

    const economy = await advisor.estimateClassicFee({ tier: 'economy', opCount: 1 });
    expect(economy.percentile).toBe('p50');
    expect(economy.feePerOpStroops).toBe(100n);
    expect(economy.totalFeeStroops).toBe(100n);
    expect(economy.capped).toBe(false);
    expect(economy.networkCongested).toBe(false);

    const standard = await advisor.estimateClassicFee({ tier: 'standard', opCount: 3 });
    expect(standard.percentile).toBe('p90');
    expect(standard.feePerOpStroops).toBe(500n);
    expect(standard.totalFeeStroops).toBe(1500n);

    const priority = await advisor.estimateClassicFee({ tier: 'priority', opCount: 2 });
    expect(priority.percentile).toBe('p99');
    expect(priority.feePerOpStroops).toBe(2000n);
    expect(priority.totalFeeStroops).toBe(4000n);
    expect(server.feeStats).toHaveBeenCalledTimes(1);
  });

  it('detects congestion and reports surge pricing during high ledger usage', async () => {
    const stats = makeStats({
      ledger_capacity_usage: '0.95',
      fee_charged: makeDistribution({ p50: '300', p90: '1500', p99: '9000' }),
    });
    const advisor = new FeeAdvisor({ server: makeMockServer(stats) });

    expect(await advisor.isNetworkCongested()).toBe(true);

    const estimate = await advisor.estimateClassicFee({ tier: 'standard', opCount: 2 });
    expect(estimate.networkCongested).toBe(true);
    expect(estimate.totalFeeStroops).toBe(3000n);
    expect(estimate.capped).toBe(false);
  });

  it('caps recommendations at maxFeeCapStroops for classic transactions', async () => {
    const advisor = new FeeAdvisor({
      server: makeMockServer(),
      maxFeeCapStroops: 500n,
    });

    const estimate = await advisor.estimateClassicFee({ tier: 'standard', opCount: 2 });
    expect(estimate.uncappedTotalFeeStroops).toBe(1000n);
    expect(estimate.capped).toBe(true);
    expect(estimate.totalFeeStroops).toBe(500n);
    expect(estimate.feePerOpStroops).toBe(250n);
  });

  it('caches feeStats for the configured TTL and refreshes after expiry', async () => {
    let currentTime = 1_000;
    const server = makeMockServer();
    const advisor = new FeeAdvisor({
      server,
      cacheTtlMs: 1_000,
      now: () => currentTime,
    });

    await advisor.estimateClassicFee({ tier: 'economy', opCount: 1 });
    await advisor.estimateClassicFee({ tier: 'priority', opCount: 1 });
    expect(server.feeStats).toHaveBeenCalledTimes(1);

    currentTime += 1_001;
    await advisor.estimateClassicFee({ tier: 'standard', opCount: 1 });
    expect(server.feeStats).toHaveBeenCalledTimes(2);
  });

  it('maps Horizon errors to typed StellarKitError codes', async () => {
    const unavailableServer = {
      feeStats: vi.fn().mockRejectedValue({ response: { status: 503 } }),
    } as unknown as Horizon.Server;
    const unavailableAdvisor = new FeeAdvisor({ server: unavailableServer });

    await expect(
      unavailableAdvisor.estimateClassicFee({ tier: 'standard', opCount: 1 }),
    ).rejects.toMatchObject({ code: StellarErrorCode.NETWORK_UNAVAILABLE });

    const rateLimitedServer = {
      feeStats: vi.fn().mockRejectedValue({ response: { status: 429 } }),
    } as unknown as Horizon.Server;
    const rateLimitedAdvisor = new FeeAdvisor({ server: rateLimitedServer });

    await expect(rateLimitedAdvisor.isNetworkCongested()).rejects.toMatchObject({
      code: StellarErrorCode.RATE_LIMITED,
    });
  });

  it('computes combined classic inclusion fee and buffered Soroban resource fee', async () => {
    const advisor = new FeeAdvisor({ server: makeMockServer() });

    const estimate = await advisor.estimateSorobanTotalFee({
      simulation: { minResourceFee: '1000' },
      tier: 'standard',
      resourceHeadroomBps: 2_000,
    });

    expect(estimate.inclusionFeeStroops).toBe(500n);
    expect(estimate.minResourceFeeStroops).toBe(1000n);
    expect(estimate.bufferedResourceFeeStroops).toBe(1200n);
    expect(estimate.uncappedTotalFeeStroops).toBe(1700n);
    expect(estimate.totalFeeStroops).toBe(1700n);
    expect(estimate.capped).toBe(false);
    expect(estimate.resourceHeadroomBps).toBe(2_000);
  });

  it('supports nested simulation responses and applies the total fee cap', async () => {
    const advisor = new FeeAdvisor({
      server: makeMockServer(),
      maxFeeCapStroops: 1_000n,
    });

    const estimate = await advisor.estimateSorobanTotalFee({
      simulation: { simulation: { minResourceFee: '1500' } },
      tier: 'priority',
      resourceHeadroomBps: 1_000,
    });

    expect(estimate.minResourceFeeStroops).toBe(1500n);
    expect(estimate.bufferedResourceFeeStroops).toBe(1650n);
    expect(estimate.inclusionFeeStroops).toBe(2000n);
    expect(estimate.uncappedTotalFeeStroops).toBe(3650n);
    expect(estimate.capped).toBe(true);
    expect(estimate.totalFeeStroops).toBe(1_000n);
  });

  it('validates inputs and maps them to INVALID_INPUT', async () => {
    expect(() => new FeeAdvisor({ server: makeMockServer(), maxFeeCapStroops: 0 })).toThrow(
      StellarKitError,
    );
    expect(() => new FeeAdvisor({ server: makeMockServer(), congestionThreshold: 2 })).toThrow(
      StellarKitError,
    );

    const advisor = new FeeAdvisor({ server: makeMockServer() });

    await expect(
      advisor.estimateClassicFee({ tier: 'invalid' as unknown as 'standard', opCount: 1 }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    await expect(
      advisor.estimateClassicFee({ tier: 'standard', opCount: 0 }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    await expect(
      advisor.estimateSorobanTotalFee({
        simulation: {},
        tier: 'standard',
        resourceHeadroomBps: 100,
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    await expect(
      advisor.estimateSorobanTotalFee({
        simulation: { minResourceFee: '100' },
        tier: 'standard',
        resourceHeadroomBps: -1,
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
  });
});
