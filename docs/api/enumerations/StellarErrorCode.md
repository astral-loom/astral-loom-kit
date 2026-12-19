[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / StellarErrorCode

# Enumeration: StellarErrorCode

Defined in: [errors/mapper.ts:16](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L16)

Standard error codes produced by `mapStellarError` and `StellarKitError`.

Use these codes to branch on the kind of failure without parsing messages.

## Example

```ts
import { mapStellarError, StellarErrorCode } from 'astral-loom-kit';

const mapped = mapStellarError({ error: 'HostError: Error(Contract, #1)' });
if (mapped.code === StellarErrorCode.SIMULATION_FAILED) {
  console.error(mapped.message);
}
```

## Enumeration Members

### BAD\_AUTH

> **BAD\_AUTH**: `"BAD_AUTH"`

Defined in: [errors/mapper.ts:22](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L22)

Transaction authorization or signature validation failed.

***

### BAD\_SEQUENCE

> **BAD\_SEQUENCE**: `"BAD_SEQUENCE"`

Defined in: [errors/mapper.ts:26](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L26)

The account sequence number is out of date or invalid.

***

### HTTP\_ERROR

> **HTTP\_ERROR**: `"HTTP_ERROR"`

Defined in: [errors/mapper.ts:36](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L36)

An HTTP request to a remote service failed.

***

### INSUFFICIENT\_BALANCE

> **INSUFFICIENT\_BALANCE**: `"INSUFFICIENT_BALANCE"`

Defined in: [errors/mapper.ts:18](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L18)

The source account does not have enough balance for the operation.

***

### RESOURCE\_EXHAUSTED

> **RESOURCE\_EXHAUSTED**: `"RESOURCE_EXHAUSTED"`

Defined in: [errors/mapper.ts:30](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L30)

Soroban execution exceeded CPU or memory resource limits.

***

### RESTORE\_REQUIRED

> **RESTORE\_REQUIRED**: `"RESTORE_REQUIRED"`

Defined in: [errors/mapper.ts:32](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L32)

Expired Soroban contract data must be restored before invocation.

***

### SIMULATION\_FAILED

> **SIMULATION\_FAILED**: `"SIMULATION_FAILED"`

Defined in: [errors/mapper.ts:28](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L28)

Soroban contract simulation failed.

***

### TRANSACTION\_MALFORMED

> **TRANSACTION\_MALFORMED**: `"TRANSACTION_MALFORMED"`

Defined in: [errors/mapper.ts:24](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L24)

The transaction structure or one of its operations is malformed.

***

### TRUSTLINE\_NOT\_ESTABLISHED

> **TRUSTLINE\_NOT\_ESTABLISHED**: `"TRUSTLINE_NOT_ESTABLISHED"`

Defined in: [errors/mapper.ts:20](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L20)

The asset trustline is missing on the account.

***

### UNKNOWN\_ERROR

> **UNKNOWN\_ERROR**: `"UNKNOWN_ERROR"`

Defined in: [errors/mapper.ts:38](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L38)

The failure did not match any known Stellar error pattern.

***

### VALIDATION\_ERROR

> **VALIDATION\_ERROR**: `"VALIDATION_ERROR"`

Defined in: [errors/mapper.ts:34](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L34)

An input value or parameter failed validation.
