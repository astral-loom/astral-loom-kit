# A wallet adapter with an injected provider

Use this adapter for a provider that returns a public key on connection and
signed envelope XDR on approval. The provider owns the keys. Create one adapter
per session so two UI buttons share the same signing guard.

```ts
import { getNetwork, mapStellarError, SigningGuard, type WalletAdapter } from 'astral-loom-kit';
import { StrKey } from '@stellar/stellar-sdk';

export function makeAdapter(provider: {
  connect(): Promise<string>;
  sign(xdr: string, passphrase: string, account: string): Promise<string>;
}): WalletAdapter {
  let account: string | null = null;
  const guard = new SigningGuard();
  return {
    async connect() {
      try {
        const key = await provider.connect();
        if (!StrKey.isValidEd25519PublicKey(key)) throw new Error('Invalid wallet address');
        account = key;
        return key;
      } catch (error) {
        throw mapStellarError(error);
      }
    },
    async getPublicKey() {
      return account;
    },
    async isConnected() {
      return account !== null;
    },
    disconnect() {
      account = null;
    },
    async signTransaction(transaction, network) {
      try {
        const key = account;
        if (!key) throw new Error('Connect first');
        const { networkPassphrase } = getNetwork(network);
        if (transaction.networkPassphrase !== networkPassphrase) throw new Error('Wrong network');
        return await guard.run(() => provider.sign(transaction.toXDR(), networkPassphrase, key));
      } catch (error) {
        throw mapStellarError(error);
      }
    },
  };
}
```

Clear the session on provider account changes. Discard stale approvals after
a disconnect. Verify that the returned envelope contains the intended transaction
before [submitting it](SOROBAN_GUIDE.md).

## Check the wallet's network

An adapter may implement `getNetwork()`, returning a network name or passphrase.
`FreighterAdapter` does. Pass `strictNetworkCheck: true` to
`buildAndSignTransaction`, or call `assertWalletNetworkMatch(adapter, 'testnet')`
yourself. A wallet on another network fails with `NETWORK_MISMATCH` before
anything is built or signed. An adapter without `getNetwork()`, or one that
returns `null`, is not refused.

```ts
import { assertWalletNetworkMatch, FreighterAdapter } from 'astral-loom-kit';

await assertWalletNetworkMatch(new FreighterAdapter(), 'testnet');
```

## Sign a message

`signMessage(message, { address })` returns a base64 SEP-53 signature:
the Ed25519 signature of SHA-256 over `"Stellar Signed Message:\n"` and the
message. `KeypairAdapter`, `FreighterAdapter` and `AlbedoAdapter` implement it.
Albedo's signature is checked before it is returned, and refused with
`INVALID_INPUT` if it is not a SEP-53 signature of the message. Check a
signature on the server with `verifySep53Message`. A tampered message or
another key gives `false`; a malformed signature throws `INVALID_INPUT`.

```ts
import { verifySep53Message } from 'astral-loom-kit';

const ok = verifySep53Message({ publicKey, message: challenge, signature });
```

## Co-sign a transaction

`MultiSigCoordinator` collects signatures for one transaction from several
parties. Give it the account's signers and threshold, then add envelopes as they
come back with `addSignedEnvelope(xdr)` or `signWithAdapter(adapter)`. Each
signature is checked against the exact transaction hash and its signer's key,
and an envelope with a wrong hash or a forged signature is refused whole. A
signer counts once, however many times it signs.

```ts
import { MultiSigCoordinator } from 'astral-loom-kit';

const coordinator = new MultiSigCoordinator({ transaction, network: 'mainnet', signers, requiredThreshold: 3 });
coordinator.addSignedEnvelope(fromCoSigner);
if (coordinator.isReady()) submit(coordinator.toEnvelopeXdr());
```

## Test the boundary

Inject a provider with a deferred sign promise. Assert that a second prompt
fails with `SIGNING_IN_PROGRESS`, then resolve the first and sign again.
Use fake timers for timeout tests. Check cancellation, an invalid public key,
network mismatch and a disconnected session. No test should require an extension.
See [the executable examples](../src/guides.test.ts) and the
[architecture guide](ARCHITECTURE.md).
