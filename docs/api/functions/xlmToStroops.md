[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / xlmToStroops

# Function: xlmToStroops()

> **xlmToStroops**(`amount`): `bigint`

Defined in: utils/amounts.ts:188

Converts an XLM (or classic 7-decimal Stellar asset) amount into exact stroops (`bigint`).
Enforces Stellar's 7-decimal precision and signed int64 bounds (`922337203685.4775807`).

## Parameters

### amount

`string` \| `number`

## Returns

`bigint`
