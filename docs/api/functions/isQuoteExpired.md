[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / isQuoteExpired

# Function: isQuoteExpired()

> **isQuoteExpired**(`quote`, `now?`): `boolean`

Defined in: sep/sep38.ts:350

Check whether a SEP-38 firm quote has expired.

A quote is expired when the current time is equal to or later than its
`expires_at` timestamp. Timestamps without a timezone are treated as UTC,
as required by SEP-38. Missing or invalid timestamps are treated as expired.

## Parameters

### quote

`string` \| `Pick`\<[`Sep38Quote`](../interfaces/Sep38Quote.md), `"expires_at"`\>

Quote object with an `expires_at` field, or a timestamp string.

### now?

`Date` = `...`

Current time to compare against. Defaults to `new Date()`.

## Returns

`boolean`

`true` when the quote is expired.

## Example

```ts
import { isQuoteExpired } from 'astral-loom-kit';

const expired = isQuoteExpired({ expires_at: '2020-01-01T00:00:00Z' });
console.log(expired); // true
```
