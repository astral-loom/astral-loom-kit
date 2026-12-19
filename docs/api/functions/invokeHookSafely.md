[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / invokeHookSafely

# Function: invokeHookSafely()

> **invokeHookSafely**\<`T`\>(`hook`, `event`): `void`

Defined in: observability/hooks.ts:67

Safely invokes a user-provided hook callback.
Synchronous exceptions and rejected promises are swallowed so faulty
observability hooks can never break core SDK workflows or mask Stellar errors.

## Type Parameters

### T

`T`

## Parameters

### hook

((`event`) => `void`) \| `undefined`

### event

`T`

## Returns

`void`
