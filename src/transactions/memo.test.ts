import { describe, expect, it } from 'vitest';
import { Memo, Keypair } from '@stellar/stellar-sdk';
import { buildMemo, type MemoInput } from './memo';
import { buildPayment } from './helpers';
import { StellarErrorCode, StellarKitError } from '../errors';

describe('buildMemo', () => {
  it('builds none, empty and exactly 28-byte UTF-8 text memos', () => {
    expect(buildMemo({ type: 'none' }).type).toBe('none');
    expect(buildMemo({ type: 'text', value: '' }).type).toBe('text');
    for (const value of ['a'.repeat(28), '😀'.repeat(7), 'é'.repeat(14)])
      expect(buildMemo({ type: 'text', value }).toXdrObject().toXdr()).toEqual(
        Memo.text(value).toXdrObject().toXdr(),
      );
  });
  it('rejects text by encoded byte length, rather than UTF-16 character count', () => {
    for (const value of ['a'.repeat(29), '😀'.repeat(8), 'é'.repeat(15)])
      expect(() => buildMemo({ type: 'text', value })).toThrow(StellarKitError);
  });
  it('supports exact uint64 extremes and safe numeric IDs', () => {
    for (const value of [0, 42, 0n, (1n << 64n) - 1n, '18446744073709551615'])
      expect(buildMemo({ type: 'id', value }).value).toBe(String(value));
  });
  it.each([
    -1,
    -1n,
    1.5,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    1n << 64n,
    '1e2',
    '+1',
    '-1',
    ' 1',
    '',
    '18446744073709551616',
  ])('rejects invalid ID %s', (value) => {
    expect(() => buildMemo({ type: 'id', value })).toThrow(StellarKitError);
  });
  it('builds exact hash/return payloads and copies caller byte buffers', () => {
    for (const type of ['hash', 'return'] as const) {
      expect(buildMemo({ type, value: 'AB'.repeat(32) }).type).toBe(type);
      const bytes = new Uint8Array(32).fill(7);
      const memo = buildMemo({ type, value: bytes });
      bytes.fill(9);
      expect(Buffer.from(memo.value as Uint8Array)).toEqual(Buffer.alloc(32, 7));
    }
  });
  it.each([
    'a'.repeat(63),
    'a'.repeat(65),
    'z'.repeat(64),
    '0x' + 'a'.repeat(64),
    new Uint8Array(31),
    new Uint8Array(33),
  ])('rejects malformed hash payloads', (value) => {
    for (const type of ['hash', 'return'] as const)
      expect(() => buildMemo({ type, value })).toThrow(StellarKitError);
  });
  it.each([
    null,
    { type: 'bad' },
    { type: 'text', value: 1 },
    { type: 'id', value: null },
    { type: 'hash', value: [] },
  ])('maps untyped invalid input to an INVALID_INPUT Error', (input) => {
    try {
      buildMemo(input as unknown as MemoInput);
      throw new Error('Expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(StellarKitError);
      expect((error as StellarKitError).code).toBe(StellarErrorCode.INVALID_INPUT);
    }
  });
  it('integrates with a built payment envelope', () => {
    const tx = buildPayment({
      source: Keypair.random().publicKey(),
      sourceSequence: '1',
      destination: Keypair.random().publicKey(),
      network: 'testnet',
      assetCode: 'XLM',
      amount: '1',
      memo: buildMemo({ type: 'id', value: '18446744073709551615' }),
    });
    expect(tx.memo.value).toBe('18446744073709551615');
  });
});
