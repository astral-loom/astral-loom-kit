# Security model and integrator pre-mainnet checklist

This guide describes the security boundaries and safeguards implemented by `astral-loom-kit`. It is not a security certification. The SDK does not custody keys, audit browser extensions, guarantee RPC honesty, or replace application, infrastructure, contract, and protocol review.

## Scope and security responsibilities

The kit builds Stellar transactions, selects networks, delegates signing to wallet adapters, interacts with Horizon and Soroban RPC, verifies SEP authentication challenges, and maps failures. The integrator remains responsible for user intent, transaction review, endpoint trust, authorization policy, session management, token validation, safe retries, and production operations.

Relevant implementation:
- `src/wallets/adapters.ts`, `src/wallets/signing-guard.ts`: `WalletAdapter`, built-in wallet adapters and signing serialization.
- `src/transactions/helpers.ts`, `src/transactions/signers.ts`: transaction builders, `buildAndSignTransaction`, and signer helpers.
- `src/network/config.ts`: `NETWORK_PRESETS`, `getNetwork`, `registerCustomNetwork`, `switchNetwork`, `createSorobanServer`.
- `src/sep/sep10.ts`, `src/sep/sep45.ts`, `src/sep/toml.ts`: SEP-0010, SEP-0045 and SEP-0001 handling.
- `src/soroban/helpers.ts`: simulation, assembly, restore, submission and polling.
- `src/errors/mapper.ts`: `StellarKitError`, `StellarErrorCode`, `mapStellarError`, and Stellar seed redaction.

## Trust boundaries

| Boundary | Untrusted input or behavior | SDK controls | Integrator responsibility |
| --- | --- | --- | --- |
| Application ↔ browser wallet | Provider availability, account, approval UI, returned signed XDR, extension runtime | `WalletAdapter`, provider adapters, `SigningGuard`, `buildAndSignTransaction` | Validate account and transaction intent; handle account/network changes; inspect signed XDR; assess extension and browser risk |
| Application ↔ Horizon | Account, ledger, fee, history and submission responses | `switchNetwork`, `getNetwork`, `mapStellarError` | Select trusted HTTPS endpoint; reconcile important state; do not treat an HTTP response as cryptographic finality |
| Application ↔ Soroban RPC | Simulation, restore preamble, event, polling and status responses | `createSorobanServer`, `simulateContractCall`, `readContract`, `prepareContractTx`, `submitAndPollTx` | Trust and monitor RPC provider; review fees and authorization; verify final transaction status |
| Application ↔ `stellar.toml` / anchor | Domain metadata, endpoint URLs, signing keys and HTTP responses | `fetchStellarToml` HTTPS-by-default, size cap, parser safeguards and cache; SEP challenge verification | Bind domain and signing key to expected anchor; review metadata changes; validate tokens and authorization policy |
| Signed transaction ↔ Stellar | Network, signatures, sequence, preconditions, ledger state and contract execution | Builders use selected network passphrase; helpers construct protocol transactions | Choose intended network and user intent; verify final ledger outcome |

A wallet extension is a separate security principal. An adapter normalizes provider APIs; it does not audit the extension, guarantee its UI is honest, or prove the user understood the transaction. A compromised browser, malicious extension, injected script or dependency can undermine the application before the SDK is called.

Horizon and Soroban RPC are off-chain data and transport providers. A malicious or stale endpoint can misreport observations, censor requests, delay status or return misleading simulations. For high-value operations, use trusted infrastructure and reconcile critical outcomes independently.

## Secret-key handling and signing

### Key custody rules

1. Prefer browser wallets or a dedicated signing service/HSM. Keep Stellar secret seeds (`S...`) and private keys out of source code, frontend bundles, browser environment variables, URLs, analytics, telemetry, logs, crash reports and support tickets.
2. Do not ask end users to paste secret seeds into an application using this SDK. The `WalletAdapter` interface exchanges a public key and signed transaction; it does not require the application to receive a wallet secret.
3. Never persist secret seeds in local storage, session storage, cookies, IndexedDB, Redux/devtools state or a persisted session. Same-origin script compromise can expose browser-held secrets.
4. Keep server signing keys in a secret manager or HSM, restrict access, separate environments and purposes, and rotate keys under an operational policy.
5. Avoid logging `StellarKitError.originalError` or raw provider/HTTP payloads without review. `StellarKitError.message`, `toJSON()` and `toSafeString()` redact valid Stellar Ed25519 secret seeds. This is defense in depth, not permission to log secrets; arbitrary encodings and non-Stellar secrets are not guaranteed to be redacted.
6. Treat signed XDR as an authorization artifact. Do not publish it in URLs or logs; anyone obtaining it may be able to submit it while its constraints remain valid.

### Wallet adapter boundary

The `WalletAdapter` interface exposes `connect()`, `getPublicKey()`, `signTransaction(transaction, network)` and `isConnected()`, plus optional `disconnect()`. The built-in `FreighterAdapter`, `AlbedoAdapter` and `XBullAdapter` delegate signing to their providers. Freighter and xBull receive the selected network passphrase; Albedo receives its network identifier.

`SigningGuard` serializes prompts and defaults to `DEFAULT_SIGNING_TIMEOUT_MS` (60 seconds). It reports `SIGNING_IN_PROGRESS` for overlapping prompts and `SIGNING_TIMEOUT` when a prompt exceeds its configured wait. A timeout does not prove that a wallet stopped processing the request.

`buildAndSignTransaction({ build, adapter, network })` validates that the network name exists, invokes the builder, then delegates signing. It does **not** independently compare the built transaction's `networkPassphrase` with the selected network. Before invoking a wallet, the application should require:

```ts
import { getNetwork, type WalletAdapter } from 'astral-loom-kit';
import type { Transaction } from '@stellar/stellar-sdk';

async function signForNetwork(
  adapter: WalletAdapter,
  transaction: Transaction,
  network: 'mainnet' | 'testnet' | 'futurenet',
): Promise<string> {
  const expected = getNetwork(network).networkPassphrase;
  if (transaction.networkPassphrase !== expected) {
    throw new Error('Transaction network does not match the selected network.');
  }
  return adapter.signTransaction(transaction, network);
}
```

After signing, parse the returned XDR using the expected passphrase and compare source, operations, destination, asset, amount, fee, memo, timebounds, preconditions and Soroban authorization entries with the transaction presented to the user. Reject unexpected changes. Handle provider account-change events in the application, invalidate account-scoped state, and call optional `disconnect()` when ending a session.

| Threat | SDK mitigation | Still required from the integrator |
| --- | --- | --- |
| Application accidentally handles a secret seed | Wallet adapters operate on public keys and signed transactions; `redactStellarSecrets`, `StellarKitError.toJSON()` and `toSafeString()` redact valid Stellar seeds in error messages | Keep secrets out of application storage, telemetry and logs; redaction is not a secret manager |
| Malicious or substituted wallet response | Provider-specific `WalletAdapter.signTransaction()`; `mapStellarError()` normalizes failures | Inspect returned XDR and signatures; adapter normalization does not prove provider integrity |
| Concurrent prompts or hung wallet | `SigningGuard`, `DEFAULT_SIGNING_TIMEOUT_MS`, `SIGNING_IN_PROGRESS`, `SIGNING_TIMEOUT` | Handle timeout/rejection safely; do not assume a timeout cancels provider processing |
| Account changes during a session | `getPublicKey()`, `isConnected()`, optional `disconnect()` | Subscribe to provider changes, invalidate stale state and rebuild for the new account |
| Wrong-network signing | Builders use `getNetwork()`; adapters pass selected network context; `createPreAuthTxSigner(tx, network)` checks the transaction passphrase | Explicitly compare `transaction.networkPassphrase` before signing and parse signed XDR with the intended passphrase |
| Ambiguous submit timeout | `submitAndPollTx()` tracks the hash while polling | Look up the original hash/status before rebuilding or signing a replacement |

## Network selection and cross-network replay

Stellar transaction signatures are bound to the network through the network passphrase used to compute the transaction hash. Mainnet, testnet and futurenet have different passphrases. Stellar validators reject a transaction whose signature/hash context does not match the receiving network. This is protocol-level cross-network replay protection; it does not guarantee the application, wallet UI or RPC endpoint selected the network the user intended.

`NETWORK_PRESETS` and `getNetwork()` bind Horizon URL, Soroban RPC URL and network passphrase. Transaction builders such as `buildPayment` and Soroban's `buildInvokeContractTx` use that configuration. `createPreAuthTxSigner(tx, network)` explicitly rejects a transaction whose embedded passphrase differs from the selected network, mapping the failure to `INVALID_INPUT`.

For every signing flow:
1. Select the network from trusted application configuration, not an untrusted URL parameter.
2. Resolve it with `getNetwork(network)`.
3. Before the wallet prompt, compare `transaction.networkPassphrase` with `getNetwork(network).networkPassphrase`; reject mismatches.
4. Pass the same network to `adapter.signTransaction(transaction, network)`.
5. Parse the returned XDR using the expected passphrase and inspect its source, operations and preconditions.
6. Submit only to the matching network's Horizon or Soroban RPC endpoint.

Do not treat `buildAndSignTransaction` as a complete network-mismatch guard: it validates the network name but currently does not enforce step 3 for the builder's returned transaction.

### Endpoint transport policy

Built-in `NETWORK_PRESETS` use HTTPS endpoints. `registerCustomNetwork()`, `getNetwork()`, `switchNetwork()` and `createSorobanServer()` reject plain HTTP unless `allowHttp: true` is explicitly enabled. Restrict that opt-in to local development or controlled private environments; never enable it for production/public networks. Custom network registration requires a non-empty network passphrase and cannot replace a built-in preset unless `allowOverride: true` is explicitly passed.

## Horizon and Soroban RPC

### Horizon

Horizon provides account, ledger, fee, operation and submission observations. Use `switchNetwork()` for a configured `Horizon.Server` and `getNetwork()` to inspect the selected URL/passphrase. `mapStellarError()` maps known Horizon result codes into `StellarKitError` and preserves `resultCodes` when available.

A successful HTTP response is not the same as cryptographic proof of finality. For high-value actions, verify the transaction hash and confirmed ledger through trusted infrastructure and reconcile resulting account state. Do not blindly retry when the submission response is lost.

### Soroban RPC

Use `createSorobanServer()` for the configured `rpc.Server`. `simulateContractCall()` and `readContract()` execute simulations; simulations do not persist state and do not guarantee later execution. Ledger state can change, resource costs can vary, and RPC output is an off-chain observation.

`prepareContractTx()` builds, simulates and assembles a transaction; it does not sign it. Review arguments, fees, footprint and authorization before wallet approval. `submitAndPollTx()` submits a signed envelope and polls `getTransaction`. A timeout or unavailable RPC leaves final status uncertain until checked by hash.

`readContract()` and `prepareContractTx()` can surface `RESTORE_REQUIRED` for archived contract data. `prepareAndRestoreContractTx()` can build, sign via the supplied adapter/callback, submit and confirm a restore transaction, then prepare the original invocation again. Restoration is a separate fee-bearing on-chain transaction with its own authorization; review it before approval.

| Threat | SDK APIs | Boundary |
| --- | --- | --- |
| RPC returns stale or deceptive simulation data | `createSorobanServer`, `simulateContractCall`, `readContract`, `prepareContractTx` | Client-side transport/simulation; protocol execution and contract state decide inclusion outcome |
| Archived data mistaken for an ordinary failure | `RESTORE_REQUIRED`, `prepareAndRestoreContractTx` | SDK identifies restore path; restore transaction still requires authorization and on-chain acceptance |
| Submission response is lost | `submitAndPollTx` and transaction hash | Check the same hash using trusted RPC/Horizon before deciding whether to resubmit |
| Endpoint downgraded to HTTP | `getNetwork`, `registerCustomNetwork`, `switchNetwork`, `createSorobanServer` | HTTPS by default; integrator must not enable `allowHttp` in production |

## SEP-0001 `stellar.toml` and anchor authentication

`fetchStellarToml(domain, options)` retrieves `/.well-known/stellar.toml`. It enforces HTTPS by default, validates the domain URL, caps the response at `DEFAULT_TOML_MAX_BYTES` (100 KB), parses a constrained TOML subset, rejects prototype-related unsafe keys, and caches results in memory for `DEFAULT_TOML_CACHE_TTL_MS` (five minutes) by default. `allowHttp: true` is a development opt-in. Use `clearStellarTomlCache()` to force a refresh; the cache is not a trust anchor.

Treat anchor metadata as externally supplied. Bind the domain to the expected anchor and review discovered endpoints and signing keys. Do not let an untrusted user choose an arbitrary authentication domain when the application intends to trust a particular anchor.

### SEP-0010: `authenticateSep10()`

The helper resolves `WEB_AUTH_ENDPOINT` and `SIGNING_KEY` from `stellar.toml` unless overrides are supplied. It validates the public signing key and endpoint scheme, gets the client key through `WalletAdapter.getPublicKey()` or `connect()`, requests a challenge, compares a supplied `network_passphrase` to `getNetwork(network).networkPassphrase`, and uses Stellar SDK `WebAuth.readChallengeTx()` to verify the challenge before prompting the wallet. It then checks the verified client account, calls `adapter.signTransaction()`, submits the signed challenge and decodes the JWT payload with `decodeJwtPayload()`.

A missing `network_passphrase` response field is not rejected by the explicit response-field comparison; XDR challenge verification still receives the configured passphrase. `decodeJwtPayload()` checks token structure and parses claims, but does not independently verify JWT signature, issuer, audience, expiry policy or application authorization semantics. Validate those claims and the token's authenticity according to your anchor/application trust model before granting access.

### SEP-0045: `authenticateSep45()`

The helper resolves `WEB_AUTH_FOR_CONTRACTS_ENDPOINT`, `WEB_AUTH_CONTRACT_ID` and `SIGNING_KEY` through `StellarToml.Resolver.resolve()`. It validates contract/public keys and an HTTPS endpoint without embedded credentials or fragment. It verifies the server authorization-entry signature against the selected network passphrase, checks the `web_auth_verify` invocation and expected challenge fields, nonce and signer entries, then calls `signAuthEntries()` for the unsigned client entries. It verifies returned entry count, nonce, address and root invocation before posting the entries and returning the token.

The `signAuthEntries` callback is an application-provided signing boundary. Ensure it signs only the supplied entries and preserves their order and challenge binding. Unlike SEP-0010, this implementation uses `StellarToml.Resolver.resolve()` directly; do not assume it inherits `fetchStellarToml()` options such as its custom fetch function, parser limits, cache controls or `allowHttp` behavior. Validate the resulting token and authorization policy before granting access.

| Threat | SDK mitigation | Error/behavior |
| --- | --- | --- |
| SEP-0010 challenge signed by attacker | `authenticateSep10()` verifies with `WebAuth.readChallengeTx()` before signing | `BAD_AUTH`; adapter signing is not called |
| SEP-0010 response reports another network | Explicit `network_passphrase` comparison; XDR challenge verification uses configured passphrase | `BAD_AUTH`; adapter signing is not called |
| SEP-0010 challenge belongs to another account | Compare `verifiedChallenge.clientAccountID` with connected wallet key | `BAD_AUTH` |
| Malformed or empty JWT | `decodeJwtPayload()` validates structure and JSON object payload | `BAD_AUTH` |
| SEP-0045 entry has wrong contract/method/domain, missing nonce or invalid server signature | `authenticateSep45()` validates entries before `signAuthEntries()` | Mapped `StellarKitError`, normally `BAD_AUTH`; callback is not called |
| Authentication/TOML URL downgraded or malformed | SEP-0010 URL validation; SEP-0045 HTTPS checks; `fetchStellarToml()` HTTPS-by-default | SEP-0010/TOML use `TRANSACTION_MALFORMED`; SEP-0045 maps failures through `mapStellarError()` |

## Client-side checks versus protocol guarantees

**Client-side SDK/application checks:** URL scheme validation, TOML parsing and size limits, network selection, XDR construction, SEP challenge checks, domain/account comparisons, simulation, local error mapping, wallet prompt serialization and application policy. They execute in the integrator's runtime and can be bypassed by compromised clients, modified SDK code, malicious endpoints or callers that skip them.

**Stellar/Soroban protocol guarantees:** validators enforce transaction envelope signatures and network hash context, sequence and transaction preconditions, fee/resource rules, authorization/signature requirements and contract execution against ledger state. Soroban authorization entries and contract logic are evaluated by the protocol/runtime. Off-chain simulation is not on-chain execution.

The SDK cannot guarantee a contract is correct, a wallet UI is honest, an RPC endpoint is truthful, an anchor issues trustworthy identity, or a JWT is safe without application validation. Protocol acceptance also does not prove an action is economically safe or matches the user's business intent.

## Error handling reference

Import `StellarKitError`, `StellarErrorCode` and `mapStellarError` from the package root or `src/errors`. Security-sensitive codes include:

- `BAD_AUTH`: invalid SEP challenge, account/network mismatch or authentication response.
- `TRANSACTION_MALFORMED`: malformed transaction/domain/endpoint/TOML input.
- `INVALID_INPUT`: invalid caller input, including a pre-auth transaction for the wrong selected network.
- `WALLET_NOT_INSTALLED`, `USER_REJECTED`: unavailable provider or declined request.
- `SIGNING_IN_PROGRESS`, `SIGNING_TIMEOUT`: prompt concurrency and timeout.
- `NETWORK_TIMEOUT`, `NETWORK_UNAVAILABLE`, `RATE_LIMITED`, `HTTP_ERROR`, `RPC_ERROR`: transport/provider failures.
- `TX_EXPIRED`, `BAD_SEQUENCE`, `INSUFFICIENT_FEE`: transaction validation/submission failures.
- `SIMULATION_FAILED`, `RESOURCE_EXHAUSTED`, `FOOTPRINT_LIMIT_EXCEEDED`, `RESTORE_REQUIRED`: Soroban simulation/preparation failures.

Use `error.code`, `error.isRetryable`, `error.suggestedAction` and (when relevant) `error.resultCodes` to make retry decisions. Do not automatically retry signing or submission solely because a request timed out. Preserve and inspect the transaction hash when available.

## Integrator pre-mainnet security checklist

### Keys, wallet and session
- [ ] No secret seed/private key is embedded in frontend bundles, source control, browser-exposed environment variables, logs, analytics or persisted browser state.
- [ ] Production signing uses a wallet, HSM or controlled signing service; server secrets are stored with least-privilege access.
- [ ] Wallet connection validates the returned Ed25519 public key and handles account changes and disconnects.
- [ ] The UI displays source, network, destination/contract, operation, asset, amount, fee, memo, timebounds and meaningful Soroban authorization before signing.
- [ ] The application compares transaction passphrase to `getNetwork(network).networkPassphrase` before signing.
- [ ] The application parses signed XDR and rejects unexpected transaction or authorization changes.
- [ ] Signing prompts are serialized; timeout/rejection paths do not silently submit or create replacement transactions.

### Network and endpoints
- [ ] Mainnet uses the expected passphrase and trusted HTTPS Horizon and Soroban RPC endpoints.
- [ ] Production code never enables `allowHttp: true`; custom network registration is reviewed and controlled.
- [ ] `stellar.toml` domains are allowlisted/bound to the expected anchor; signing keys and endpoints are reviewed.
- [ ] RPC/Horizon integrity, availability, rate limits and incident response are monitored.
- [ ] Ambiguous submissions are resolved by checking the original transaction hash before retrying.

### SEP authentication and contracts
- [ ] SEP-0010 challenges are verified before signing; expected home domain, web-auth domain, client account, signing key and network are checked.
- [ ] SEP-0010 JWT signature, issuer, audience, expiry and application authorization claims are validated independently.
- [ ] SEP-0045 contract, method, domain, nonce, server signature and client entries are checked; signing callback scope is narrow.
- [ ] Soroban simulations are advisory; arguments, fees, footprint and authorization are reviewed before signing.
- [ ] Contract IDs, WASM hashes, admin/upgrade controls and authorization rules are reviewed for the target network.
- [ ] Restore transactions are reviewed as separate fee-bearing transactions before approval.

### Release and operations
- [ ] Dependency lockfile, build artifacts, dependencies and browser extension permissions are reviewed.
- [ ] Production builds are tested with deployed wallet versions, browser targets and endpoint configuration.
- [ ] Telemetry excludes secrets, signed XDR, JWTs and sensitive personal data.
- [ ] Incident response covers compromised wallet/provider, leaked signing key, malicious anchor metadata, RPC outage and suspected replay.
- [ ] Mainnet rollout has limited exposure, monitoring, transaction limits and a tested pause/rollback procedure.

## Related documentation
- [Security policy and vulnerability reporting](../SECURITY.md)
- [Architecture and module boundaries](ARCHITECTURE.md)
- [Wallet adapter integration](WALLET_ADAPTERS.md)
- [Soroban call lifecycle and restoration](SOROBAN_GUIDE.md)
- [Stellar transaction fundamentals](https://developers.stellar.org/docs/learn/fundamentals/transactions)
- [SEP-0001](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0001.md) · [SEP-0010](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0010.md) · [SEP-0045](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0045.md)
