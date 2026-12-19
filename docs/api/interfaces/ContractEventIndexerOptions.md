[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / ContractEventIndexerOptions

# Interface: ContractEventIndexerOptions

Defined in: soroban/indexer.ts:48

## Properties

### batchSize?

> `optional` **batchSize?**: `number`

Defined in: soroban/indexer.ts:70

Maximum events requested per RPC page. Defaults to 100.

***

### checkpointStore

> **checkpointStore**: [`CheckpointStore`](CheckpointStore.md)

Defined in: soroban/indexer.ts:62

Persistent checkpoint store.

***

### contractIds?

> `optional` **contractIds?**: `string`[]

Defined in: soroban/indexer.ts:56

Contract IDs (`C...`) to index. Either this or `filters` is required.

***

### filters?

> `optional` **filters?**: `EventFilter`[]

Defined in: soroban/indexer.ts:58

Optional custom RPC event filters. Overrides the filter built from `contractIds`.

***

### network?

> `optional` **network?**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: soroban/indexer.ts:52

Network used to create an RPC server when `server` is not provided.

***

### onBatch

> **onBatch**: (`batch`) => `void` \| `Promise`\<`void`\>

Defined in: soroban/indexer.ts:64

Handler invoked for each batch. Checkpoints are saved only after it resolves.

#### Parameters

##### batch

[`ContractEventBatch`](ContractEventBatch.md)

#### Returns

`void` \| `Promise`\<`void`\>

***

### onError?

> `optional` **onError?**: (`error`) => `void`

Defined in: soroban/indexer.ts:68

Optional callback invoked when a background sync iteration fails.

#### Parameters

##### error

[`StellarKitError`](../classes/StellarKitError.md)

#### Returns

`void`

***

### onRetentionGap?

> `optional` **onRetentionGap?**: (`gap`) => `void`

Defined in: soroban/indexer.ts:66

Called when requested ledgers have fallen out of RPC retention.

#### Parameters

##### gap

[`RetentionGapInfo`](RetentionGapInfo.md)

#### Returns

`void`

***

### pollIntervalMs?

> `optional` **pollIntervalMs?**: `number`

Defined in: soroban/indexer.ts:72

Delay between background sync iterations in milliseconds. Defaults to 5000.

***

### rpcUrl?

> `optional` **rpcUrl?**: `string`

Defined in: soroban/indexer.ts:54

Optional custom Soroban RPC URL override.

***

### server?

> `optional` **server?**: `RpcServer`

Defined in: soroban/indexer.ts:50

Preconfigured Soroban RPC server (useful for tests or custom transports).

***

### startLedger

> **startLedger**: `number`

Defined in: soroban/indexer.ts:60

Ledger to start indexing from when no checkpoint exists.
