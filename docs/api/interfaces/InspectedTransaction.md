[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / InspectedTransaction

# Interface: InspectedTransaction

Defined in: transactions/inspect.ts:49

## Properties

### envelopeType

> **envelopeType**: `"v0"` \| `"v1"` \| `"fee_bump"`

Defined in: transactions/inspect.ts:50

***

### fee

> **fee**: `string`

Defined in: transactions/inspect.ts:54

***

### feeBump?

> `optional` **feeBump?**: `object`

Defined in: transactions/inspect.ts:60

#### fee

> **fee**: `string`

#### feeSource

> **feeSource**: `string`

#### innerTransaction

> **innerTransaction**: `InspectedTransaction`

#### signatures

> **signatures**: [`InspectedSignature`](InspectedSignature.md)[]

***

### hash?

> `optional` **hash?**: `string`

Defined in: transactions/inspect.ts:51

***

### memo

> **memo**: [`InspectedMemo`](InspectedMemo.md)

Defined in: transactions/inspect.ts:55

***

### operations

> **operations**: [`InspectedOperation`](InspectedOperation.md)[]

Defined in: transactions/inspect.ts:58

***

### preconditions

> **preconditions**: [`InspectedPreconditions`](InspectedPreconditions.md)

Defined in: transactions/inspect.ts:56

***

### sequence

> **sequence**: `string`

Defined in: transactions/inspect.ts:53

***

### signatures

> **signatures**: [`InspectedSignature`](InspectedSignature.md)[]

Defined in: transactions/inspect.ts:57

***

### soroban

> **soroban**: [`InspectedSorobanResources`](InspectedSorobanResources.md) \| `null`

Defined in: transactions/inspect.ts:59

***

### source

> **source**: `string`

Defined in: transactions/inspect.ts:52
