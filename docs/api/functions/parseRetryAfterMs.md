[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / parseRetryAfterMs

# Function: parseRetryAfterMs()

> **parseRetryAfterMs**(`headerValue`): `number` \| `undefined`

Defined in: errors/mapper.ts:509

Parses an HTTP `Retry-After` header value (delta-seconds or HTTP-date)
into a non-negative delay in milliseconds.

## Parameters

### headerValue

`string` \| `number` \| `null` \| `undefined`

## Returns

`number` \| `undefined`
