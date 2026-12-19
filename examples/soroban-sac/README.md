# Soroban SAC Example

This example shows how to work with a Stellar Asset Contract (SAC) using `astral-loom-kit`:

1. Derive the SAC contract ID for XLM or a custom Stellar asset on testnet.
2. Read the SAC `decimals` and `balance` methods through `readContract`.
3. Convert a human-readable amount with `parseTokenAmount`.
4. Build, simulate, and assemble an unsigned `transfer` transaction with `prepareContractTx`.

The example never asks for or stores a secret key. It prints the unsigned transaction XDR for your wallet or signing service to approve.

## Prerequisites

From the repository root, install dependencies and build the local package that this example imports:

```bash
npm ci
npm run build
```

Then install the example dependencies:

```bash
cd examples/soroban-sac
npm install
```

## Run

Set a funded testnet public key. `STELLAR_DESTINATION` defaults to `STELLAR_SOURCE` when omitted:

```bash
STELLAR_SOURCE=G... \
STELLAR_DESTINATION=G... \
TRANSFER_AMOUNT=1 \
npm start
```

For a non-native asset, also set `ASSET_CODE` and `ASSET_ISSUER`:

```bash
STELLAR_SOURCE=G... \
STELLAR_DESTINATION=G... \
ASSET_CODE=USDC \
ASSET_ISSUER=G... \
TRANSFER_AMOUNT=5 \
npm start
```

## Type-check against the local build

After `npm run build` at the repository root, the example's `tsconfig.json` maps `astral-loom-kit` to `../../dist/index.d.ts`:

```bash
npx tsc --noEmit -p examples/soroban-sac
```

(Or run `npm run typecheck` inside `examples/soroban-sac` after installing its dependencies.)

## Note

The transfer is simulated against testnet RPC and is not submitted. A trustline is still required for the recipient of a non-native asset. Sign the prepared XDR with your wallet and submit it through `submitAndPollTx` when you are ready.
