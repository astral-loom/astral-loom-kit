# Account accounting, sequencing and advanced signers

Import all helpers below from `astral-loom-kit`. Inject `Horizon.Server` instances for custom
transports and deterministic tests. Network errors are mapped through `mapStellarError` and all
validation failures are real `StellarKitError` instances.

## Spendable XLM summaries

```ts
const summary = await fetchAccountSummary({ publicKey, network: 'testnet' });
const spendable = stroopsToXlm(summary.spendableXlm);
```

Despite their XLM suffixes, `totalXlm`, `minimumReserveXlm`, `sellingLiabilitiesXlm`, and
`spendableXlm` are **integer bigint stroops**. This preserves exact amounts beyond safe-number
precision. Reserve units are `2 + subentry_count + num_sponsoring - num_sponsored`; spendable is
`max(0, total - units * baseReserve - sellingLiabilities)`. The default base reserve is 5,000,000
stroops (0.5 XLM); pass `baseReserveStroops` if the network reserve differs. The result includes
the original balances, sequence string, signers, thresholds, flags, and reserve breakdown. An
unfunded account produces `NO_DESTINATION`; malformed keys or invalid reserve inputs are rejected
before network access.

## Ledger-based timebounds

```ts
const bounds = await computeSafeTimebounds({
  network: 'testnet',
  ttlSeconds: 180,
  minTimeOffsetSeconds: -5,
});
```

The helper reads the latest Horizon ledger using descending order and limit 1. Bounds are Unix
seconds: `minTime = ledgerCloseTime + offset` and `maxTime = ledgerCloseTime + TTL`. TTL defaults to
180, must be positive, and the offset must be an integer smaller than TTL. The result includes
`referenceTime`, `ledgerClosedAt`, `source`, and `clockSkewSeconds` (local time minus ledger close
time, including normal ledger-close age). Ledger close time is an estimate of network time, not a
precise wall-clock synchronization service; choose TTL with expected ledger age and submission
latency in mind.

Horizon failures propagate unless `allowLocalFallback: true` is explicitly supplied. An allowed
fallback returns `source: 'local'`, `clockSkewSeconds: null`, and `fallbackReason`; applications can
decide whether that degraded evidence is acceptable. The optional `now` clock makes tests
deterministic. Pass the returned min/max values to SDK `setTimebounds`; do not subsequently call
`setTimeout` and overwrite them.

## Sequence reservations

```ts
const sequences = new SequenceManager({ network: 'testnet', server });
await sequences.withSequenceLock(publicKey, async (nextTransactionSequence) => {
  const tx = buildPayment({
    source: publicKey,
    // SDK builders increment the current account sequence by one:
    sourceSequence: (nextTransactionSequence - 1n).toString(),
    network: 'testnet',
    destination,
    assetCode: 'XLM',
    amount: '1',
  });
  return signAndSubmit(tx);
});
```

One manager maintains per-account BigInt counters and mutexes. `getNextSequence(publicKey)`
returns the next **transaction** sequence, starting at the loaded chain sequence plus one.
Concurrent normal allocations never duplicate sequences, and different accounts can progress
independently. `withSequenceLock` serializes both allocation and its callback. Avoid re-entering
the manager for the same account from inside a locked callback.

On a callback's `BAD_SEQUENCE` error, the manager automatically reloads Horizon and then rethrows
the original error. It never retries the callback automatically. Other callback failures keep
their reservation because submission may have reached the network. For a known pre-submission
failure, `rollback(publicKey, expectedSequence?)` releases only the latest allocation and never
moves below the last confirmed chain sequence. Supplying the expected sequence prevents an older
failed operation from releasing a newer reservation. Without it, the caller is responsible for
knowing that the latest allocation was never submitted.

`sync(publicKey)` explicitly reloads chain state and invalidates outstanding optimistic
allocations; discard their unsubmitted envelopes before resuming. Coordination is local to one
manager instance, not across browser tabs, processes or independent external signers.

## Pre-authorized, hashX and CAP-40 signers

```ts
const preAuth = createPreAuthTxSigner(transaction, 'testnet');
const hashX = createHashXSigner(preimageBytes);
const signedPayload = createSignedPayloadSigner({ ed25519PublicKey, payload: payloadBytes });
const operation = Operation.setOptions({ signer: { ...signedPayload, weight: 1 } });
```

Each descriptor has a canonical StrKey `key` (T, X or P) plus the SDK signer property needed by
`setOptions`; spread it and provide an explicit signer weight. `buildSignedPayloadSigner` aliases
`createSignedPayloadSigner`. A pre-auth helper accepts a built `Transaction` or XDR string and
checks a built transaction's network passphrase against the selected kit network.

CAP-40 payloads must be raw `Uint8Array` bytes from 4 through 64 bytes and use a valid G public
key. The P address encodes the XDR `SignerKeyEd25519SignedPayload`, not a concatenated ad hoc
string. HashX preimages accept raw bytes or an even-length hex string without a `0x` prefix, up to
64 bytes. The helper returns the SHA-256 signer hash, never the preimage in its descriptor.

`attachPreimageSignature(transaction, preimage)` mutates and returns the transaction, attaching
the **raw preimage** with the final four hash bytes as its signature hint. This is hashX
authorization, not an Ed25519 signature. Once submitted the preimage is public. Establish the
appropriate signer policy and thresholds separately; these helpers only construct descriptors
and envelopes and never submit a transaction.
