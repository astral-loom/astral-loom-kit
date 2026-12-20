import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

/** Peer dependencies that must always remain external to the built bundles. */
export const EXTERNAL_PEER_DEPENDENCIES = [
  '@stellar/stellar-sdk',
  '@stellar/freighter-api',
  '@albedo-link/intent',
] as const;

/**
 * Maximum gzipped size (in KB) for each built entry point.
 * Keep these budgets in sync with CONTRIBUTING.md.
 */
export const BUNDLE_BUDGETS_KB: Record<string, number> = {
  'index.mjs': 80,
  'index.js': 80,
};

/** Budget applied to built entry points that do not have an explicit entry above. */
export const DEFAULT_BUNDLE_BUDGET_KB = 85;

export interface BundleEntryMeasurement {
  /** Entry file name relative to the dist directory, e.g. `index.mjs`. */
  file: string;
  /** Uncompressed file size in bytes. */
  rawBytes: number;
  /** Gzipped file size in bytes (level 9). */
  gzipBytes: number;
  /** Gzipped file size in KiB. */
  gzipKb: number;
  /** Configured gzipped budget in KiB. */
  budgetKb: number;
  /** Whether the entry is within its gzipped budget. */
  passed: boolean;
}

export interface BundleSizeCheckOptions {
  /** Per-entry gzipped budgets in KiB. Defaults to `BUNDLE_BUDGETS_KB`. */
  budgets?: Record<string, number>;
  /** Fallback gzipped budget in KiB for entries not listed in `budgets`. */
  defaultBudgetKb?: number;
  /** Peer dependencies that must stay external. Defaults to `EXTERNAL_PEER_DEPENDENCIES`. */
  externalDependencies?: readonly string[];
}

export interface BundleSizeCheckReport {
  passed: boolean;
  distDir: string;
  entries: BundleEntryMeasurement[];
  budgetViolations: string[];
  externalizationViolations: string[];
}

interface SourceMapLike {
  sources?: unknown;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isBundleEntry(fileName: string): boolean {
  return fileName.endsWith('.mjs') || fileName.endsWith('.js');
}

function collectBundleEntries(distDir: string): string[] {
  return readdirSync(distDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && isBundleEntry(entry.name))
    .map((entry) => entry.name)
    .sort();
}

function extractModuleSpecifiers(source: string): Set<string> {
  const specifiers = new Set<string>();
  const patterns = [
    /\bfrom\s*["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      if (match[1]) {
        specifiers.add(match[1]);
      }
    }
  }
  return specifiers;
}

function containsNodeModulesPath(text: string, dependency: string): boolean {
  const pattern = new RegExp(`node_modules/${escapeRegExp(dependency)}(?:/|["'\\s)])`);
  return pattern.test(text);
}

function readSourceMap(
  distDir: string,
  entryFile: string,
  violations: string[],
): SourceMapLike | null {
  const mapPath = join(distDir, `${entryFile}.map`);
  if (!existsSync(mapPath)) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(mapPath, 'utf8'));
    if (parsed && typeof parsed === 'object') {
      return parsed as SourceMapLike;
    }
    violations.push(`${entryFile}.map: source map is not a JSON object.`);
    return null;
  } catch {
    violations.push(`${entryFile}.map: source map could not be parsed as JSON.`);
    return null;
  }
}

function checkExternalization(
  distDir: string,
  entries: string[],
  dependencies: readonly string[],
): string[] {
  const violations: string[] = [];
  const referencedSpecifiers = new Set<string>();

  for (const entry of entries) {
    const source = readFileSync(join(distDir, entry), 'utf8');
    for (const specifier of extractModuleSpecifiers(source)) {
      referencedSpecifiers.add(specifier);
    }

    for (const dependency of dependencies) {
      if (containsNodeModulesPath(source, dependency)) {
        violations.push(`${entry}: peer dependency "${dependency}" appears to be bundled inline.`);
      }
    }

    const sourceMap = readSourceMap(distDir, entry, violations);
    if (sourceMap && Array.isArray(sourceMap.sources)) {
      const bundledSources = sourceMap.sources.filter((sourcePath): sourcePath is string => {
        return typeof sourcePath === 'string';
      });
      for (const dependency of dependencies) {
        if (bundledSources.some((sourcePath) => containsNodeModulesPath(sourcePath, dependency))) {
          violations.push(
            `${entry}.map: peer dependency "${dependency}" is bundled inline into the output.`,
          );
        }
      }
    }
  }

  for (const dependency of dependencies) {
    const isReferencedExternally = [...referencedSpecifiers].some(
      (specifier) => specifier === dependency || specifier.startsWith(`${dependency}/`),
    );
    if (!isReferencedExternally) {
      violations.push(
        `dist: peer dependency "${dependency}" is not referenced as an external module import.`,
      );
    }
  }

  return violations;
}

/**
 * Measures a single bundle entry point and compares its gzipped size to its budget.
 */
export function measureBundleEntry(
  distDir: string,
  file: string,
  budgetKb: number,
): BundleEntryMeasurement {
  const contents = readFileSync(join(distDir, file));
  const rawBytes = contents.byteLength;
  const gzipBytes = gzipSync(contents, { level: 9 }).byteLength;
  const gzipKb = gzipBytes / 1024;
  return {
    file,
    rawBytes,
    gzipBytes,
    gzipKb,
    budgetKb,
    passed: gzipBytes <= budgetKb * 1024,
  };
}

/**
 * Runs the bundle-size budget and peer-dependency externalization checks against
 * every `dist/*.mjs` and `dist/*.js` entry point.
 */
export function checkBundleSize(
  distDir: string,
  options: BundleSizeCheckOptions = {},
): BundleSizeCheckReport {
  const resolvedDistDir = resolve(distDir);
  if (!existsSync(resolvedDistDir) || !statSync(resolvedDistDir).isDirectory()) {
    throw new Error(
      `Bundle output directory not found: ${resolvedDistDir}. Run "npm run build" first.`,
    );
  }

  const budgets = options.budgets ?? BUNDLE_BUDGETS_KB;
  const defaultBudgetKb = options.defaultBudgetKb ?? DEFAULT_BUNDLE_BUDGET_KB;
  const externalDependencies = options.externalDependencies ?? EXTERNAL_PEER_DEPENDENCIES;
  const entryFiles = collectBundleEntries(resolvedDistDir);

  const entries = entryFiles.map((file) => {
    const budgetKb = budgets[file] ?? defaultBudgetKb;
    return measureBundleEntry(resolvedDistDir, file, budgetKb);
  });

  const budgetViolations = entries
    .filter((entry) => !entry.passed)
    .map(
      (entry) =>
        `${entry.file}: ${entry.gzipKb.toFixed(2)} KB gzipped exceeds the ${entry.budgetKb} KB budget.`,
    );

  if (entries.length === 0) {
    budgetViolations.push(
      `No bundle entry points (*.mjs or *.js) were found in ${resolvedDistDir}.`,
    );
  }

  const externalizationViolations = checkExternalization(
    resolvedDistDir,
    entryFiles,
    externalDependencies,
  );

  return {
    passed: budgetViolations.length === 0 && externalizationViolations.length === 0,
    distDir: resolvedDistDir,
    entries,
    budgetViolations,
    externalizationViolations,
  };
}

/**
 * Formats a bundle-size check report for terminal output.
 */
export function formatBundleReport(report: BundleSizeCheckReport): string {
  const lines: string[] = [`Bundle size check (${report.distDir})`];
  for (const entry of report.entries) {
    const status = entry.passed ? 'PASS' : 'FAIL';
    lines.push(
      `  ${entry.file.padEnd(16)} ${(entry.rawBytes / 1024).toFixed(2).padStart(7)} KB raw  ` +
        `${entry.gzipKb.toFixed(2).padStart(6)} KB gzip  ` +
        `(budget ${entry.budgetKb} KB) ${status}`,
    );
  }

  if (report.budgetViolations.length > 0) {
    lines.push('Budget violations:');
    for (const violation of report.budgetViolations) {
      lines.push(`  - ${violation}`);
    }
  }

  if (report.externalizationViolations.length > 0) {
    lines.push('Externalization violations:');
    for (const violation of report.externalizationViolations) {
      lines.push(`  - ${violation}`);
    }
  }

  lines.push(report.passed ? 'Bundle check passed.' : 'Bundle check failed.');
  return lines.join('\n');
}

function isDirectExecution(): boolean {
  const entryArg = process.argv[1];
  if (!entryArg) {
    return false;
  }
  const currentFile = resolve(fileURLToPath(import.meta.url));
  const invokedFile = resolve(entryArg);
  if (process.platform === 'win32') {
    return currentFile.toLowerCase() === invokedFile.toLowerCase();
  }
  return currentFile === invokedFile;
}

function main(): void {
  try {
    const distDir = resolve(process.cwd(), process.argv[2] ?? 'dist');
    const report = checkBundleSize(distDir);
    console.log(formatBundleReport(report));
    if (!report.passed) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (isDirectExecution()) {
  main();
}
