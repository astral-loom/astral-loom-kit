# Multisig Treasury Example

This example demonstrates a 2-of-3 multisig treasury payment with `astral-loom-kit`:

1. Build a payment transaction with `buildPayment`.
2. Collect signatures from two of the three signers.
3. Verify the collected signer weight against the 2-of-3 threshold using the transaction hash and each signer's public key.
4. Print the signed transaction XDR.

The example generates ephemeral Ed25519 keypairs in memory so it runs offline. It does not contain hardcoded secret keys and never writes secret seeds to disk.

## Prerequisites

From the repository root, install dependencies and build the local package:

```bash
npm ci
npm run build
```

Then install the example dependencies:

```bash
cd examples/multisig-treasury
npm install
```

## Run

```bash
npm start
```

You should see `Threshold met: true` along with the signer public keys and signed transaction XDR.

## Type-check against the local build

After `npm run build` at the repository root, the example's `tsconfig.json` maps `astral-loom-kit` to `../../dist/index.d.ts`:

```bash
npx tsc --noEmit -p examples/multisig-treasury
```

(Or run `npm run typecheck` inside `examples/multisig-treasury` after installing its dependencies.)

## Production notes

In a real treasury, read signer weights and thresholds from the on-chain account configuration, for example with `fetchAccountSummary`, and collect signatures from independent signers or wallets. Never reuse generated demo keys for real funds. Re-verify the threshold after every new signature and before submitting the transaction.
