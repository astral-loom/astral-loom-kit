# Following a request through the kit

Import from `astral-loom-kit`. The package entry point re-exports module barrels.
A transaction crosses three boundaries. The application selects a network and
operation, the wallet approves an envelope, and the RPC node reports inclusion.

```mermaid
flowchart TD
  app["Application"] --> root["src/index.ts"]
  root --> tx["Transactions and validation"]
  root --> sc["Soroban helpers"]
  root --> wa["Wallet adapters"]
  root --> storage["Storage and JSON"]
  sc --> tx
  sc --> net["Network configuration"]
  wa --> net
  sc --> err["Error mapper"]
  wa --> err
  net --> sdk["Stellar SDK"]
```

## Where a change belongs

- Network configuration owns passphrases and transport defaults. Pass a server
  into Soroban helpers for tests. Keep the selected network consistent with the signer.
- Transactions build envelopes. Soroban adds simulation and assembly. A builder
  must never trigger an extension prompt. See the [call lifecycle](SOROBAN_GUIDE.md).
- [Wallet adapters](WALLET_ADAPTERS.md) isolate provider-specific return shapes.
  Load optional providers on demand so a server-side import works without a browser.
- Storage handles serialization. A JSON snapshot cannot replace the signed XDR.
  Keep signing keys outside application storage.

Import sibling modules directly inside the library to avoid cycles through the
public entry point. Put new error codes in the mapper and test them at the
boundary where the caller sees them.

## Handling failures

The mapper preserves an existing `StellarKitError`. It checks restoration and
simulation responses, SDK result codes and Horizon errors before falling back
to messages. Handle a cancelled prompt locally and propagate other failures.
Avoid logging `originalError` because it may contain request details.

```ts
import { mapStellarError, StellarErrorCode } from 'astral-loom-kit';

export function handleWalletFailure(cause: unknown) {
  const error = mapStellarError(cause);
  if (error.code === StellarErrorCode.USER_REJECTED) return 'cancelled';
  throw error;
}
```
