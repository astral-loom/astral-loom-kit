[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / serializeKitJson

# Function: serializeKitJson()

> **serializeKitJson**(`value`, `space?`): `string`

Defined in: storage/json.ts:23

Serializes a value to JSON while safely preserving JavaScript `bigint`
values (including nested values and large integers) as tagged strings.

## Parameters

### value

`unknown`

### space?

`string` \| `number`

## Returns

`string`
