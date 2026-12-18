# Composing transactions

These helpers build unsigned transactions. They do not submit transactions or prompt a wallet.
Import them from `astral-loom-kit`.

## Validated memos

```ts
const memo = buildMemo({ type: 'text', value: 'invoice-42' });
const id = buildMemo({ type: 'id', value: 18446744073709551615n });
const hash = buildMemo({ type: 'hash', value: new Uint8Array(32) });
```

`MemoInput` supports `none`, `text`, `id`, `hash`, and `return`. Text is limited to 28 **UTF-8
bytes**, including multibyte Unicode. IDs accept unsigned decimal strings, bigint, or safe integer
numbers and must fit uint64. Use a string or bigint above `Number.MAX_SAFE_INTEGER`. Hash/return
values must be exactly 32 bytes or 64 hexadecimal characters without a `0x` prefix. Invalid inputs
throw a descriptive `StellarKitError` with `INVALID_INPUT`.

## CAP-21 preconditions

Every classic transaction helper and `buildInvokeContractTx` accepts `preconditions`:

```ts
const transaction = buildPayment({
  source,
  sourceSequence: '100', // current account sequence; the built transaction uses 101
  network: 'testnet',
  destination,
  assetCode: 'XLM',
  amount: '1',
  preconditions: {
    ledgerBounds: { minLedger: 1000, maxLedger: 1100 },
    minAccountSequence: '90',
    minAccountSequenceAge: 30,
    minAccountSequenceLedgerGap: 2,
    extraSigners: [additionalPublicKey],
  },
});
```

Ledger bounds and sequence gaps are uint32; a zero maximum ledger means unbounded, as in Stellar.
Otherwise the minimum must not exceed the maximum. Minimum account sequence is a non-negative
int64 decimal string; minimum sequence age is a non-negative uint64 bigint or safe integer number of seconds.
At most two distinct G or P extra signer keys are allowed. These are constraints on authorization,
not attached signatures. `applyPreconditions(builder, preconditions, timeout)` is also exported.
The existing 180-second timeout is preserved when omitted, and explicit `timeout: 0` remains
unbounded. Preconditions are preserved through v2 envelope XDR serialization.

## Fluent pipelines

```ts
const pipeline = createTransactionPipeline({
  source,
  sourceSequence: '100',
  network: 'testnet',
  fee: '200',
  memo: buildMemo({ type: 'text', value: 'batch' }),
});
const transaction = pipeline
  .trustline({ assetCode: 'USD', assetIssuer: issuer, limit: '1000' })
  .payment({ destination, assetCode: 'XLM', amount: '2' })
  .manageData({ name: 'batch-id', value: '42' })
  .build();
```

Methods are `payment`, `createAccount`, `trustline`, `manageData`, `setOptions`, `invokeContract`,
`addOperation`, and `build`. Payment/create-account/trustline methods use the same operation
parameters as the corresponding kit helper, without common transaction fields. `manageData` and
`setOptions` accept SDK operation options; `addOperation` accepts an SDK XDR operation.
`invokeContract` accepts `{ contractId, method, args? }`.

Fees are per operation: three operations at `fee: '200'` produce a total fee of 600 stroops.
The default per-operation fee is the SDK `BASE_FEE`. A pipeline rejects an empty build and rejects
adding the 101st operation immediately; its existing 100 operations remain buildable. The total
fee must fit uint32. Each build uses a fresh source `Account`, so rebuilding the same pipeline
does not silently advance its sequence. Submitted transactions must still use a fresh sequence.

Classic operations can be combined atomically. Soroban host invocations must be standalone
single-operation transactions; mixing them with classic operations is rejected at build time.
Use `prepareContractTx` for simulation/assembly of a state-mutating invocation before signing.

## Chunked batch payments

```ts
const { transactions, totalOperations, totalAmountStroops } = buildBatchPaymentChunked({
  source,
  sourceSequence: '9007199254740993',
  network: 'testnet',
  assetCode: 'XLM',
  destinations, // [{ destination, amount: '0.0000001' }, ...]
  chunkSize: 100,
});
```

`chunkSize` is an integer from 1 to 100, default 100. A 250-recipient batch produces transactions
with 100, 100, and 50 operations. Given current account sequence S, their transaction sequences
are S+1, S+2, S+3, computed with BigInt. Common memo, fee, timeout, network and CAP-21 options apply
to every chunk. `totalAmountStroops` is bigint and may exceed one payment's int64 bound; every
individual amount must still be a positive valid Stellar amount. No floating-point arithmetic is
used for amounts or sequences.

The returned transactions are separate envelopes, **not one atomic batch**. Sign and submit them
in sequence order, accounting for partial completion and any competing source-account use.
The helper never submits automatically.
