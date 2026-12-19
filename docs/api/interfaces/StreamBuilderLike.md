[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / StreamBuilderLike

# Interface: StreamBuilderLike\<TRecord\>

Defined in: horizon/streams.ts:54

## Type Parameters

### TRecord

`TRecord`

## Properties

### cursor

> **cursor**: (`cursor`) => `StreamBuilderLike`\<`TRecord`\>

Defined in: horizon/streams.ts:55

#### Parameters

##### cursor

`string`

#### Returns

`StreamBuilderLike`\<`TRecord`\>

***

### stream

> **stream**: (`options`) => () => `void`

Defined in: horizon/streams.ts:56

#### Parameters

##### options

[`StreamCallbacks`](StreamCallbacks.md)\<`TRecord`\>

#### Returns

() => `void`
