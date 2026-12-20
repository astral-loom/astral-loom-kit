# Wallet adapter conformance suite

`runWalletAdapterConformanceSuite(name, factory)` checks that a `WalletAdapter`
keeps the shared contract expected by `astral-loom-kit`.

The suite verifies:

- `isConnected()` resolves to a boolean and never throws.
- `getPublicKey()` resolves to `string | null` and never throws.
- `connect()` resolves to a string or rejects with `StellarKitError`.
- `signTransaction()` rejects invalid networks with `StellarKitError`.
- Wallet failures reject with `StellarKitError`, never a raw `Error`.
- `disconnect()` never throws.

## Run it for a third-party adapter

Add a test file in your project:

```ts
import { runWalletAdapterConformanceSuite } from 'astral-loom-kit/src/wallets/conformance.test';
import { MyWalletAdapter } from './my-wallet-adapter';

runWalletAdapterConformanceSuite('MyWalletAdapter', () => new MyWalletAdapter());
```

Run it with Vitest. Mock the wallet SDK in your test file so the connection
and signing paths fail in a controlled way. Every failure path must map to
`StellarKitError` with an appropriate `StellarErrorCode`.
