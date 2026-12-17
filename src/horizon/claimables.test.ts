import { describe, it, expect, vi } from 'vitest';
import type { Horizon } from '@stellar/stellar-sdk';
import { evaluateClaimPredicate, fetchClaimableBalances, type ClaimPredicate } from './claimables';
import { StellarErrorCode, StellarKitError } from '../errors/mapper';

const VALID_CLAIMANT = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

describe('evaluateClaimPredicate', () => {
  const baseMs = Date.parse('2026-01-01T00:00:00.000Z');
  const hourMs = 3600 * 1000;

  it('evaluates unconditional predicates as claimable with no transition', () => {
    expect(evaluateClaimPredicate({ unconditional: true }, baseMs, baseMs)).toEqual({
      status: 'claimable',
      canClaimNow: true,
    });
  });

  it('evaluates abs_before before, at, and after deadline', () => {
    const predicate: ClaimPredicate = { abs_before: '2026-01-01T01:00:00.000Z' };

    expect(evaluateClaimPredicate(predicate, baseMs, baseMs)).toEqual({
      status: 'claimable',
      canClaimNow: true,
      nextTransitionAt: new Date(baseMs + hourMs),
    });

    // Exact boundary: abs_before is strictly `< deadline`
    expect(evaluateClaimPredicate(predicate, baseMs + hourMs, baseMs)).toEqual({
      status: 'expired',
      canClaimNow: false,
    });

    expect(evaluateClaimPredicate(predicate, baseMs + 2 * hourMs, baseMs)).toEqual({
      status: 'expired',
      canClaimNow: false,
    });
  });

  it('evaluates rel_before relative to lastModifiedMs', () => {
    const predicate: ClaimPredicate = { rel_before: '3600' };

    expect(evaluateClaimPredicate(predicate, baseMs + 1800 * 1000, baseMs)).toEqual({
      status: 'claimable',
      canClaimNow: true,
      nextTransitionAt: new Date(baseMs + hourMs),
    });

    expect(evaluateClaimPredicate(predicate, baseMs + hourMs, baseMs)).toEqual({
      status: 'expired',
      canClaimNow: false,
    });
  });

  it('evaluates not(abs_before) as locked until deadline, then claimable', () => {
    const predicate: ClaimPredicate = {
      not: { abs_before: '2026-01-01T02:00:00.000Z' },
    };

    expect(evaluateClaimPredicate(predicate, baseMs, baseMs)).toEqual({
      status: 'locked',
      canClaimNow: false,
      nextTransitionAt: new Date(baseMs + 2 * hourMs),
    });

    expect(evaluateClaimPredicate(predicate, baseMs + 2 * hourMs, baseMs)).toEqual({
      status: 'claimable',
      canClaimNow: true,
    });
  });

  it('evaluates nested and(not(abs_before), abs_before) time windows', () => {
    // Claimable only between 01:00 and 03:00
    const windowPredicate: ClaimPredicate = {
      and: [
        { not: { abs_before: '2026-01-01T01:00:00.000Z' } },
        { abs_before: '2026-01-01T03:00:00.000Z' },
      ],
    };

    // Before window: locked until 01:00
    expect(evaluateClaimPredicate(windowPredicate, baseMs, baseMs)).toEqual({
      status: 'locked',
      canClaimNow: false,
      nextTransitionAt: new Date(baseMs + hourMs),
    });

    // Inside window: claimable until 03:00
    expect(evaluateClaimPredicate(windowPredicate, baseMs + 2 * hourMs, baseMs)).toEqual({
      status: 'claimable',
      canClaimNow: true,
      nextTransitionAt: new Date(baseMs + 3 * hourMs),
    });

    // After window: expired
    expect(evaluateClaimPredicate(windowPredicate, baseMs + 4 * hourMs, baseMs)).toEqual({
      status: 'expired',
      canClaimNow: false,
    });
  });

  it('evaluates nested or combinators with disjoint windows', () => {
    // Claimable before 01:00 OR after 03:00
    const predicate: ClaimPredicate = {
      or: [
        { abs_before: '2026-01-01T01:00:00.000Z' },
        { not: { abs_before: '2026-01-01T03:00:00.000Z' } },
      ],
    };

    expect(evaluateClaimPredicate(predicate, baseMs, baseMs)).toEqual({
      status: 'claimable',
      canClaimNow: true,
      nextTransitionAt: new Date(baseMs + hourMs),
    });

    // In the gap between 01:00 and 03:00 -> locked until 03:00
    expect(evaluateClaimPredicate(predicate, baseMs + 2 * hourMs, baseMs)).toEqual({
      status: 'locked',
      canClaimNow: false,
      nextTransitionAt: new Date(baseMs + 3 * hourMs),
    });

    expect(evaluateClaimPredicate(predicate, baseMs + 3 * hourMs, baseMs)).toEqual({
      status: 'claimable',
      canClaimNow: true,
    });
  });
});

describe('fetchClaimableBalances', () => {
  it('fetches and evaluates claimable balances for a claimant', async () => {
    const nowMs = Date.parse('2026-01-01T01:00:00.000Z');
    const mockCall = vi.fn().mockResolvedValue({
      records: [
        {
          id: '00000000abc',
          asset: 'native',
          amount: '50.0000000',
          sponsor: VALID_CLAIMANT,
          last_modified_time: '2026-01-01T00:00:00.000Z',
          claimants: [
            {
              destination: VALID_CLAIMANT,
              predicate: { not: { rel_before: '7200' } },
            },
          ],
        },
      ],
    });

    const mockServer = {
      claimableBalances: () => ({
        claimant: () => ({
          limit: () => ({
            call: mockCall,
          }),
        }),
      }),
    } as unknown as Horizon.Server;

    const results = await fetchClaimableBalances({
      claimant: VALID_CLAIMANT,
      network: 'testnet',
      server: mockServer,
      nowMs,
    });

    expect(results).toHaveLength(1);
    expect(results[0]!.id).toBe('00000000abc');
    expect(results[0]!.evaluation).toEqual({
      status: 'locked',
      canClaimNow: false,
      nextTransitionAt: new Date('2026-01-01T02:00:00.000Z'),
    });
  });

  it('returns an empty array cleanly when claimant has no records or Horizon returns 404', async () => {
    const mockServer = {
      claimableBalances: () => ({
        claimant: () => ({
          limit: () => ({
            call: vi.fn().mockRejectedValue({ response: { status: 404 } }),
          }),
        }),
      }),
    } as unknown as Horizon.Server;

    const results = await fetchClaimableBalances({
      claimant: VALID_CLAIMANT,
      network: 'testnet',
      server: mockServer,
    });

    expect(results).toEqual([]);
  });

  it('throws StellarKitError on invalid claimant key or non-404 Horizon failure', async () => {
    await expect(
      fetchClaimableBalances({ claimant: 'INVALID_KEY', network: 'testnet' }),
    ).rejects.toThrow(StellarKitError);

    const mockServer = {
      claimableBalances: () => ({
        claimant: () => ({
          limit: () => ({
            call: vi.fn().mockRejectedValue({
              response: { status: 503, data: { detail: 'Service unavailable' } },
            }),
          }),
        }),
      }),
    } as unknown as Horizon.Server;

    await expect(
      fetchClaimableBalances({
        claimant: VALID_CLAIMANT,
        network: 'testnet',
        server: mockServer,
      }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.NETWORK_UNAVAILABLE,
      isRetryable: true,
    });
  });
});
