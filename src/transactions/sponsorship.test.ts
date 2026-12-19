import {
  Asset,
  Keypair,
  LiquidityPoolId,
  Memo,
  Networks,
  Operation,
  Transaction,
  xdr,
} from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { StellarErrorCode, StellarKitError } from '../errors';
import { createSignedPayloadSigner } from './signers';
import {
  buildSponsoredTransaction,
  buildSponsoredCreateAccount,
  buildSponsoredTrustline,
  buildRevokeSponsorship,
  type RevokeSponsorshipTarget,
} from './sponsorship';

function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const sponsor = Keypair.fromRawEd25519Seed(new Uint8Array(32).fill(1)).publicKey();
const sponsoredAccount = Keypair.fromRawEd25519Seed(new Uint8Array(32).fill(2)).publicKey();
const issuer = Keypair.fromRawEd25519Seed(new Uint8Array(32).fill(3)).publicKey();
const asset = new Asset('USD', issuer);
const base = {
  sponsor,
  sponsoredAccount,
  sponsorSequence: '7',
  network: 'testnet' as const,
  timeout: 0,
};
const common = { source: sponsor, sourceSequence: '7', network: 'testnet' as const, timeout: 0 };
const poolId = 'ab'.repeat(32);
const balanceId = '00000000' + 'cd'.repeat(32);
const inner = () => Operation.changeTrust({ asset });
function operations(tx: Transaction) {
  const envelope = xdr.TransactionEnvelope.fromXdr(tx.toXDR(), 'base64');
  if (envelope.type !== 'envelopeTypeTx') throw new Error('expected v1 envelope');
  return envelope.v1.tx.operations;
}

describe('sponsorship envelopes', () => {
  it('sandwiches operations with exact explicit sources and preserves caller operations', () => {
    const op = inner();
    const tx = buildSponsoredTransaction({ ...base, operations: [op] });
    expect(tx.source).toBe(sponsor);
    expect(tx.sequence).toBe('8');
    expect(tx.fee).toBe('300');
    expect(tx.signatures).toHaveLength(0);
    expect(tx.operations).toMatchObject([
      { type: 'beginSponsoringFutureReserves', source: sponsor, sponsoredId: sponsoredAccount },
      { type: 'changeTrust', source: sponsoredAccount },
      { type: 'endSponsoringFutureReserves', source: sponsoredAccount },
    ]);
    const expected = [
      Operation.beginSponsoringFutureReserves({ source: sponsor, sponsoredId: sponsoredAccount }),
      Operation.changeTrust({ source: sponsoredAccount, asset }),
      Operation.endSponsoringFutureReserves({ source: sponsoredAccount }),
    ];
    expect(operations(tx).map((o) => o.toXdr('hex'))).toEqual(expected.map((o) => o.toXdr('hex')));
    expect(op.sourceAccount).toBeNull();
  });

  it('preserves explicit inner sources', () => {
    const tx = buildSponsoredTransaction({
      ...base,
      operations: [Operation.manageData({ name: 'x', value: 'y', source: sponsor })],
    });
    expect(getTestItem(tx.operations, 1).source).toBe(sponsor);
  });

  it('creates a zero-balance sponsored account with funding sourced from the sponsor', () => {
    const tx = buildSponsoredCreateAccount({ ...base, startingBalance: '0' });
    expect(getTestItem(tx.operations, 1)).toMatchObject({
      type: 'createAccount',
      source: sponsor,
      destination: sponsoredAccount,
      startingBalance: '0.0000000',
    });
  });

  it('creates the sponsored account trustline with its own operation source', () => {
    const tx = buildSponsoredTrustline({ ...base, asset, limit: '42' });
    expect(getTestItem(tx.operations, 1)).toMatchObject({
      type: 'changeTrust',
      source: sponsoredAccount,
      limit: '42.0000000',
    });
  });

  it('accepts exactly 98 inner operations and rejects 99', () => {
    expect(
      buildSponsoredTransaction({ ...base, operations: Array.from({ length: 98 }, inner) })
        .operations,
    ).toHaveLength(100);
    expect(() =>
      buildSponsoredTransaction({ ...base, operations: Array.from({ length: 99 }, inner) }),
    ).toThrow(StellarKitError);
  });

  it('supports common fees, memo, timeout, network and CAP-21 preconditions', () => {
    const tx = buildSponsoredTransaction({
      ...base,
      network: 'mainnet',
      operations: [inner()],
      fee: '200',
      memo: Memo.text('reserve'),
      preconditions: { ledgerBounds: { minLedger: 1, maxLedger: 50 } },
    });
    expect(tx.networkPassphrase).toBe(Networks.PUBLIC);
    expect(tx.fee).toBe('600');
    expect(tx.timeBounds?.maxTime).toBe('0');
    expect(tx.ledgerBounds).toEqual({ minLedger: 1, maxLedger: 50 });
    expect(Buffer.from(tx.memo.value as Uint8Array).toString()).toBe('reserve');
  });

  it.each([
    { ...base, sponsoredAccount: sponsor, operations: [inner()] },
    { ...base, sponsor: 'invalid', operations: [inner()] },
    { ...base, sponsoredAccount: 'invalid', operations: [inner()] },
    { ...base, operations: [] },
    { ...base, operations: [Operation.endSponsoringFutureReserves({})] },
    {
      ...base,
      operations: [Operation.beginSponsoringFutureReserves({ sponsoredId: sponsoredAccount })],
    },
    { ...base, operations: [null as unknown as xdr.Operation] },
  ])('maps invalid sponsorship inputs to INVALID_INPUT', (params) => {
    expect(() => buildSponsoredTransaction(params)).toThrow(
      expect.objectContaining({ code: StellarErrorCode.INVALID_INPUT }),
    );
  });

  it('maps convenience builder errors', () => {
    expect(() => buildSponsoredCreateAccount({ ...base, startingBalance: '-1' })).toThrow(
      StellarKitError,
    );
    expect(() => buildSponsoredTrustline({ ...base, asset: Asset.native() })).toThrow(
      StellarKitError,
    );
  });

  it.each([
    { sourceSequence: '-1' },
    { sourceSequence: '9223372036854775807' },
    { sourceSequence: 'not-a-sequence' },
    { fee: '0' },
    { fee: '4294967296' },
    { fee: '1.5' },
    { timeout: -1 },
    { timeout: 0.5 },
    { source: 'invalid' },
    { network: 'unknown' as 'testnet' },
  ])('maps invalid common envelope parameters', (overrides) => {
    expect(() =>
      buildRevokeSponsorship({
        ...common,
        ...overrides,
        target: { type: 'account', account: sponsoredAccount },
      }),
    ).toThrow(StellarKitError);
  });
});

describe('buildRevokeSponsorship', () => {
  const cases: [RevokeSponsorshipTarget, xdr.Operation][] = [
    [
      { type: 'account', account: sponsoredAccount },
      Operation.revokeAccountSponsorship({ account: sponsoredAccount, source: sponsor }),
    ],
    [
      { type: 'trustline', account: sponsoredAccount, asset },
      Operation.revokeTrustlineSponsorship({ account: sponsoredAccount, asset, source: sponsor }),
    ],
    [
      { type: 'offer', seller: sponsoredAccount, offerId: '9223372036854775807' },
      Operation.revokeOfferSponsorship({
        seller: sponsoredAccount,
        offerId: '9223372036854775807',
        source: sponsor,
      }),
    ],
    [
      { type: 'data', account: sponsoredAccount, name: 'profile' },
      Operation.revokeDataSponsorship({
        account: sponsoredAccount,
        name: 'profile',
        source: sponsor,
      }),
    ],
    [
      { type: 'claimableBalance', balanceId },
      Operation.revokeClaimableBalanceSponsorship({ balanceId, source: sponsor }),
    ],
    [
      { type: 'liquidityPool', liquidityPoolId: poolId },
      Operation.revokeLiquidityPoolSponsorship({ liquidityPoolId: poolId, source: sponsor }),
    ],
    [
      { type: 'signer', account: sponsoredAccount, signer: { ed25519PublicKey: issuer } },
      Operation.revokeSignerSponsorship({
        account: sponsoredAccount,
        signer: { ed25519PublicKey: issuer },
        source: sponsor,
      }),
    ],
  ];
  it.each(cases)('matches exact SDK XDR for target %j', (target, expected) => {
    const tx = buildRevokeSponsorship({ ...common, target });
    expect(getTestItem(operations(tx), 0).toXdr('hex')).toBe(expected.toXdr('hex'));
    expect(tx.operations).toHaveLength(1);
  });

  it('supports liquidity pool trustlines', () => {
    const target: RevokeSponsorshipTarget = {
      type: 'trustline',
      account: sponsoredAccount,
      asset: new LiquidityPoolId(poolId),
    };
    expect(
      getTestItem(operations(buildRevokeSponsorship({ ...common, target })), 0).toXdr('hex'),
    ).toBe(
      Operation.revokeTrustlineSponsorship({
        account: sponsoredAccount,
        asset: new LiquidityPoolId(poolId),
        source: sponsor,
      }).toXdr('hex'),
    );
  });

  it('supports hashX, pre-auth and signed payload signer keys', () => {
    const payload = createSignedPayloadSigner({
      ed25519PublicKey: issuer,
      payload: new Uint8Array(4),
    });
    for (const signer of [
      { sha256Hash: poolId },
      { preAuthTx: new Uint8Array(32) },
      { ed25519SignedPayload: payload.key },
    ]) {
      const tx = buildRevokeSponsorship({
        ...common,
        target: { type: 'signer', account: sponsoredAccount, signer },
      });
      expect(getTestItem(operations(tx), 0).toXdr('hex')).toBe(
        Operation.revokeSignerSponsorship({
          account: sponsoredAccount,
          signer,
          source: sponsor,
        }).toXdr('hex'),
      );
    }
  });

  it.each([
    { type: 'account', account: 'invalid' },
    { type: 'trustline', account: sponsoredAccount, asset: Asset.native() },
    { type: 'trustline', account: sponsoredAccount, asset: { code: 'USD' } },
    { type: 'offer', seller: sponsoredAccount, offerId: '-1' },
    { type: 'offer', seller: sponsoredAccount, offerId: '9223372036854775808' },
    { type: 'offer', seller: 'invalid', offerId: '1' },
    { type: 'data', account: sponsoredAccount, name: 'é'.repeat(33) },
    { type: 'data', account: sponsoredAccount, name: '' },
    { type: 'claimableBalance', balanceId: 'ab'.repeat(32) },
    { type: 'claimableBalance', balanceId: '00000001' + 'ab'.repeat(32) },
    { type: 'liquidityPool', liquidityPoolId: 'g'.repeat(64) },
    { type: 'liquidityPool', liquidityPoolId: 'ab' },
    { type: 'signer', account: sponsoredAccount, signer: {} },
    { type: 'signer', account: sponsoredAccount, signer: { ed25519PublicKey: 'invalid' } },
    { type: 'signer', account: sponsoredAccount, signer: { sha256Hash: 'ab' } },
    { type: 'signer', account: sponsoredAccount, signer: { preAuthTx: new Uint8Array(31) } },
    { type: 'signer', account: sponsoredAccount, signer: { ed25519SignedPayload: 'invalid' } },
    {
      type: 'signer',
      account: sponsoredAccount,
      signer: { sha256Hash: poolId, preAuthTx: poolId },
    },
    { type: 'unknown' },
  ])('rejects malformed target %j through the mapper', (target) => {
    expect(() =>
      buildRevokeSponsorship({ ...common, target: target as RevokeSponsorshipTarget }),
    ).toThrow(StellarKitError);
  });
});
