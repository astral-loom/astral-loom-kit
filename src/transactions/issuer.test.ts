import { Asset, Keypair, Memo, Networks, Operation, xdr } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { StellarErrorCode, StellarKitError } from '../errors';
import {
  buildClawback,
  buildClawbackClaimableBalance,
  buildSetTrustLineFlags,
  type TrustLineFlagSelection,
} from './issuer';


function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const source = Keypair.fromRawEd25519Seed(new Uint8Array(32).fill(30)).publicKey();
const trustor = Keypair.fromRawEd25519Seed(new Uint8Array(32).fill(31)).publicKey();
const asset = new Asset('USD', source);
const balanceId = '00000000' + 'ab'.repeat(32);
const common = { source, sourceSequence: '7', network: 'testnet' as const, timeout: 0 };
function firstOp(tx: ReturnType<typeof buildClawback>) {
  const e = xdr.TransactionEnvelope.fromXdr(tx.toXDR(), 'base64');
  if (e.type !== 'envelopeTypeTx') throw new Error('expected v1 envelope');
  return getTestItem(e.v1.tx.operations, 0).toXdr('hex');
}

describe('issuer builders', () => {
  it('matches exact SDK clawback operation XDR', () => {
    expect(firstOp(buildClawback({ ...common, asset, from: trustor, amount: '1.2345678' }))).toBe(
      Operation.clawback({ asset, from: trustor, amount: '1.2345678', source }).toXdr('hex'),
    );
  });

  it('matches exact claimable balance clawback XDR', () => {
    expect(firstOp(buildClawbackClaimableBalance({ ...common, balanceId }))).toBe(
      Operation.clawbackClaimableBalance({ balanceId, source }).toXdr('hex'),
    );
  });

  it('maps set/clear selections into SDK flag booleans', () => {
    const tx = buildSetTrustLineFlags({
      ...common,
      asset,
      trustor,
      set: { authorizedToMaintainLiabilities: true },
      clear: { authorized: true, clawbackEnabled: true },
    });
    expect(firstOp(tx)).toBe(
      Operation.setTrustLineFlags({
        asset,
        trustor,
        source,
        flags: { authorizedToMaintainLiabilities: true, authorized: false, clawbackEnabled: false },
      }).toXdr('hex'),
    );
  });

  it('preserves memos, custom fees, timeout, network and CAP-21 constraints for every builder', () => {
    const params = {
      ...common,
      network: 'mainnet' as const,
      fee: '123',
      memo: Memo.text('issuer'),
      preconditions: { ledgerBounds: { minLedger: 5, maxLedger: 10 } },
    };
    const txs = [
      buildClawback({ ...params, asset, from: trustor, amount: '1' }),
      buildClawbackClaimableBalance({ ...params, balanceId }),
      buildSetTrustLineFlags({ ...params, asset, trustor, set: { authorized: true } }),
    ];
    for (const tx of txs) {
      expect(tx.fee).toBe('123');
      expect(tx.sequence).toBe('8');
      expect(tx.networkPassphrase).toBe(Networks.PUBLIC);
      expect(tx.timeBounds?.maxTime).toBe('0');
      expect(tx.ledgerBounds).toEqual({ minLedger: 5, maxLedger: 10 });
      expect(Buffer.from(tx.memo.value as Uint8Array).toString()).toBe('issuer');
      expect(tx.signatures).toHaveLength(0);
    }
  });

  it('uses the standard timeout when none is supplied', () => {
    const tx = buildClawback({
      source,
      sourceSequence: '7',
      network: 'testnet',
      asset,
      from: trustor,
      amount: '1',
    });
    expect(tx.timeBounds?.maxTime).not.toBe('0');
  });

  it('rejects native assets in clawback and trustline flag operations', () => {
    expect(() =>
      buildClawback({ ...common, asset: Asset.native(), from: trustor, amount: '1' }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildSetTrustLineFlags({
        ...common,
        asset: Asset.native(),
        trustor,
        set: { authorized: true },
      }),
    ).toThrow(StellarKitError);
  });

  it('rejects invalid from/trustor StrKeys and missing issuers', () => {
    expect(() => buildClawback({ ...common, asset, from: 'invalid', amount: '1' })).toThrow(
      StellarKitError,
    );
    expect(() =>
      buildSetTrustLineFlags({ ...common, asset, trustor: 'invalid', clear: { authorized: true } }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildClawback({ ...common, asset: { code: 'USD' } as Asset, from: trustor, amount: '1' }),
    ).toThrow(StellarKitError);
  });

  it.each(['authorized', 'authorizedToMaintainLiabilities', 'clawbackEnabled'] as const)(
    'rejects setting and clearing %s',
    (flag) => {
      expect(() =>
        buildSetTrustLineFlags({
          ...common,
          asset,
          trustor,
          set: { [flag]: true },
          clear: { [flag]: true },
        }),
      ).toThrow(expect.objectContaining({ code: StellarErrorCode.INVALID_INPUT }));
    },
  );

  it.each([
    {},
    { clawbackEnabled: true },
    { authorized: true, authorizedToMaintainLiabilities: true },
    { unknownFlag: true },
    { authorized: 'true' },
  ])('rejects invalid set selection %j', (set) => {
    expect(() =>
      buildSetTrustLineFlags({ ...common, asset, trustor, set: set as TrustLineFlagSelection }),
    ).toThrow(StellarKitError);
  });

  it.each(['ab', 'g'.repeat(72), '00000001' + 'ab'.repeat(32)])(
    'rejects malformed balance IDs %s',
    (id) => {
      expect(() => buildClawbackClaimableBalance({ ...common, balanceId: id })).toThrow(
        StellarKitError,
      );
    },
  );

  it.each(['0', '-1', '1e3', '0.00000001'])('rejects invalid clawback amount %s', (amount) => {
    expect(() => buildClawback({ ...common, asset, from: trustor, amount })).toThrow(
      StellarKitError,
    );
  });
});
