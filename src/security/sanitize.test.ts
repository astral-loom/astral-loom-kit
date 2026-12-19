import { describe, it, expect, afterEach } from 'vitest';
import { StrKey, xdr } from '@stellar/stellar-sdk';
import {
  DEFAULT_MAX_NESTING_DEPTH,
  UNSAFE_KEYS,
  guardJsonNestingDepth,
  guardNestingDepth,
  isUnsafeKey,
  safeAssignKey,
  stripUnsafeKeys,
} from './sanitize';
import { scValToJs } from '../soroban/helpers';
import { parseKitJson } from '../storage/json';
import { AssetRegistry } from '../assets/registry';
import { StellarErrorCode, StellarKitError } from '../errors';

function assertObjectPrototypeClean(): void {
  const probe: Record<string, unknown> = {};
  expect(probe['polluted']).toBeUndefined();
  expect(probe['isAdmin']).toBeUndefined();
  expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
  expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'isAdmin')).toBe(false);
}

afterEach(() => {
  assertObjectPrototypeClean();
});

describe('Security Sanitization Utilities (#160)', () => {
  describe('isUnsafeKey & safeAssignKey', () => {
    it('identifies all prototype-pollution keys', () => {
      for (const key of ['__proto__', 'constructor', 'prototype']) {
        expect(isUnsafeKey(key)).toBe(true);
        expect(UNSAFE_KEYS.has(key)).toBe(true);
      }
      expect(isUnsafeKey('name')).toBe(false);
      expect(isUnsafeKey('amount')).toBe(false);
    });

    it('rejects unsafe keys and preserves Object.prototype', () => {
      const target: Record<string, unknown> = {};

      expect(safeAssignKey(target, '__proto__', { polluted: true })).toBe(false);
      expect(safeAssignKey(target, 'constructor', { prototype: { isAdmin: true } })).toBe(false);
      expect(safeAssignKey(target, 'prototype', { polluted: true })).toBe(false);
      expect(safeAssignKey(target, 'safeKey', 'ok')).toBe(true);

      expect(target).toEqual({ safeKey: 'ok' });
      expect(Object.keys(target)).toEqual(['safeKey']);
      assertObjectPrototypeClean();
    });
  });

  describe('guardNestingDepth & guardJsonNestingDepth', () => {
    it('permits depths up to maxDepth and throws StellarKitError above it', () => {
      expect(() => guardNestingDepth(0)).not.toThrow();
      expect(() => guardNestingDepth(DEFAULT_MAX_NESTING_DEPTH)).not.toThrow();

      expect(() => guardNestingDepth(DEFAULT_MAX_NESTING_DEPTH + 1)).toThrow(StellarKitError);
      try {
        guardNestingDepth(5, 4, 'TestPayload');
      } catch (error) {
        expect(error).toBeInstanceOf(StellarKitError);
        expect((error as StellarKitError).code).toBe(StellarErrorCode.TRANSACTION_MALFORMED);
        expect((error as StellarKitError).message).toContain('TestPayload');
        expect((error as StellarKitError).message).toContain('4');
      }
    });

    it('rejects negative or non-integer maxDepth values', () => {
      expect(() => guardNestingDepth(0, -1)).toThrow(StellarKitError);
      expect(() => guardNestingDepth(0, 1.5)).toThrow(StellarKitError);
    });

    it('guards deeply nested JSON strings linearly without stack overflow and ignores braces inside strings', () => {
      const safeJsonWithBracesInString = JSON.stringify({
        text: '{{{{[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[',
        escaped: '\\"{{{{{{{',
      });
      expect(() => guardJsonNestingDepth(safeJsonWithBracesInString, 3)).not.toThrow();

      const deepJson = `${'{"a":'.repeat(5000)}1${'}'.repeat(5000)}`;
      expect(() => guardJsonNestingDepth(deepJson)).toThrow(StellarKitError);
    });
  });

  describe('stripUnsafeKeys', () => {
    it('strips __proto__, constructor, and prototype recursively across objects, arrays, Maps, and Sets', () => {
      const payload = JSON.parse(
        '{"safe":1,"__proto__":{"polluted":true},"constructor":{"prototype":{"isAdmin":true}},"prototype":{"polluted":true},"nested":{"__proto__":{"polluted":true},"items":[{"constructor":{"polluted":true},"keep":true}]}}',
      );

      const cleaned = stripUnsafeKeys(payload) as Record<string, unknown>;
      expect(cleaned).toEqual({
        safe: 1,
        nested: {
          items: [{ keep: true }],
        },
      });
      expect(Object.prototype.hasOwnProperty.call(cleaned, '__proto__')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(cleaned, 'constructor')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(cleaned, 'prototype')).toBe(false);

      const unsafeMap = new Map<string, unknown>([
        ['__proto__', { polluted: true }],
        ['constructor', 'bad'],
        ['good', { ok: 42n }],
      ]);
      const cleanMap = stripUnsafeKeys(unsafeMap);
      expect(cleanMap.has('__proto__')).toBe(false);
      expect(cleanMap.has('constructor')).toBe(false);
      expect(cleanMap.get('good')).toEqual({ ok: 42n });

      const unsafeSet = new Set<unknown>([JSON.parse('{"__proto__":{"polluted":true},"x":1}')]);
      const cleanSet = stripUnsafeKeys(unsafeSet);
      expect([...cleanSet]).toEqual([{ x: 1 }]);

      assertObjectPrototypeClean();
    });

    it('throws StellarKitError when payload exceeds maxDepth or has circular references', () => {
      let deep: Record<string, unknown> = { leaf: true };
      for (let i = 0; i < 35; i++) {
        deep = { child: deep };
      }

      expect(() => stripUnsafeKeys(deep)).toThrow(StellarKitError);
      expect(() => stripUnsafeKeys(deep, { maxDepth: 40 })).not.toThrow();

      const circular: Record<string, unknown> = { ok: 1 };
      circular.self = circular;
      expect(() => stripUnsafeKeys(circular)).toThrow(StellarKitError);
    });
  });

  describe('scValToJs hardening', () => {
    it('strips __proto__, constructor, and prototype keys from untrusted ScMap values without polluting Object.prototype', () => {
      const innerPolluted = xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol('polluted'),
          val: xdr.ScVal.scvBool(true),
        }),
      ]);

      const maliciousMap = xdr.ScVal.scvMap([
        new xdr.ScMapEntry({ key: xdr.ScVal.scvString('__proto__'), val: innerPolluted }),
        new xdr.ScMapEntry({ key: xdr.ScVal.scvString('constructor'), val: innerPolluted }),
        new xdr.ScMapEntry({ key: xdr.ScVal.scvString('prototype'), val: innerPolluted }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol('balance'),
          val: xdr.ScVal.scvU32(500),
        }),
      ]);

      const decoded = scValToJs<Record<string, unknown>>(maliciousMap);
      expect(decoded).toEqual({ balance: 500 });
      expect(Object.keys(decoded)).toEqual(['balance']);
      assertObjectPrototypeClean();
    });

    it('preserves normal nested ScMap and ScVec decoding with zero regressions', () => {
      const nested = xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol('users'),
          val: xdr.ScVal.scvVec([
            xdr.ScVal.scvMap([
              new xdr.ScMapEntry({
                key: xdr.ScVal.scvSymbol('name'),
                val: xdr.ScVal.scvString('alice'),
              }),
              new xdr.ScMapEntry({
                key: xdr.ScVal.scvSymbol('score'),
                val: xdr.ScVal.scvU32(99),
              }),
            ]),
          ]),
        }),
      ]);

      expect(scValToJs(nested)).toEqual({
        users: [{ name: 'alice', score: 99 }],
      });
    });

    it('throws controlled StellarKitError instead of RangeError on excessively nested ScVec / ScMap payloads', () => {
      let deepVec: xdr.ScVal = xdr.ScVal.scvU32(1);
      for (let i = 0; i < 40; i++) {
        deepVec = xdr.ScVal.scvVec([deepVec]);
      }

      expect(() => scValToJs(deepVec)).toThrow(StellarKitError);
      try {
        scValToJs(deepVec);
      } catch (error) {
        expect(error).toBeInstanceOf(StellarKitError);
        expect((error as StellarKitError).code).toBe(StellarErrorCode.TRANSACTION_MALFORMED);
      }

      // Custom maxDepth allows deeper structures when explicitly requested
      expect(() => scValToJs(deepVec, { maxDepth: 45 })).not.toThrow();

      let deepMap: xdr.ScVal = xdr.ScVal.scvU32(7);
      for (let i = 0; i < 10; i++) {
        deepMap = xdr.ScVal.scvMap([
          new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('k'), val: deepMap }),
        ]);
      }
      expect(() => scValToJs(deepMap, { maxDepth: 5 })).toThrow(StellarKitError);
    });
  });

  describe('parseKitJson and AssetRegistry external metadata hardening', () => {
    it('strips unsafe keys and rejects excessive depth in parseKitJson', () => {
      const malicious = '{"__proto__":{"polluted":true},"constructor":{"isAdmin":true},"ok":1}';
      const parsed = parseKitJson<Record<string, unknown>>(malicious);
      expect(parsed).toEqual({ ok: 1 });
      assertObjectPrototypeClean();

      const tooDeep = `${'['.repeat(40)}1${']'.repeat(40)}`;
      expect(() => parseKitJson(tooDeep)).toThrow(StellarKitError);
    });

    it('sanitizes untrusted AssetRegistry payloads against prototype pollution and deep nesting', async () => {
      const issuer = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 9));
      const maliciousPayload = JSON.parse(
        `{"__proto__":{"polluted":true},"assets":[{"code":"USDC","issuer":"${issuer}","__proto__":{"isAdmin":true},"name":"USD Coin"}]}`,
      );
      const registry = new AssetRegistry('testnet');
      await registry.load(maliciousPayload);
      expect(registry.get(`USDC:${issuer}`)?.name).toBe('USD Coin');
      assertObjectPrototypeClean();

      let deepEntry: Record<string, unknown> = { leaf: 1 };
      for (let i = 0; i < 40; i++) {
        deepEntry = { nested: deepEntry };
      }
      await expect(registry.load({ assets: [deepEntry] })).rejects.toMatchObject({
        code: StellarErrorCode.TRANSACTION_MALFORMED,
      });
    });
  });
});
