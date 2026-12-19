import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const exampleNames = ['soroban-sac', 'multisig-treasury', 'error-recovery'];

describe('runnable examples', () => {
  it('ships README, tsconfig, and index files for every documented example', () => {
    for (const name of exampleNames) {
      const dir = resolve(root, 'examples', name);
      expect(existsSync(resolve(dir, 'README.md')), `${name}/README.md`).toBe(true);
      expect(existsSync(resolve(dir, 'tsconfig.json')), `${name}/tsconfig.json`).toBe(true);
      expect(existsSync(resolve(dir, 'index.ts')), `${name}/index.ts`).toBe(true);

      const tsconfig = JSON.parse(readFileSync(resolve(dir, 'tsconfig.json'), 'utf8')) as {
        compilerOptions?: { paths?: Record<string, string[]> };
      };
      expect(tsconfig.compilerOptions?.paths?.['astral-loom-kit']).toContain(
        '../../dist/index.d.ts',
      );

      const readme = readFileSync(resolve(dir, 'README.md'), 'utf8');
      expect(readme).toMatch(/npm run build/i);
      expect(readme).toMatch(/tsc --noEmit/i);
    }
  });

  it('links all runnable examples from the root README', () => {
    const rootReadme = readFileSync(resolve(root, 'README.md'), 'utf8');
    expect(rootReadme).toContain('examples/simple-payment/');
    for (const name of exampleNames) {
      expect(rootReadme).toContain(`examples/${name}/`);
    }
  });
});
