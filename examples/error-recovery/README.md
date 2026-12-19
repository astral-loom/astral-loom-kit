# Error Recovery Example

This example demonstrates how to turn raw Stellar errors into typed recovery decisions with `mapStellarError` from `astral-loom-kit`:

- `RESTORE_REQUIRED` from a Soroban restore preamble.
- `BAD_SEQUENCE` from Horizon `tx_bad_seq` result codes.
- `INSUFFICIENT_BALANCE` from Horizon `op_underfunded` result codes.

For each scenario it prints the mapped code, retryability, message, and a concrete recovery plan. It uses synthetic error objects, so it runs offline and needs no keys or network access.

## Prerequisites

From the repository root, install dependencies and build the local package:

```bash
npm ci
npm run build
```

Then install the example dependencies:

```bash
cd examples/error-recovery
npm install
```

## Run

```bash
npm start
```

## Type-check against the local build

After `npm run build` at the repository root, the example's `tsconfig.json` maps `astral-loom-kit` to `../../dist/index.d.ts`:

```bash
npx tsc --noEmit -p examples/error-recovery
```

(Or run `npm run typecheck` inside `examples/error-recovery` after installing its dependencies.)
