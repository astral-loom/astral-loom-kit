import { describe, it, expect, vi } from 'vitest';
import { Keypair, type Horizon } from '@stellar/stellar-sdk';
import {
  calculatePoolShareValue,
  fetchLiquidityPool,
  fetchLiquidityPoolsForAccount,
} from './pools';
import { StellarErrorCode, StellarKitError } from '../errors/mapper';
import * as rootExports from '../index';

const ISSUER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9)).publicKey();
const ACCOUNT = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 10)).publicKey();
const POOL_ID = 'a'.repeat(64);
const USDC = `USDC:${ISSUER}`;

function rawPool(id = POOL_ID) {
  return {
    id,
    paging_token: id,
    fee_bp: 30,
    type: 'constant_product',
    total_trustlines: '12',
    total_shares: '1000.0000000',
    reserves: [
      { asset: 'native', amount: '5000.0000000' },
      { asset: USDC, amount: '500.0000000' },
    ],
    last_modified_ledger: 123,
    last_modified_time: '2026-12-01T00:00:00Z',
    _links: { self: { href: 'https://horizon.example/liquidity_pools/x' } },
  };
}

interface Seen {
  poolId?: string;
  forAccount?: string;
  limit?: number;
}

function poolServer(result: unknown, seen: Seen = {}, fail = false) {
  const call = vi.fn(async () => {
    if (fail) throw result;
    return result;
  });
  return {
    liquidityPools: () => {
      const builder = {
        liquidityPoolId: (id: string) => {
          seen.poolId = id;
          return { call };
        },
        forAccount: (id: string) => {
          seen.forAccount = id;
          return builder;
        },
        limit: (n: number) => {
          seen.limit = n;
          return builder;
        },
        call,
      };
      return builder;
    },
  } as unknown as Horizon.Server;
}

describe('calculatePoolShareValue', () => {
  const reserves = [
    { asset: 'native', amount: '5000.0000000' },
    { asset: USDC, amount: '500.0000000' },
  ];

  it('returns the proportional underlying reserves for a share balance', () => {
    expect(
      calculatePoolShareValue({ userShares: '100', totalShares: '1000.0000000', reserves }),
    ).toEqual({
      shareOfPool: '0.1000000',
      amounts: [
        { asset: 'native', amount: '500.0000000' },
        { asset: USDC, amount: '50.0000000' },
      ],
    });
  });

  it('uses exact BigInt arithmetic where floating point would drift', () => {
    // 0.1 + 0.2 style inputs: 3 of 7 shares of a 0.7 reserve is exactly 0.3
    const result = calculatePoolShareValue({
      userShares: '0.0000003',
      totalShares: '0.0000007',
      reserves: [{ asset: 'native', amount: '0.7000000' }],
    });
    expect(result.amounts[0]!.amount).toBe('0.3000000');

    // Very large int64-range values stay exact
    const big = calculatePoolShareValue({
      userShares: '922337203685.4775807',
      totalShares: '922337203685.4775807',
      reserves: [{ asset: 'native', amount: '922337203685.4775807' }],
    });
    expect(big.amounts[0]!.amount).toBe('922337203685.4775807');
    expect(big.shareOfPool).toBe('1.0000000');
  });

  it('rounds each underlying amount down to the stroop', () => {
    const result = calculatePoolShareValue({
      userShares: '1',
      totalShares: '3',
      reserves: [{ asset: 'native', amount: '1.0000000' }],
    });
    expect(result.amounts[0]!.amount).toBe('0.3333333');
    expect(result.shareOfPool).toBe('0.3333333');
  });

  it('returns zero amounts for zero user shares and for an empty pool', () => {
    expect(calculatePoolShareValue({ userShares: '0', totalShares: '1000', reserves })).toEqual({
      shareOfPool: '0.0000000',
      amounts: [
        { asset: 'native', amount: '0.0000000' },
        { asset: USDC, amount: '0.0000000' },
      ],
    });
    expect(
      calculatePoolShareValue({ userShares: '0', totalShares: '0', reserves }).amounts,
    ).toEqual([
      { asset: 'native', amount: '0.0000000' },
      { asset: USDC, amount: '0.0000000' },
    ]);
  });

  it('rejects invalid share inputs with INVALID_INPUT', () => {
    const cases = [
      { userShares: '-1', totalShares: '10' },
      { userShares: '11', totalShares: '10' },
      { userShares: '1', totalShares: '0' },
      { userShares: 'abc', totalShares: '10' },
      { userShares: '1.12345678', totalShares: '10' },
      { userShares: '1', totalShares: '1e3' },
    ];
    for (const input of cases) {
      expect(() => calculatePoolShareValue({ ...input, reserves })).toThrow(StellarKitError);
      try {
        calculatePoolShareValue({ ...input, reserves });
      } catch (err) {
        expect((err as StellarKitError).code).toBe(StellarErrorCode.INVALID_INPUT);
      }
    }
    expect(() =>
      calculatePoolShareValue({
        userShares: '1',
        totalShares: '10',
        reserves: [{ asset: 'native', amount: '-5' }],
      }),
    ).toThrow(StellarKitError);
  });
});

describe('fetchLiquidityPool', () => {
  it('fetches and normalizes a pool by ID without HAL internals', async () => {
    const seen: Seen = {};
    const pool = await fetchLiquidityPool({
      poolId: POOL_ID.toUpperCase(),
      network: 'testnet',
      server: poolServer(rawPool(), seen),
    });
    expect(seen.poolId).toBe(POOL_ID);
    expect(pool).toEqual({
      id: POOL_ID,
      feeBp: 30,
      type: 'constant_product',
      totalTrustlines: '12',
      totalShares: '1000.0000000',
      reserves: [
        { asset: 'native', amount: '5000.0000000' },
        { asset: USDC, amount: '500.0000000' },
      ],
    });
  });

  it('validates the 64-character hex pool ID before calling Horizon', async () => {
    const seen: Seen = {};
    const server = poolServer(rawPool(), seen);
    for (const poolId of ['abc', 'g'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), '']) {
      await expect(
        fetchLiquidityPool({ poolId, network: 'testnet', server }),
      ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    }
    expect(seen.poolId).toBeUndefined();
  });

  it('maps a Horizon 404 to DOES_NOT_EXIST and other failures through mapStellarError', async () => {
    const notFound = fetchLiquidityPool({
      poolId: POOL_ID,
      network: 'testnet',
      server: poolServer({ response: { status: 404, data: { status: 404 } } }, {}, true),
    });
    await expect(notFound).rejects.toBeInstanceOf(StellarKitError);
    await expect(notFound).rejects.toMatchObject({ code: StellarErrorCode.DOES_NOT_EXIST });

    await expect(
      fetchLiquidityPool({
        poolId: POOL_ID,
        network: 'testnet',
        server: poolServer({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' }, {}, true),
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.NETWORK_UNAVAILABLE, isRetryable: true });
  });
});

describe('fetchLiquidityPoolsForAccount', () => {
  it('lists the pools an account participates in', async () => {
    const seen: Seen = {};
    const pools = await fetchLiquidityPoolsForAccount({
      publicKey: ACCOUNT,
      network: 'testnet',
      limit: 50,
      server: poolServer({ records: [rawPool(), rawPool('b'.repeat(64))] }, seen),
    });
    expect(seen).toEqual({ forAccount: ACCOUNT, limit: 50 });
    expect(pools.map((p) => p.id)).toEqual([POOL_ID, 'b'.repeat(64)]);
    expect(pools[0]).not.toHaveProperty('_links');
  });

  it('defaults the limit and returns [] for a 404 or empty response', async () => {
    const seen: Seen = {};
    expect(
      await fetchLiquidityPoolsForAccount({
        publicKey: ACCOUNT,
        network: 'testnet',
        server: poolServer({ records: [] }, seen),
      }),
    ).toEqual([]);
    expect(seen.limit).toBe(20);

    expect(
      await fetchLiquidityPoolsForAccount({
        publicKey: ACCOUNT,
        network: 'testnet',
        server: poolServer({ response: { status: 404 } }, {}, true),
      }),
    ).toEqual([]);
  });

  it('validates the G... public key and limit', async () => {
    const seen: Seen = {};
    const server = poolServer({ records: [] }, seen);
    await expect(
      fetchLiquidityPoolsForAccount({ publicKey: 'not-a-key', network: 'testnet', server }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    await expect(
      fetchLiquidityPoolsForAccount({
        publicKey: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
        network: 'testnet',
        server,
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    await expect(
      fetchLiquidityPoolsForAccount({ publicKey: ACCOUNT, network: 'testnet', server, limit: 500 }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    expect(seen.forAccount).toBeUndefined();
  });

  it('maps rate limits through mapStellarError', async () => {
    await expect(
      fetchLiquidityPoolsForAccount({
        publicKey: ACCOUNT,
        network: 'testnet',
        server: poolServer({ response: { status: 429 } }, {}, true),
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.RATE_LIMITED });
  });
});

describe('pool helper exports', () => {
  it('is exported from the package root', () => {
    expect(rootExports.fetchLiquidityPool).toBe(fetchLiquidityPool);
    expect(rootExports.fetchLiquidityPoolsForAccount).toBe(fetchLiquidityPoolsForAccount);
    expect(rootExports.calculatePoolShareValue).toBe(calculatePoolShareValue);
  });
});
