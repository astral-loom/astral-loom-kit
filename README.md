<div align="center">
  <h1>🧵 Astral Loom Kit</h1>
  <p><strong>Core TypeScript SDK wrapping <code>@stellar/stellar-sdk</code> into ergonomic Stellar &amp; Soroban developer utilities.</strong></p>

[![npm version](https://img.shields.io/npm/v/astral-loom-kit.svg)](https://www.npmjs.com/package/astral-loom-kit)
[![CI](https://github.com/astral-loom/astral-loom-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/astral-loom/astral-loom-kit/actions/workflows/ci.yml)
[![CodeQL](https://github.com/astral-loom/astral-loom-kit/actions/workflows/codeql.yml/badge.svg)](https://github.com/astral-loom/astral-loom-kit/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Telegram](https://img.shields.io/badge/Telegram-Join%20Chat-2CA5E0?logo=telegram&logoColor=white)](https://t.me/+G91vPNmPa-diM2U8)

🌐 Website: https://astral-loom-site.vercel.app
</div>

---

## 📖 Overview

`astral-loom-kit` is a TypeScript toolkit for Stellar and Soroban dApp developers. It layers typed, higher-level workflows on top of `@stellar/stellar-sdk` so teams don't have to re-implement wallet adapters, Soroban RPC simulation/assembly/polling loops, transaction builders, or error mapping on every project.

### 🏗️ Modules

1. **Wallets (`src/wallets/`):** Unified `WalletAdapter` interface with adapters for **Freighter**, **Albedo**, and **xBull** (`FreighterAdapter`, `AlbedoAdapter`, `XBullAdapter`).
2. **Soroban Smart Contracts (`src/soroban/`):** End-to-end Soroban RPC workflow — typed `jsToScVal` / `scValToJs`, `buildInvokeContractTx`, `simulateContractCall`, `readContract`, `prepareContractTx` (simulate + assemble footprint/fees), and `submitAndPollTx`.
3. **Transactions (`src/transactions/`):** Safe builders for `buildPayment`, `buildCreateAccount`, `buildTrustline`, `buildBatchPayment`, `buildPathPayment`, and `buildAndSignTransaction` with configurable timeouts (180s default) and memos.
4. **Networks (`src/network/`):** Presets for `mainnet`, `testnet`, and `futurenet` with custom URL overrides, `switchNetwork` (Horizon), `createSorobanServer` (Soroban RPC), and `fundTestnetAccount` (Friendbot).
5. **Errors (`src/errors/`):** `StellarKitError` (a typed `Error` subclass) and `mapStellarError` mapping Horizon `result_codes`, Stellar SDK v17 `TransactionFailedError`, Soroban RPC restore/resource/host errors, and wallet rejections.

### 🌍 Ecosystem Architecture

Astral Loom is a modular suite of three independently installable packages built on top of `@stellar/stellar-sdk`:

```mermaid
flowchart TD
    Stellar[Stellar Network]
    Horizon[Horizon API]
    Soroban[Soroban RPC]

    Stellar --- Horizon
    Stellar --- Soroban

    SDK(("@stellar/stellar-sdk"))
    Horizon --> SDK
    Soroban --> SDK

    subgraph Astral Loom Ecosystem
        Kit[astral-loom-kit<br/>TypeScript SDK]
        CLI[astral-loom-cli<br/>Developer CLI]
        Widgets[astral-loom-widgets<br/>React UI Components]
    end

    SDK --> Kit
    SDK --> CLI
    SDK --> Widgets

    Wallets[Browser Wallets<br/>Freighter, Albedo, xBull]
    Wallets -.->|WalletAdapter| Kit

    classDef official fill:#e3f2fd,stroke:#1565c0,stroke-width:2px,color:#000
    classDef loom fill:#f3e5f5,stroke:#7b1fa2,stroke-width:2px,color:#000

    class SDK official
    class Kit,CLI,Widgets loom
```

---

## 🚀 Quick Start

### 1. Installation

```bash
npm install astral-loom-kit @stellar/stellar-sdk
```

Install optional wallet peer dependencies for the wallets you use:

```bash
npm install @stellar/freighter-api @albedo-link/intent
```

### 2. Connect & Sign with Any Wallet

```typescript
import {
  FreighterAdapter,
  AlbedoAdapter,
  XBullAdapter,
  buildPayment,
  buildAndSignTransaction,
} from 'astral-loom-kit';

const adapter = new FreighterAdapter();
// Or: new AlbedoAdapter() / new XBullAdapter()

const publicKey = await adapter.connect();

const { signedXdr } = await buildAndSignTransaction({
  network: 'testnet',
  adapter,
  build: () =>
    buildPayment({
      source: publicKey,
      sourceSequence: '1234567890',
      destination: 'GB...DESTINATION_ID',
      assetCode: 'XLM',
      amount: '10.5',
      network: 'testnet',
    }),
});
```

### 3. Read, Prepare & Submit Soroban Contract Calls

```typescript
import { readContract, prepareContractTx, submitAndPollTx, jsToScVal } from 'astral-loom-kit';

// 1. Read-only contract call (simulates and decodes ScVal -> JS automatically)
const balance = await readContract<bigint>({
  contractId: 'C...',
  method: 'balance',
  args: [jsToScVal('GA...ACCOUNT', 'address')],
  network: 'testnet',
});

// 2. State-mutating call: build, simulate, and assemble footprint + resource fees
const preparedTx = await prepareContractTx({
  contractId: 'C...',
  method: 'transfer',
  args: [
    jsToScVal('GA...FROM', 'address'),
    jsToScVal('GB...TO', 'address'),
    jsToScVal(1000n, 'i128'),
  ],
  source: 'GA...FROM',
  sourceSequence: '1234567890',
  network: 'testnet',
});

// 3. Sign with a WalletAdapter, then submit and poll until ledger confirmation
const signedXdr = await adapter.signTransaction(preparedTx, 'testnet');
const receipt = await submitAndPollTx({
  transaction: signedXdr,
  network: 'testnet',
});
console.log('Confirmed in ledger:', receipt.ledger, receipt.hash);
```

### 4. Structured Error Handling

```typescript
import { mapStellarError, StellarErrorCode, StellarKitError } from 'astral-loom-kit';

try {
  // ... any SDK, Horizon, Soroban RPC, or wallet call
} catch (error) {
  const mapped: StellarKitError = mapStellarError(error);
  if (mapped.code === StellarErrorCode.RESTORE_REQUIRED) {
    console.error('Archived Soroban entry needs restoration first.');
  } else {
    console.error(`[${mapped.code}] ${mapped.message}`);
  }
}
```

---

## 💡 Examples

All examples are runnable TypeScript projects. Build the local package first with `npm ci && npm run build`, then install dependencies inside the example folder and run `npm start`.

- [`examples/simple-payment/`](examples/simple-payment/): network configuration, transaction building, and error mapping.
- [`examples/soroban-sac/`](examples/soroban-sac/): read SAC decimals and balance, then prepare an unsigned SAC transfer for wallet signing. Set `STELLAR_SOURCE` (and optionally `STELLAR_DESTINATION`, `ASSET_CODE`, `ASSET_ISSUER`, `TRANSFER_AMOUNT`) before `npm start`.
- [`examples/multisig-treasury/`](examples/multisig-treasury/): build a 2-of-3 treasury payment, collect signatures, and verify the signing threshold. Runs offline with ephemeral keys via `npm start`.
- [`examples/error-recovery/`](examples/error-recovery/): map and recover from `RESTORE_REQUIRED`, `BAD_SEQUENCE`, and `INSUFFICIENT_BALANCE` errors. Runs offline via `npm start`.

To type-check an example against the local build:

```bash
npx tsc --noEmit -p examples/soroban-sac
npx tsc --noEmit -p examples/multisig-treasury
npx tsc --noEmit -p examples/error-recovery
```

---

## 🤝 Community & Maintainers

Please read our [Code of Conduct](CODE_OF_CONDUCT.md) and [Security Policy](SECURITY.md) before participating.

- **Telegram**: [Join our Telegram group](https://t.me/+G91vPNmPa-diM2U8)
- **Maintainers**: [@Temmy2026](https://github.com/Temmy2026), [@Olasunkanmi975](https://github.com/Olasunkanmi975)

## 🛠️ Contributing

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for local setup, formatting, type-checking, and testing instructions.

[![Contributors](https://contrib.rocks/image?repo=astral-loom/astral-loom-kit&v=2)](https://github.com/astral-loom/astral-loom-kit/graphs/contributors)

## Integration guides

- [Architecture and errors](docs/ARCHITECTURE.md)
- [Soroban calls and restoration](docs/SOROBAN_GUIDE.md)
- [Custom wallet adapters](docs/WALLET_ADAPTERS.md)

## Transaction composition and preconditions

See the [helper guide](docs/TRANSACTION_BUILDERS.md) for API examples, validation rules and transaction semantics.

## Account accounting, timebounds and signers

See the [helper guide](docs/ACCOUNT_AND_SIGNER_HELPERS.md) for API examples, validation rules and transaction semantics.

## Classic operation builders

Build sponsored accounts and trustlines, revoke all seven sponsorship target types,
provide or withdraw AMM liquidity with canonical asset ordering, and use issuer
clawback and trustline flag controls. All builders return unsigned transactions
with the common memo, fee, timeout and CAP-21 options. See
[the classic operation builder guide](docs/CLASSIC_OPERATION_BUILDERS.md) for API
shapes, source accounts, exact amount/price units and signing requirements.
