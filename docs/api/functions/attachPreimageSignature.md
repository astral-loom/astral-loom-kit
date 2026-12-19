[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / attachPreimageSignature

# Function: attachPreimageSignature()

> **attachPreimageSignature**(`tx`, `preimage`): `Transaction`

Defined in: transactions/signers.ts:98

Attach the raw hashX preimage as the decorated signature; never Ed25519-sign its hash.

## Parameters

### tx

`Transaction`

### preimage

`string` \| `Uint8Array`\<`ArrayBufferLike`\>

## Returns

`Transaction`
