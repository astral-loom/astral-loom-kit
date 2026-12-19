import { describe, expect, it, vi } from 'vitest';
import { Keypair, type Horizon } from '@stellar/stellar-sdk';
import { fetchAccountSummary } from './account';
import { StellarErrorCode, StellarKitError } from '../errors';


function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const publicKey = Keypair.random().publicKey();
const record = () => ({
  sequence: '9007199254740993',
  subentry_count: 10,
  num_sponsoring: 3,
  num_sponsored: 4,
  balances: [{ asset_type: 'native', balance: '10.0000000', selling_liabilities: '2.0000000' }],
  signers: [{ key: publicKey, weight: 1, type: 'ed25519_public_key' }],
  thresholds: { low_threshold: 1, med_threshold: 1, high_threshold: 1 },
  flags: { auth_required: false },
});
const server = (value: unknown = record()) =>
  ({ loadAccount: vi.fn().mockResolvedValue(value) }) as unknown as Horizon.Server;

describe('fetchAccountSummary', () => {
  it('accounts for sponsorship and selling liabilities with exact reserve breakdown', async () => {
    const result = await fetchAccountSummary({ publicKey, network: 'testnet', server: server() });
    expect(result).toMatchObject({
      sequence: '9007199254740993',
      totalXlm: 100_000_000n,
      minimumReserveXlm: 55_000_000n,
      sellingLiabilitiesXlm: 20_000_000n,
      spendableXlm: 25_000_000n,
      reserve: {
        reserveUnits: 11n,
        subentries: 10,
        sponsoring: 3,
        sponsored: 4,
        baseReserveStroops: 5_000_000n,
      },
    });
    expect(result.signers).toEqual(record().signers);
    expect(result.thresholds).toEqual(record().thresholds);
    expect(result.flags).toEqual(record().flags);
  });
  it('clamps liability-constrained accounts at zero and accepts a custom base reserve', async () => {
    const input = record();
    getTestItem(input.balances, 0).balance = '1';
    const result = await fetchAccountSummary({
      publicKey,
      network: 'testnet',
      server: server(input),
      baseReserveStroops: 10_000_000n,
    });
    expect(result.minimumReserveXlm).toBe(110_000_000n);
    expect(result.spendableXlm).toBe(0n);
  });
  it('handles high subentry counts and balances beyond safe-number precision', async () => {
    const input = record();
    input.subentry_count = 100000;
    getTestItem(input.balances, 0).balance = '900719925.4740993';
    const result = await fetchAccountSummary({
      publicKey,
      network: 'testnet',
      server: server(input),
    });
    expect(result.totalXlm).toBe(9007199254740993n);
    expect(result.minimumReserveXlm).toBe(500005000000n);
    expect(result.spendableXlm).toBe(9006699229740993n);
  });
  it('defaults absent sponsorship/liability fields without floating-point conversions', async () => {
    const value = {
      sequence: '1',
      subentry_count: 0,
      balances: [{ asset_type: 'native', balance: '1' }],
      signers: [],
      thresholds: {},
      flags: {},
    };
    expect(
      await fetchAccountSummary({ publicKey, network: 'testnet', server: server(value) }),
    ).toMatchObject({ minimumReserveXlm: 10_000_000n, spendableXlm: 0n });
  });
  it.each([{ status: 404 }, { response: { status: 404 } }])(
    'returns NO_DESTINATION for an unfunded account',
    async (error) => {
      const instance = {
        loadAccount: vi.fn().mockRejectedValue(error),
      } as unknown as Horizon.Server;
      await expect(
        fetchAccountSummary({ publicKey, network: 'testnet', server: instance }),
      ).rejects.toMatchObject({ code: StellarErrorCode.NO_DESTINATION });
    },
  );
  it('maps network failures and validates inputs/evidence', async () => {
    await expect(
      fetchAccountSummary({ publicKey: 'bad', network: 'testnet', server: server() }),
    ).rejects.toBeInstanceOf(StellarKitError);
    await expect(
      fetchAccountSummary({
        publicKey,
        network: 'testnet',
        server: server(),
        baseReserveStroops: 0n,
      }),
    ).rejects.toBeInstanceOf(StellarKitError);
    const offline = new StellarKitError(StellarErrorCode.NETWORK_UNAVAILABLE, 'offline');
    await expect(
      fetchAccountSummary({
        publicKey,
        network: 'testnet',
        server: { loadAccount: vi.fn().mockRejectedValue(offline) } as unknown as Horizon.Server,
      }),
    ).rejects.toBe(offline);
    for (const patch of [
      { subentry_count: -1 },
      { num_sponsored: 100 },
      { balances: [] },
      { balances: [getTestItem(record().balances, 0), getTestItem(record().balances, 0)] },
      { sequence: 'bad' },
      { balances: [{ asset_type: 'native', balance: '-1' }] },
    ])
      await expect(
        fetchAccountSummary({
          publicKey,
          network: 'testnet',
          server: server({ ...record(), ...patch }),
        }),
      ).rejects.toBeInstanceOf(StellarKitError);
  });
});
