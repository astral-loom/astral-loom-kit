import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../..');
const require = createRequire(import.meta.url);

interface ExportTarget {
  import: { types: string; default: string };
  require: { types: string; default: string };
}

interface PackageJson {
  sideEffects?: boolean;
  exports?: Record<string, ExportTarget>;
}

const pkg = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')) as PackageJson;

const EXPECTED_SUBPATHS = [
  '.',
  './network',
  './errors',
  './transactions',
  './wallets',
  './soroban',
  './react',
] as const;

const RUNTIME_IMPORTABLE_SUBPATHS = [
  '.',
  './network',
  './errors',
  './transactions',
  './wallets',
  './soroban',
] as const;

describe('package subpath exports', () => {
  it('declares sideEffects: false and all required subpath exports in package.json', () => {
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.exports).toBeDefined();
    for (const subpath of EXPECTED_SUBPATHS) {
      const entry = pkg.exports?.[subpath];
      expect(entry, `missing export entry for ${subpath}`).toBeDefined();
      expect(entry?.import.default).toMatch(/\.mjs$/);
      expect(entry?.import.types).toMatch(/\.d\.mts$/);
      expect(entry?.require.default).toMatch(/\.js$/);
      expect(entry?.require.types).toMatch(/\.d\.ts$/);
    }
  });

  it('emits ESM, CJS, and declaration artifacts on disk for every declared subpath', () => {
    for (const subpath of EXPECTED_SUBPATHS) {
      const entry = pkg.exports![subpath]!;
      expect(existsSync(resolve(repoRoot, entry.import.default))).toBe(true);
      expect(existsSync(resolve(repoRoot, entry.import.types))).toBe(true);
      expect(existsSync(resolve(repoRoot, entry.require.default))).toBe(true);
      expect(existsSync(resolve(repoRoot, entry.require.types))).toBe(true);
    }
  });

  it('resolves every runtime subpath cleanly in both ESM and CommonJS', async () => {
    for (const subpath of RUNTIME_IMPORTABLE_SUBPATHS) {
      const entry = pkg.exports![subpath]!;
      const esmPath = pathToFileURL(resolve(repoRoot, entry.import.default)).href;
      const cjsPath = resolve(repoRoot, entry.require.default);

      const esmMod = (await import(esmPath)) as Record<string, unknown>;
      const cjsMod = require(cjsPath) as Record<string, unknown>;

      expect(Object.keys(esmMod).length).toBeGreaterThan(0);
      expect(Object.keys(cjsMod).length).toBeGreaterThan(0);
    }
  });

  it('preserves all key public symbols on the root barrel export', async () => {
    const rootEntry = pkg.exports!['.']!;
    const esmRoot = (await import(
      pathToFileURL(resolve(repoRoot, rootEntry.import.default)).href
    )) as Record<string, unknown>;

    const expectedSymbols = [
      'getNetwork',
      'switchNetwork',
      'createSorobanServer',
      'mapStellarError',
      'StellarKitError',
      'StellarErrorCode',
      'buildPayment',
      'FreighterAdapter',
      'readContract',
      'prepareContractTx',
      'submitAndPollTx',
      'invokeContractWithWallet',
      'createStellarStore',
    ];

    for (const symbol of expectedSymbols) {
      expect(esmRoot[symbol], `root export missing ${symbol}`).toBeDefined();
    }
  });
});
