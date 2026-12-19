[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / AnchorErrorMetadata

# Interface: AnchorErrorMetadata

Defined in: errors/mapper.ts:62

Typed details extracted from a SEP anchor HTTP error response.

## Properties

### code

> **code**: `string`

Defined in: errors/mapper.ts:64

Anchor error code such as `transaction_info_needed` or `customer_info_needed`.

***

### eta?

> `optional` **eta?**: `number`

Defined in: errors/mapper.ts:74

Optional estimated seconds until a status change.

***

### fields?

> `optional` **fields?**: `string`[] \| `Record`\<`string`, `unknown`\>

Defined in: errors/mapper.ts:70

Missing or required fields returned by the anchor.

***

### message?

> `optional` **message?**: `string`

Defined in: errors/mapper.ts:76

Optional human-readable message from the anchor.

***

### moreInfoUrl?

> `optional` **moreInfoUrl?**: `string`

Defined in: errors/mapper.ts:72

Optional link with more information for the customer.

***

### status?

> `optional` **status?**: `string`

Defined in: errors/mapper.ts:68

Optional KYC status, for example `pending` or `denied`.

***

### type?

> `optional` **type?**: `string`

Defined in: errors/mapper.ts:66

Optional SEP-12 customer type, for example for `customer_info_needed`.
