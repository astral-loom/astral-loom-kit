[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / SafeTimebounds

# Interface: SafeTimebounds

Defined in: transactions/timebounds.ts:15

## Properties

### clockSkewSeconds

> **clockSkewSeconds**: `number` \| `null`

Defined in: transactions/timebounds.ts:21

Local clock minus ledger close time, including normal ledger-close age.

***

### fallbackReason?

> `optional` **fallbackReason?**: `string`

Defined in: transactions/timebounds.ts:23

***

### ledgerClosedAt?

> `optional` **ledgerClosedAt?**: `string`

Defined in: transactions/timebounds.ts:22

***

### maxTime

> **maxTime**: `number`

Defined in: transactions/timebounds.ts:17

***

### minTime

> **minTime**: `number`

Defined in: transactions/timebounds.ts:16

***

### referenceTime

> **referenceTime**: `number`

Defined in: transactions/timebounds.ts:18

***

### source

> **source**: `"ledger"` \| `"local"`

Defined in: transactions/timebounds.ts:19
