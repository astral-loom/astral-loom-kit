import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'network/index': 'src/network/index.ts',
    'errors/index': 'src/errors/index.ts',
    'transactions/index': 'src/transactions/index.ts',
    'wallets/index': 'src/wallets/index.ts',
    'soroban/index': 'src/soroban/index.ts',
    testing: 'src/testing/index.ts',
    'react/index': 'src/react/index.ts',
  },
  format: ['cjs', 'esm'],
  dts: true,
  splitting: false,
  minify: true,
  sourcemap: true,
  clean: true,
  external: ['react', 'react-dom', 'react/jsx-runtime'],
});
