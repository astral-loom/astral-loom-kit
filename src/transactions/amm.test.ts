import {
  Asset,
  Keypair,
  LiquidityPoolAsset,
  Memo,
  Networks,
  Operation,
  getLiquidityPoolId,
  xdr,
} from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { StellarKitError } from '../errors';
import {
  buildLiquidityPoolDeposit,
  buildLiquidityPoolWithdraw,
  deriveLiquidityPoolId,
  type AmmPrice,
} from './amm';


function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const source = Keypair.fromRawEd25519Seed(new Uint8Array(32).fill(10)).publicKey();
const issuer = Keypair.fromRawEd25519Seed(new Uint8Array(32).fill(11)).publicKey();
const native = Asset.native();
const usd = new Asset('USD', issuer);
const common = { source, sourceSequence: '7', network: 'testnet' as const, timeout: 0 };
const deposit = {
  ...common,
  assetA: native,
  assetB: usd,
  maxAmountA: '10',
  maxAmountB: '20',
  minPrice: '0.5',
  maxPrice: '1',
};
const withdraw = {
  ...common,
  assetA: native,
  assetB: usd,
  amount: '2',
  minAmountA: '3',
  minAmountB: '4',
};
function firstOp(tx: ReturnType<typeof buildLiquidityPoolDeposit>) {
  const e = xdr.TransactionEnvelope.fromXdr(tx.toXDR(), 'base64');
  if (e.type !== 'envelopeTypeTx') throw new Error('expected v1 envelope');
  return getTestItem(e.v1.tx.operations, 0).toXdr('hex');
}

describe('AMM builders', () => {
  it('derives a deterministic CAP-38 pool ID in either input order', () => {
    const expected = Buffer.from(
      getLiquidityPoolId(
        'constant_product',
        new LiquidityPoolAsset(native, usd, 30).getLiquidityPoolParameters(),
      ),
    ).toString('hex');
    expect(deriveLiquidityPoolId(native, usd)).toBe(expected);
    expect(deriveLiquidityPoolId(usd, native)).toBe(expected);
    expect(expected).toMatch(/^[a-f0-9]{64}$/);
  });

  it('matches SDK deposit XDR and reverses amounts and reciprocal price bounds together', () => {
    const tx = buildLiquidityPoolDeposit(deposit);
    const reversed = buildLiquidityPoolDeposit({
      ...deposit,
      assetA: usd,
      assetB: native,
      maxAmountA: '20',
      maxAmountB: '10',
      minPrice: '1',
      maxPrice: '2',
    });
    const expected = Operation.liquidityPoolDeposit({
      liquidityPoolId: deriveLiquidityPoolId(native, usd),
      maxAmountA: '10',
      maxAmountB: '20',
      minPrice: { n: 1, d: 2 },
      maxPrice: { n: 1, d: 1 },
      source,
    });
    expect(firstOp(tx)).toBe(expected.toXdr('hex'));
    expect(firstOp(reversed)).toBe(firstOp(tx));
  });

  it('keeps withdrawal limits matched to their original assets', () => {
    const tx = buildLiquidityPoolWithdraw(withdraw);
    const reversed = buildLiquidityPoolWithdraw({
      ...withdraw,
      assetA: usd,
      assetB: native,
      minAmountA: '4',
      minAmountB: '3',
    });
    const expected = Operation.liquidityPoolWithdraw({
      liquidityPoolId: deriveLiquidityPoolId(native, usd),
      amount: '2',
      minAmountA: '3',
      minAmountB: '4',
      source,
    });
    expect(firstOp(tx)).toBe(expected.toXdr('hex'));
    expect(firstOp(reversed)).toBe(firstOp(tx));
  });

  it('supports credit/credit pairs using Asset.compare', () => {
    const eur = new Asset('EUR', issuer);
    const a = buildLiquidityPoolDeposit({ ...deposit, assetA: eur, assetB: usd });
    const b = buildLiquidityPoolDeposit({
      ...deposit,
      assetA: usd,
      assetB: eur,
      maxAmountA: '20',
      maxAmountB: '10',
      minPrice: '1',
      maxPrice: '2',
    });
    expect(firstOp(a)).toBe(firstOp(b));
  });

  it('supports common transaction fields and exact int64 amount limits', () => {
    const tx = buildLiquidityPoolDeposit({
      ...deposit,
      maxAmountA: '922337203685.4775807',
      network: 'futurenet',
      fee: '250',
      memo: Memo.id('7'),
      preconditions: { minAccountSequence: '1' },
    });
    expect(tx.fee).toBe('250');
    expect(tx.sequence).toBe('8');
    expect(tx.networkPassphrase).toBe(Networks.FUTURENET);
    expect(tx.timeBounds?.maxTime).toBe('0');
    expect(tx.minAccountSequence).toBe('1');
    expect(tx.signatures).toHaveLength(0);
  });

  it('compares price bounds by exact cross multiplication, including near-int32 ratios', () => {
    const price = { n: 2147483646, d: 2147483647 };
    expect(() =>
      buildLiquidityPoolDeposit({ ...deposit, minPrice: price, maxPrice: price }),
    ).not.toThrow();
    expect(() =>
      buildLiquidityPoolDeposit({
        ...deposit,
        minPrice: { n: 2147483647, d: 2147483646 },
        maxPrice: price,
      }),
    ).toThrow(StellarKitError);
    expect(firstOp(buildLiquidityPoolDeposit({ ...deposit, minPrice: { n: 2, d: 4 } }))).toBe(
      firstOp(buildLiquidityPoolDeposit(deposit)),
    );
  });

  it.each(['0', '-1', '1e2', '0.00000001', '922337203685.4775808', 'NaN'])(
    'rejects invalid amount %s',
    (amount) => {
      expect(() => buildLiquidityPoolDeposit({ ...deposit, maxAmountA: amount })).toThrow(
        StellarKitError,
      );
      expect(() => buildLiquidityPoolWithdraw({ ...withdraw, amount })).toThrow(StellarKitError);
    },
  );

  it.each([
    '0',
    '-1',
    'NaN',
    '1e2',
    '2147483648',
    '0.0000000001',
    { n: 1, d: 0 },
    { n: -1, d: 2 },
    { n: 1.5, d: 2 },
  ])('rejects invalid price %j', (value) => {
    expect(() => buildLiquidityPoolDeposit({ ...deposit, minPrice: value as AmmPrice })).toThrow(
      StellarKitError,
    );
  });

  it('rejects identical assets in all three entrypoints', () => {
    expect(() => deriveLiquidityPoolId(usd, new Asset('USD', issuer))).toThrow(StellarKitError);
    expect(() => buildLiquidityPoolDeposit({ ...deposit, assetA: usd })).toThrow(StellarKitError);
    expect(() => buildLiquidityPoolWithdraw({ ...withdraw, assetA: usd })).toThrow(StellarKitError);
  });

  it('rejects non-asset inputs, inverted prices and invalid withdrawal limits', () => {
    expect(() => deriveLiquidityPoolId({} as Asset, usd)).toThrow(StellarKitError);
    expect(() => buildLiquidityPoolDeposit({ ...deposit, minPrice: '2', maxPrice: '1' })).toThrow(
      StellarKitError,
    );
    expect(() => buildLiquidityPoolWithdraw({ ...withdraw, minAmountB: '0' })).toThrow(
      StellarKitError,
    );
  });
});
