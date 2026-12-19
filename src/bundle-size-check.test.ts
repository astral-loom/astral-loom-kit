import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  BUNDLE_BUDGETS_KB,
  DEFAULT_BUNDLE_BUDGET_KB,
  EXTERNAL_PEER_DEPENDENCIES,
  checkBundleSize,
  formatBundleReport,
  measureBundleEntry,
} from '../scripts/check-bundle-size';
import { StellarErrorCode, StellarKitError, mapStellarError } from './errors';


function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const tempDirs: string[] = [];

function createDistFixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'astral-loom-bundle-'));
  tempDirs.push(dir);
  for (const [relativePath, contents] of Object.entries(files)) {
    const filePath = join(dir, relativePath);
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, contents);
  }
  return dir;
}

const externalImportsFixture = `
import { Horizon } from "@stellar/stellar-sdk";
const loadFreighter = () => import("@stellar/freighter-api");
const loadAlbedo = () => import("@albedo-link/intent");
export { Horizon, loadFreighter, loadAlbedo };
`;

const validSourceMap = JSON.stringify({
  version: 3,
  sources: ['../src/index.ts'],
  mappings: '',
});

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('bundle size check', () => {
  it('documents positive gzipped budgets for built entries', () => {
    expect(EXTERNAL_PEER_DEPENDENCIES).toEqual([
      '@stellar/stellar-sdk',
      '@stellar/freighter-api',
      '@albedo-link/intent',
    ]);
    expect(BUNDLE_BUDGETS_KB['index.mjs']).toBeGreaterThan(0);
    expect(BUNDLE_BUDGETS_KB['index.js']).toBeGreaterThan(0);
    const indexBudget = BUNDLE_BUDGETS_KB['index.mjs'];
    if (indexBudget === undefined) throw new Error('Missing index.mjs bundle budget');
    expect(DEFAULT_BUNDLE_BUDGET_KB).toBeGreaterThan(indexBudget);
  });

  it('measures raw and gzipped bytes and enforces the gzip budget boundary', () => {
    const distDir = createDistFixture({
      'index.mjs': `// ${'a'.repeat(4096)}\n`,
    });

    const passing = measureBundleEntry(distDir, 'index.mjs', 1024);
    expect(passing.rawBytes).toBeGreaterThan(4096);
    expect(passing.gzipBytes).toBeLessThan(passing.rawBytes);
    expect(passing.gzipKb).toBeCloseTo(passing.gzipBytes / 1024, 5);
    expect(passing.passed).toBe(true);

    const failing = measureBundleEntry(distDir, 'index.mjs', (passing.gzipBytes - 1) / 1024);
    expect(failing.passed).toBe(false);

    const exact = measureBundleEntry(distDir, 'index.mjs', passing.gzipBytes / 1024);
    expect(exact.passed).toBe(true);
  });

  it('passes when every dist entry is under budget and peer dependencies stay external', () => {
    const distDir = createDistFixture({
      'index.js': `${externalImportsFixture}\n`,
      'index.js.map': validSourceMap,
      'index.mjs': `${externalImportsFixture}\n`,
      'index.mjs.map': validSourceMap,
      'index.d.ts': 'export {};',
    });

    const report = checkBundleSize(distDir);

    expect(report.passed).toBe(true);
    expect(report.entries.map((entry) => entry.file)).toEqual(['index.js', 'index.mjs']);
    expect(
      report.entries.every(
        (entry) => entry.passed && entry.budgetKb === BUNDLE_BUDGETS_KB[entry.file],
      ),
    ).toBe(true);
    expect(report.budgetViolations).toEqual([]);
    expect(report.externalizationViolations).toEqual([]);

    const formatted = formatBundleReport(report);
    expect(formatted).toContain('Bundle size check');
    expect(formatted).toContain('PASS');
    expect(formatted).toContain('Bundle check passed.');
  });

  it('exits as failed when an entry exceeds its configured gzipped budget', () => {
    const distDir = createDistFixture({
      'index.mjs': externalImportsFixture,
      'index.mjs.map': validSourceMap,
    });

    const report = checkBundleSize(distDir, { budgets: { 'index.mjs': 0.001 } });

    expect(report.passed).toBe(false);
    expect(getTestItem(report.entries, 0).passed).toBe(false);
    expect(report.budgetViolations).toHaveLength(1);
    expect(getTestItem(report.budgetViolations, 0)).toContain('index.mjs');
    expect(getTestItem(report.budgetViolations, 0)).toContain('exceeds the 0.001 KB budget');
    expect(formatBundleReport(report)).toContain('Bundle check failed.');
  });

  it('applies the default budget to entry points without an explicit budget', () => {
    const distDir = createDistFixture({
      'custom.mjs': externalImportsFixture,
      'custom.mjs.map': validSourceMap,
    });

    const report = checkBundleSize(distDir, { budgets: {}, defaultBudgetKb: 0.001 });

    expect(report.passed).toBe(false);
    expect(getTestItem(report.entries, 0).budgetKb).toBe(0.001);
    expect(getTestItem(report.budgetViolations, 0)).toContain('custom.mjs');
  });

  it('flags peer dependencies bundled inline in emitted code or source maps', () => {
    const distDir = createDistFixture({
      'index.mjs': `${externalImportsFixture}\n// node_modules/@stellar/stellar-sdk/lib/index.js\n`,
      'index.mjs.map': JSON.stringify({
        version: 3,
        sources: ['../node_modules/@albedo-link/intent/dist/index.js'],
        mappings: '',
      }),
    });

    const report = checkBundleSize(distDir);

    expect(report.passed).toBe(false);
    expect(
      report.externalizationViolations.some((violation) =>
        violation.includes('"@stellar/stellar-sdk" appears to be bundled inline'),
      ),
    ).toBe(true);
    expect(
      report.externalizationViolations.some(
        (violation) =>
          violation.includes('index.mjs.map') &&
          violation.includes('"@albedo-link/intent" is bundled inline'),
      ),
    ).toBe(true);
    expect(formatBundleReport(report)).toContain('Externalization violations:');
  });

  it('flags missing external references and unreadable source maps', () => {
    const distDir = createDistFixture({
      'index.mjs': 'import { Horizon } from "@stellar/stellar-sdk";\nexport { Horizon };\n',
      'index.mjs.map': '{ not valid json',
    });

    const report = checkBundleSize(distDir);

    expect(report.passed).toBe(false);
    expect(
      report.externalizationViolations.some((violation) =>
        violation.includes('source map could not be parsed as JSON'),
      ),
    ).toBe(true);
    expect(
      report.externalizationViolations.some((violation) =>
        violation.includes('"@stellar/freighter-api" is not referenced'),
      ),
    ).toBe(true);
    expect(
      report.externalizationViolations.some((violation) =>
        violation.includes('"@albedo-link/intent" is not referenced'),
      ),
    ).toBe(true);
  });

  it('fails cleanly when the dist directory is empty', () => {
    const distDir = createDistFixture({});
    const report = checkBundleSize(distDir);

    expect(report.passed).toBe(false);
    expect(report.entries).toEqual([]);
    expect(getTestItem(report.budgetViolations, 0)).toContain('No bundle entry points');
  });

  it('throws when dist is missing and maps that failure to a StellarKitError', () => {
    const missingDir = join(tmpdir(), 'astral-loom-bundle-missing-dir');

    let thrown: unknown;
    try {
      checkBundleSize(missingDir);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    const mapped = mapStellarError(thrown);
    expect(mapped).toBeInstanceOf(StellarKitError);
    expect(mapped.code).toBe(StellarErrorCode.UNKNOWN_ERROR);
    expect(mapped.message).toContain('Run "npm run build" first');
  });
});
