[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / SequenceManager

# Class: SequenceManager

Defined in: transactions/channel-pool.ts:50

Tracks cached account sequence numbers for Stellar accounts, loading them
lazily from Horizon when they are not yet known. Supports reserving sequences
for in-flight transactions, committing them, and rolling them back on failure.

## Constructors

### Constructor

> **new SequenceManager**(`options?`): `SequenceManager`

Defined in: transactions/channel-pool.ts:59

#### Parameters

##### options?

[`SequenceManagerOptions`](../interfaces/SequenceManagerOptions.md) = `{}`

#### Returns

`SequenceManager`

## Methods

### clear()

> **clear**(`publicKey?`): `void`

Defined in: transactions/channel-pool.ts:190

Clears cached sequences for one account, or all accounts when omitted.

#### Parameters

##### publicKey?

`string`

#### Returns

`void`

***

### commit()

> **commit**(`publicKey`): `string`

Defined in: transactions/channel-pool.ts:156

Confirms a previously reserved sequence. The sequence stays advanced.

#### Parameters

##### publicKey

`string`

#### Returns

`string`

***

### getCachedSequence()

> **getCachedSequence**(`publicKey`): `string` \| `undefined`

Defined in: transactions/channel-pool.ts:87

Returns the cached sequence string if known, otherwise undefined.

#### Parameters

##### publicKey

`string`

#### Returns

`string` \| `undefined`

***

### getSequence()

> **getSequence**(`publicKey`): `Promise`\<`string`\>

Defined in: transactions/channel-pool.ts:101

Returns the current account sequence, loading it from `fetchSequence` or
Horizon on first use. Concurrent loads for the same account are deduplicated.

#### Parameters

##### publicKey

`string`

#### Returns

`Promise`\<`string`\>

***

### has()

> **has**(`publicKey`): `boolean`

Defined in: transactions/channel-pool.ts:93

Returns true when a sequence is cached for the account.

#### Parameters

##### publicKey

`string`

#### Returns

`boolean`

***

### increment()

> **increment**(`publicKey`): `string`

Defined in: transactions/channel-pool.ts:166

Advances the cached sequence by one (for externally managed submissions).

#### Parameters

##### publicKey

`string`

#### Returns

`string`

***

### reserve()

> **reserve**(`publicKey`): `Promise`\<`string`\>

Defined in: transactions/channel-pool.ts:142

Reserves the next sequence for an account by returning its current sequence
and optimistically advancing the cached sequence by one.

#### Parameters

##### publicKey

`string`

#### Returns

`Promise`\<`string`\>

***

### rollback()

> **rollback**(`publicKey`): `string`

Defined in: transactions/channel-pool.ts:178

Rolls back an uncommitted reservation by decrementing the cached sequence.

#### Parameters

##### publicKey

`string`

#### Returns

`string`

***

### setSequence()

> **setSequence**(`publicKey`, `sequence`): `void`

Defined in: transactions/channel-pool.ts:77

Directly sets a cached sequence for an account.

#### Parameters

##### publicKey

`string`

##### sequence

`string` \| `number` \| `bigint`

#### Returns

`void`
