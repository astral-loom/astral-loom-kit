[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / MemoryCheckpointStore

# Class: MemoryCheckpointStore

Defined in: soroban/indexer.ts:102

Simple in-memory checkpoint store. Useful for tests and local caches.

## Implements

- [`CheckpointStore`](../interfaces/CheckpointStore.md)

## Constructors

### Constructor

> **new MemoryCheckpointStore**(`initial?`): `MemoryCheckpointStore`

Defined in: soroban/indexer.ts:105

#### Parameters

##### initial?

[`IndexerCheckpoint`](../interfaces/IndexerCheckpoint.md) \| `null`

#### Returns

`MemoryCheckpointStore`

## Methods

### getCheckpoint()

> **getCheckpoint**(): `Promise`\<[`IndexerCheckpoint`](../interfaces/IndexerCheckpoint.md) \| `null`\>

Defined in: soroban/indexer.ts:109

#### Returns

`Promise`\<[`IndexerCheckpoint`](../interfaces/IndexerCheckpoint.md) \| `null`\>

#### Implementation of

[`CheckpointStore`](../interfaces/CheckpointStore.md).[`getCheckpoint`](../interfaces/CheckpointStore.md#getcheckpoint)

***

### saveCheckpoint()

> **saveCheckpoint**(`checkpoint`): `Promise`\<`void`\>

Defined in: soroban/indexer.ts:113

#### Parameters

##### checkpoint

[`IndexerCheckpoint`](../interfaces/IndexerCheckpoint.md)

#### Returns

`Promise`\<`void`\>

#### Implementation of

[`CheckpointStore`](../interfaces/CheckpointStore.md).[`saveCheckpoint`](../interfaces/CheckpointStore.md#savecheckpoint)
