[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / streamAccountPayments

# Function: streamAccountPayments()

> **streamAccountPayments**(`options`): () => `void`

Defined in: horizon/streams.ts:240

Streams Horizon account payments with cursor resumption, capped exponential backoff
reconnection, and AbortSignal / unsubscribe teardown.

## Parameters

### options

[`StreamAccountPaymentsOptions`](../interfaces/StreamAccountPaymentsOptions.md)

## Returns

() => `void`
