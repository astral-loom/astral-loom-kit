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

1. **Wallets (`src/wallets/`):** Unified `WalletAdapter` interface with adapters for **Freighter**, **Albedo**, and **xBull** (`FreighterAdapter`, `AlbedoAdapter`, `XBullAdapter`). `WalletConnectAdapter` (mobile wallets) and `KeypairAdapter` (server-side signing) implement the same interface, and `WalletManager` with `WalletSessionStore` handles discovery, switching and auto-reconnect.
2. **Soroban Smart Contracts (`src/soroban/`):** End-to-end Soroban RPC workflow — typed `jsToScVal` / `scValToJs`, `buildInvokeContractTx`, `simulateContractCall`, `readContract`, `prepareContractTx` (simulate + assemble footprint/fees), and `submitAndPollTx`.
3. **Transactions (`src/transactions/`):** Safe builders for `buildPayment`, `buildCreateAccount`, `buildTrustline`, `buildBatchPayment`, `buildPathPayment`, and `buildAndSignTransaction` with configurable timeouts (180s default) and memos.
4. **Networks (`src/network/`):** Presets for `mainnet`, `testnet`, and `futurenet` with custom URL overrides, `switchNetwork` (Horizon), `createSorobanServer` (Soroban RPC), and `fundTestnetAccount` (Friendbot).
5. **Errors (`src/errors/`):** `StellarKitError` (a typed `Error` subclass) and `mapStellarError` mapping Horizon `result_codes`, Stellar SDK v17 `TransactionFailedError`, Soroban RPC restore/resource/host errors, and wallet rejections.
6. **React (`src/react/`):** Optional `astral-loom-kit/react` subpath with `StellarProvider`, `useStellarContext`, and `useStellarNetwork` for shared network state, custom endpoint overrides, atomic Horizon/Soroban server switching, and wallet network mismatch detection. React is an optional peer dependency and is never imported by the core entry point.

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

React integration is published from the optional `astral-loom-kit/react` subpath. Install `react` (`>=18`) when using it:

```bash
npm install react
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

To share repeated reads, create a `new LoomRequestCache({ maxEntries: 100, ttlMs: 5000 })` and pass the same instance as `cache` to each `readContract` call. After a write, use `cache.invalidate('readContract:testnet:')` to clear that network or `cache.invalidate()` to clear all reads. For Horizon reads, use `cache.getOrLoad(key, load, ttlMs)` with a key that includes the network, endpoint and query. A zero TTL shares only pending requests.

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

### 5. React Network Switching & Wallet Mismatch Detection

```tsx
import { StellarProvider, useStellarNetwork } from 'astral-loom-kit/react';
import type { FreighterAdapter } from 'astral-loom-kit';

const networkOverrides = {
  testnet: {
    url: 'https://horizon-testnet.example.com',
    rpcUrl: 'https://soroban-testnet.example.com',
  },
};

function NetworkStatus() {
  const {
    network,
    config,
    setNetwork,
    walletNetwork,
    isNetworkMismatch,
    availableNetworks,
  } = useStellarNetwork();

  return (
    <div>
      <select value={network} onChange={(event) => setNetwork(event.target.value as typeof network)}>
        {availableNetworks.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      <p>Horizon: {config.url}</p>
      {isNetworkMismatch && (
        <p>
          Your wallet is on {walletNetwork}, but this app is configured for {config.networkPassphrase}.
        </p>
      )}
    </div>
  );
}

export function App({ wallet }: { wallet: FreighterAdapter }) {
  return (
    <StellarProvider
      defaultNetwork="testnet"
      networkOverrides={networkOverrides}
      activeWallet={wallet}
    >
      <NetworkStatus />
    </StellarProvider>
  );
}
```

`useStellarNetwork()` exposes `{ network, config, setNetwork, walletNetwork, isNetworkMismatch, availableNetworks }` (plus mapped `walletNetworkError` and `refreshWalletNetwork`). Wallet network is re-checked whenever the active wallet or selected dApp network changes. Custom adapters can report their network through `getNetwork()` / `getWalletNetwork()`, or the provider accepts an explicit `walletNetwork` prop or `getWalletNetwork` resolver.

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
- [Security model and pre-mainnet checklist](docs/SECURITY_MODEL.md)
## Testing utilities

`astral-loom-kit/testing` ships in-memory test doubles for wallet adapters, Soroban RPC, and Horizon. The subpath is built separately from the main entry point so mocks never inflate production bundles.

### MockWalletAdapter

```typescript
import { MockWalletAdapter } from 'astral-loom-kit/testing';
import { Keypair } from '@stellar/stellar-sdk';

const wallet = new MockWalletAdapter({ keypair: Keypair.random() });
wallet.rejectNext('signTransaction', new Error('User rejected the request'));

const publicKey = await wallet.connect();

try {
  await wallet.signTransaction(transaction, 'testnet');
} catch (error) {
  // StellarKitError with code USER_REJECTED
}

expect(wallet.calls.map((call) => call.method)).toContain('signTransaction');
```

Configure latency with `latencyMs: 50` or a per-method map, configure rejections in the constructor or with `rejectNext` / `rejectAll`, and inspect calls with `calls`, `getCalls`, `wasCalled`, and `callCount`. Signed envelopes use the provided `keypair`, so signatures verify against its public key.

### MockSorobanServer

```typescript
import { MockSorobanServer } from 'astral-loom-kit/testing';
import { jsToScVal, readContract, submitAndPollTx } from 'astral-loom-kit';

const server = new MockSorobanServer({
  simulation: { status: 'success', retval: jsToScVal(500n, 'i128') },
  pollResponses: [{ status: 'NOT_FOUND' }, { status: 'SUCCESS', ledger: 1234 }],
});

const balance = await readContract<bigint>({
  contractId: 'C...',
  method: 'balance',
  network: 'testnet',
  server,
});

const receipt = await submitAndPollTx({
  transaction: signedXdr,
  network: 'testnet',
  server,
  pollIntervalMs: 0,
});
```

Simulations support `'success'`, `'restore'`, and `'error'` statuses. Script responses with `simulation`, `queueSimulation`, `setSimulation`, `pollResponses`, `pollStatuses` (for example `['NOT_FOUND', 'SUCCESS']`), or the queue helper methods. The mock extends `rpc.Server`, so it can be passed directly to `readContract`, `prepareContractTx`, and `submitAndPollTx`.

### MockHorizonServer

```typescript
import { MockHorizonServer } from 'astral-loom-kit/testing';

const horizon = new MockHorizonServer({
  ledger: 500,
  accounts: {
    'G...ACCOUNT': {
      sequence: '42',
      balances: [{ balance: '1000.0000000', asset_type: 'native' }],
    },
  },
  feeStats: { last_ledger: '500' },
  operations: [{ id: 'op-1', type: 'payment', transaction_hash: 'tx-1' }],
  submitTransaction: { successful: true },
});

const account = await horizon.loadAccount('G...ACCOUNT');
const stats = await horizon.feeStats();
const page = await horizon.operations().forAccount('G...ACCOUNT').call();
const result = await horizon.submitTransaction(signedTx);
```

Configure accounts, balances, fee stats, operations, errors, and submit responses (single values, queues, or handlers). Operations support `forAccount`, `forLedger`, `forTransaction`, `includeFailed`, `limit`, `order`, `cursor`, and `call`. Thrown errors remain raw so the code under test can map them through `mapStellarError`.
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
