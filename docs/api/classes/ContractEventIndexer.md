[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / ContractEventIndexer

# Class: ContractEventIndexer

Defined in: soroban/indexer.ts:122

Resumable Soroban contract event indexer with pluggable checkpoint
persistence, RPC retention-gap detection, and idempotent batch processing.

## Constructors

### Constructor

> **new ContractEventIndexer**(`options`): `ContractEventIndexer`

Defined in: soroban/indexer.ts:137

#### Parameters

##### options

[`ContractEventIndexerOptions`](../interfaces/ContractEventIndexerOptions.md)

#### Returns

`ContractEventIndexer`

## Accessors

### isRunning

#### Get Signature

> **get** **isRunning**(): `boolean`

Defined in: soroban/indexer.ts:199

True while the background polling loop is running.

##### Returns

`boolean`

***

### lastGap

#### Get Signature

> **get** **lastGap**(): [`RetentionGapInfo`](../interfaces/RetentionGapInfo.md) \| `undefined`

Defined in: soroban/indexer.ts:204

Most recent retention gap warning emitted by this indexer, if any.

##### Returns

[`RetentionGapInfo`](../interfaces/RetentionGapInfo.md) \| `undefined`

## Methods

### start()

> **start**(): `void`

Defined in: soroban/indexer.ts:368

Starts the background indexing loop. The loop runs `syncOnce()` every
`pollIntervalMs` until `stop()` is called.

#### Returns

`void`

***

### stop()

> **stop**(): `Promise`\<`void`\>

Defined in: soroban/indexer.ts:415

Stops the background loop and waits for any in-flight sync to finish.

#### Returns

`Promise`\<`void`\>

***

### syncOnce()

> **syncOnce**(): `Promise`\<[`EventIndexerSyncResult`](../interfaces/EventIndexerSyncResult.md)\>

Defined in: soroban/indexer.ts:256

Fetches and processes events until caught up, saving a checkpoint after
every batch whose `onBatch` handler resolves successfully.

#### Returns

`Promise`\<[`EventIndexerSyncResult`](../interfaces/EventIndexerSyncResult.md)\>
