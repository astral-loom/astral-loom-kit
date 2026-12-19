[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / getNetwork

# Function: getNetwork()

> **getNetwork**(`name`): [`NetworkConfig`](../interfaces/NetworkConfig.md)

Defined in: [network/config.ts:83](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/network/config.ts#L83)

Retrieves the network configuration for a given network name.

## Parameters

### name

[`NetworkName`](../type-aliases/NetworkName.md)

Network name to look up.

## Returns

[`NetworkConfig`](../interfaces/NetworkConfig.md)

The matching network configuration.

## Throws

When the network name is unknown.

## Example

```ts
import { getNetwork } from 'astral-loom-kit';

const config = getNetwork('testnet');
console.log(config.networkPassphrase);
```
