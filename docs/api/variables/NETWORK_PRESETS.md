[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / NETWORK\_PRESETS

# Variable: NETWORK\_PRESETS

> `const` **NETWORK\_PRESETS**: `Record`\<[`NetworkName`](../type-aliases/NetworkName.md), [`NetworkConfig`](../interfaces/NetworkConfig.md)\>

Defined in: [network/config.ts:47](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/network/config.ts#L47)

Preset network configurations for mainnet, testnet and futurenet.

## Example

```ts
import { NETWORK_PRESETS } from 'astral-loom-kit';

console.log(NETWORK_PRESETS.testnet.url);
```
