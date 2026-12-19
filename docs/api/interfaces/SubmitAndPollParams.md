[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / SubmitAndPollParams

# Interface: SubmitAndPollParams

Defined in: soroban/helpers.ts:369

## Properties

### hooks?

> `optional` **hooks?**: [`StellarKitHooks`](StellarKitHooks.md)

Defined in: soroban/helpers.ts:381

***

### maxAttempts?

> `optional` **maxAttempts?**: `number`

Defined in: soroban/helpers.ts:378

Maximum number of poll attempts before timing out. Defaults to 30.

***

### network

> **network**: [`CustomNetworkName`](../type-aliases/CustomNetworkName.md)

Defined in: soroban/helpers.ts:372

***

### pollIntervalMs?

> `optional` **pollIntervalMs?**: `number`

Defined in: soroban/helpers.ts:376

Polling interval in milliseconds. Defaults to 1000ms.

***

### rpcUrl?

> `optional` **rpcUrl?**: `string`

Defined in: soroban/helpers.ts:373

***

### server?

> `optional` **server?**: `RpcServer`

Defined in: soroban/helpers.ts:374

***

### signal?

> `optional` **signal?**: `AbortSignal`

Defined in: soroban/helpers.ts:379

***

### timeoutMs?

> `optional` **timeoutMs?**: `number`

Defined in: soroban/helpers.ts:380

***

### transaction

> **transaction**: `string` \| `Transaction`

Defined in: soroban/helpers.ts:371

Signed Stellar transaction or base64 XDR envelope.
