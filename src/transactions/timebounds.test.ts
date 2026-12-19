import { describe, expect, it, vi } from 'vitest';
import type { Horizon } from '@stellar/stellar-sdk';
import { computeSafeTimebounds } from './timebounds';
import { StellarErrorCode, StellarKitError } from '../errors';

const ledgerTime = Date.parse('2026-12-18T12:00:00Z') / 1000;
function server(closed_at: string | null = '2026-12-18T12:00:00Z', failure?: unknown) {
  const call =
    failure === undefined
      ? vi.fn().mockResolvedValue({ records: closed_at === null ? [] : [{ closed_at }] })
      : vi.fn().mockRejectedValue(failure);
  const chain = { order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), call };
  return { instance: { ledgers: () => chain } as unknown as Horizon.Server, chain };
}
describe('computeSafeTimebounds', () => {
  it('anchors bounds to the latest ledger even if local clocks drift', async () => {
    for (const skew of [-3600, 0, 3600]) {
      const mock = server();
      const result = await computeSafeTimebounds({
        network: 'testnet',
        server: mock.instance,
        now: () => (ledgerTime + skew) * 1000,
      });
      expect(result).toMatchObject({
        minTime: ledgerTime,
        maxTime: ledgerTime + 180,
        clockSkewSeconds: skew,
        source: 'ledger',
        ledgerClosedAt: '2026-12-18T12:00:00Z',
      });
      expect(mock.chain.order).toHaveBeenCalledWith('desc');
      expect(mock.chain.limit).toHaveBeenCalledWith(1);
    }
  });
  it('supports a safety offset without changing the TTL anchor', async () => {
    const result = await computeSafeTimebounds({
      network: 'testnet',
      server: server().instance,
      ttlSeconds: 60,
      minTimeOffsetSeconds: -5,
      now: () => ledgerTime * 1000,
    });
    expect(result.minTime).toBe(ledgerTime - 5);
    expect(result.maxTime).toBe(ledgerTime + 60);
  });
  it.each([0, -1, 1.5, NaN, Infinity])('rejects TTL %s', async (ttlSeconds) => {
    await expect(
      computeSafeTimebounds({ network: 'testnet', server: server().instance, ttlSeconds }),
    ).rejects.toBeInstanceOf(StellarKitError);
  });
  it('rejects inverted bounds, invalid offsets and invalid clocks', async () => {
    for (const offset of [180, 181, 1.5, NaN])
      await expect(
        computeSafeTimebounds({
          network: 'testnet',
          server: server().instance,
          minTimeOffsetSeconds: offset,
        }),
      ).rejects.toBeInstanceOf(StellarKitError);
    await expect(
      computeSafeTimebounds({ network: 'testnet', server: server().instance, now: () => NaN }),
    ).rejects.toBeInstanceOf(StellarKitError);
  });
  it('uses the injected Clock for deterministic local fallback bounds', async () => {
    const clock = { now: vi.fn().mockReturnValue(ledgerTime * 1000) };
    const error = new StellarKitError(StellarErrorCode.NETWORK_UNAVAILABLE, 'offline');

    const result = await computeSafeTimebounds({
      network: 'testnet',
      server: server(null, error).instance,
      allowLocalFallback: true,
      clock,
    });

    expect(result).toEqual({
      minTime: ledgerTime,
      maxTime: ledgerTime + 180,
      referenceTime: ledgerTime,
      source: 'local',
      clockSkewSeconds: null,
      fallbackReason: 'offline',
    });
    expect(clock.now).toHaveBeenCalled();
  });

  it('maps Horizon errors and never falls back without explicit permission', async () => {
    const error = new StellarKitError(StellarErrorCode.NETWORK_UNAVAILABLE, 'offline');
    await expect(
      computeSafeTimebounds({ network: 'testnet', server: server(null, error).instance }),
    ).rejects.toBe(error);
    const result = await computeSafeTimebounds({
      network: 'testnet',
      server: server(null, error).instance,
      allowLocalFallback: true,
      now: () => ledgerTime * 1000,
    });
    expect(result).toEqual({
      minTime: ledgerTime,
      maxTime: ledgerTime + 180,
      referenceTime: ledgerTime,
      source: 'local',
      clockSkewSeconds: null,
      fallbackReason: 'offline',
    });
  });
  it.each([null, 'bad', '2026-12-18T12:00:00', '2026-02-30T12:00:00Z', '2026-12-18T24:00:00Z'])(
    'rejects invalid latest ledger evidence %s',
    async (closed) => {
      await expect(
        computeSafeTimebounds({ network: 'testnet', server: server(closed).instance }),
      ).rejects.toMatchObject({ code: StellarErrorCode.RPC_ERROR });
    },
  );
});
