[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / listenForSep24PostMessage

# Function: listenForSep24PostMessage()

> **listenForSep24PostMessage**(`options`): () => `void`

Defined in: sep/sep24.ts:315

Listens for SEP-24 interactive popup `postMessage` callbacks.
Rejects callbacks from any origin other than the exact `expectedOrigin`.
Returns an idempotent unsubscribe function.

## Parameters

### options

[`Sep24PostMessageOptions`](../interfaces/Sep24PostMessageOptions.md)

## Returns

() => `void`
