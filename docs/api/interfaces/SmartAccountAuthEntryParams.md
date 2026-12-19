[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / SmartAccountAuthEntryParams

# Interface: SmartAccountAuthEntryParams

Defined in: soroban/smart-account.ts:24

## Properties

### contractAccountId

> **contractAccountId**: `string`

Defined in: soroban/smart-account.ts:26

`C...` contract account ID that implements custom `__check_auth` policies.

***

### expirationLedger

> **expirationLedger**: `number`

Defined in: soroban/smart-account.ts:34

Ledger sequence after which this signature is no longer valid (uint32).

***

### nonce

> **nonce**: `string` \| `number` \| `bigint`

Defined in: soroban/smart-account.ts:32

Contract account nonce (int64).

***

### rootInvocation

> **rootInvocation**: `SorobanAuthorizedInvocation`

Defined in: soroban/smart-account.ts:28

Root authorization invocation tree being authorized by the smart account.

***

### signatureScVal

> **signatureScVal**: `ScVal`

Defined in: soroban/smart-account.ts:30

Arbitrary custom signature payload (e.g. multi-sig vector, WebAuthn struct, session key proof).
