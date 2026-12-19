import { Asset, Claimant, Keypair, Memo, Networks, Operation, xdr } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { StellarErrorCode, StellarKitError } from '../errors';
import { buildAccountMerge, buildManageData, buildSetOptions } from './account-ops';
import {
  buildClaimClaimableBalance,
  buildCreateClaimableBalance,
  compileClaimPredicate,
  type ClaimPredicateSpec,
} from './claimable';
import {
  buildCancelOffer,
  buildManageBuyOffer,
  buildManageSellOffer,
  buildPassiveSellOffer,
} from './dex';


function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const source = Keypair.fromRawEd25519Seed(new Uint8Array(32).fill(40)).publicKey();
const dest = Keypair.fromRawEd25519Seed(new Uint8Array(32).fill(41)).publicKey();
const issuer = Keypair.fromRawEd25519Seed(new Uint8Array(32).fill(42)).publicKey();
const usd = new Asset('USD', issuer);
const eur = new Asset('EUR', issuer);
const balanceId = '00000000' + 'cd'.repeat(32);
const common = { source, sourceSequence: '9', network: 'testnet' as const, timeout: 0 };

function firstOp(tx: ReturnType<typeof buildManageData>) {
  const e = xdr.TransactionEnvelope.fromXdr(tx.toXDR(), 'base64');
  if (e.type !== 'envelopeTypeTx') throw new Error('expected v1 envelope');
  return getTestItem(e.v1.tx.operations, 0).toXdr('hex');
}

describe('account-ops builders', () => {
  it('builds manageData for string, binary and delete values', () => {
    expect(firstOp(buildManageData({ ...common, name: 'key', value: 'value' }))).toBe(
      Operation.manageData({ name: 'key', value: 'value', source }).toXdr('hex'),
    );
    const bytes = new Uint8Array([1, 2, 3]);
    expect(firstOp(buildManageData({ ...common, name: 'bin', value: bytes }))).toBe(
      Operation.manageData({ name: 'bin', value: Buffer.from(bytes), source }).toXdr('hex'),
    );
    expect(firstOp(buildManageData({ ...common, name: 'key', value: null }))).toBe(
      Operation.manageData({ name: 'key', value: null, source }).toXdr('hex'),
    );
  });

  it('counts UTF-8 bytes for manageData keys and values', () => {
    const emoji = '😀'.repeat(16); // 64 UTF-8 bytes, 32 UTF-16 code units
    expect(() => buildManageData({ ...common, name: emoji, value: emoji })).not.toThrow();
    expect(() => buildManageData({ ...common, name: emoji + 'a', value: 'x' })).toThrow(
      expect.objectContaining({ code: StellarErrorCode.INVALID_INPUT }),
    );
    expect(() => buildManageData({ ...common, name: 'k', value: emoji + 'a' })).toThrow(
      StellarKitError,
    );
    expect(() => buildManageData({ ...common, name: '', value: 'x' })).toThrow(StellarKitError);
    expect(() => buildManageData({ ...common, name: 'k', value: new Uint8Array(65) })).toThrow(
      StellarKitError,
    );
  });

  it('builds setOptions with thresholds, home domain, signer and flags', () => {
    const tx = buildSetOptions({
      ...common,
      masterWeight: 1,
      lowThreshold: 1,
      medThreshold: 2,
      highThreshold: 3,
      homeDomain: 'example.com',
      signer: { ed25519PublicKey: dest, weight: 1 },
      setFlags: { authRequired: true, authRevocable: true },
      clearFlags: 4,
    });
    expect(firstOp(tx)).toBe(
      Operation.setOptions({
        masterWeight: 1,
        lowThreshold: 1,
        medThreshold: 2,
        highThreshold: 3,
        homeDomain: 'example.com',
        signer: { ed25519PublicKey: dest, weight: 1 },
        setFlags: 3,
        clearFlags: 4,
        source,
      }).toXdr('hex'),
    );
  });

  it('rejects invalid setOptions fields', () => {
    expect(() => buildSetOptions({ ...common, masterWeight: 256 })).toThrow(StellarKitError);
    expect(() => buildSetOptions({ ...common, lowThreshold: -1 })).toThrow(StellarKitError);
    expect(() => buildSetOptions({ ...common, homeDomain: 'a'.repeat(33) })).toThrow(
      StellarKitError,
    );
    expect(() => buildSetOptions({ ...common, homeDomain: 'é' })).toThrow(StellarKitError);
    expect(() =>
      buildSetOptions({ ...common, signer: { ed25519PublicKey: 'bad', weight: 1 } }),
    ).toThrow(StellarKitError);
    expect(() => buildSetOptions({ ...common, signer: { sha256Hash: 'ab', weight: 1 } })).toThrow(
      StellarKitError,
    );
    expect(() =>
      buildSetOptions({ ...common, signer: { preAuthTx: 'ab'.repeat(32), weight: 1 } }),
    ).not.toThrow();
    expect(() =>
      buildSetOptions({
        ...common,
        signer: { ed25519PublicKey: dest, sha256Hash: 'ab'.repeat(32), weight: 1 },
      }),
    ).toThrow(StellarKitError);
  });

  it('builds account merge and rejects self-merge or bad destinations', () => {
    expect(firstOp(buildAccountMerge({ ...common, destination: dest }))).toBe(
      Operation.accountMerge({ destination: dest, source }).toXdr('hex'),
    );
    expect(() => buildAccountMerge({ ...common, destination: source })).toThrow(StellarKitError);
    expect(() => buildAccountMerge({ ...common, destination: 'bad' })).toThrow(StellarKitError);
  });
});

describe('claimable balance builders', () => {
  it('compiles nested predicates into XDR', () => {
    const spec: ClaimPredicateSpec = {
      type: 'and',
      left: { type: 'beforeAbsTime', timestamp: 1700000000 },
      right: {
        type: 'or',
        left: { type: 'beforeRelTime', seconds: 3600 },
        right: { type: 'not', predicate: { type: 'unconditional' } },
      },
    };
    const expected = Claimant.predicateAnd(
      Claimant.predicateBeforeAbsoluteTime('1700000000'),
      Claimant.predicateOr(
        Claimant.predicateBeforeRelativeTime('3600'),
        Claimant.predicateNot(Claimant.predicateUnconditional()),
      ),
    );
    expect(compileClaimPredicate(spec).toXdr('hex')).toBe(expected.toXdr('hex'));
  });

  it('builds create and claim claimable balance transactions', () => {
    const tx = buildCreateClaimableBalance({
      ...common,
      assetCode: 'USD',
      assetIssuer: issuer,
      amount: '10.5',
      claimants: [
        { destination: dest, predicate: { type: 'unconditional' } },
        { destination: source, predicate: { type: 'beforeRelTime', seconds: 60 } },
      ],
    });
    expect(firstOp(tx)).toBe(
      Operation.createClaimableBalance({
        asset: usd,
        amount: '10.5',
        claimants: [
          new Claimant(dest, Claimant.predicateUnconditional()),
          new Claimant(source, Claimant.predicateBeforeRelativeTime('60')),
        ],
        source,
      }).toXdr('hex'),
    );
    expect(firstOp(buildClaimClaimableBalance({ ...common, balanceId }))).toBe(
      Operation.claimClaimableBalance({ balanceId, source }).toXdr('hex'),
    );
  });

  it('rejects empty claimants, bad balance IDs and bad keys', () => {
    expect(() =>
      buildCreateClaimableBalance({
        ...common,
        assetCode: 'XLM',
        amount: '1',
        claimants: [],
      }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildCreateClaimableBalance({
        ...common,
        assetCode: 'XLM',
        amount: '1',
        claimants: [{ destination: 'bad', predicate: { type: 'unconditional' } }],
      }),
    ).toThrow(StellarKitError);
    expect(() => buildClaimClaimableBalance({ ...common, balanceId: 'abcd' })).toThrow(
      StellarKitError,
    );
    expect(() => buildClaimClaimableBalance({ ...common, balanceId: 'zz'.repeat(36) })).toThrow(
      StellarKitError,
    );
  });
});

describe('dex builders', () => {
  it('builds sell, buy, passive and cancel offers', () => {
    expect(
      firstOp(
        buildManageSellOffer({
          ...common,
          selling: usd,
          buying: eur,
          amount: '5',
          price: '1.25',
        }),
      ),
    ).toBe(
      Operation.manageSellOffer({
        selling: usd,
        buying: eur,
        amount: '5',
        price: { n: 5, d: 4 },
        offerId: 0,
        source,
      }).toXdr('hex'),
    );
    expect(
      firstOp(
        buildManageBuyOffer({
          ...common,
          selling: usd,
          buying: eur,
          buyAmount: '2',
          price: { n: 3, d: 2 },
          offerId: 7,
        }),
      ),
    ).toBe(
      Operation.manageBuyOffer({
        selling: usd,
        buying: eur,
        buyAmount: '2',
        price: { n: 3, d: 2 },
        offerId: 7,
        source,
      }).toXdr('hex'),
    );
    expect(
      firstOp(
        buildPassiveSellOffer({
          ...common,
          selling: usd,
          buying: eur,
          amount: '1',
          price: '2',
        }),
      ),
    ).toBe(
      Operation.createPassiveSellOffer({
        selling: usd,
        buying: eur,
        amount: '1',
        price: { n: 2, d: 1 },
        source,
      }).toXdr('hex'),
    );
    expect(firstOp(buildCancelOffer({ ...common, selling: usd, buying: eur, offerId: 12 }))).toBe(
      Operation.manageSellOffer({
        selling: usd,
        buying: eur,
        amount: '0',
        price: { n: 1, d: 1 },
        offerId: 12,
        source,
      }).toXdr('hex'),
    );
  });

  it('supports cancellation amounts and common tx params', () => {
    const tx = buildManageSellOffer({
      ...common,
      network: 'mainnet',
      fee: '200',
      memo: Memo.text('dex'),
      selling: usd,
      buying: eur,
      amount: '0',
      price: '1',
      offerId: 3,
    });
    expect(tx.fee).toBe('200');
    expect(tx.networkPassphrase).toBe(Networks.PUBLIC);
    expect(Buffer.from(tx.memo.value as Uint8Array).toString()).toBe('dex');
  });

  it('rejects identical assets and invalid prices', () => {
    expect(() =>
      buildManageSellOffer({ ...common, selling: usd, buying: usd, amount: '1', price: '1' }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildManageSellOffer({ ...common, selling: usd, buying: eur, amount: '1', price: '0' }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildManageSellOffer({ ...common, selling: usd, buying: eur, amount: '1', price: '-1' }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildManageSellOffer({
        ...common,
        selling: usd,
        buying: eur,
        amount: '1',
        price: { n: 1, d: 0 },
      }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildPassiveSellOffer({ ...common, selling: usd, buying: eur, amount: '0', price: '1' }),
    ).toThrow(StellarKitError);
    expect(() => buildCancelOffer({ ...common, selling: usd, buying: eur, offerId: 0 })).toThrow(
      StellarKitError,
    );
  });
});
