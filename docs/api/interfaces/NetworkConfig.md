[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / NetworkConfig

# Interface: NetworkConfig

Defined in: [network/config.ts:26](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/network/config.ts#L26)

Connection settings for a Stellar network.

## Example

```ts
import { NETWORK_PRESETS, type NetworkConfig } from 'astral-loom-kit';

const config: NetworkConfig = NETWORK_PRESETS.testnet;
console.log(config.rpcUrl);
```

## Properties

### name

> **name**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: [network/config.ts:28](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/network/config.ts#L28)

Network name.

***

### networkPassphrase

> **networkPassphrase**: `string`

Defined in: [network/config.ts:34](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/network/config.ts#L34)

Network passphrase used to sign transactions.

***

### rpcUrl

> **rpcUrl**: `string`

Defined in: [network/config.ts:32](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/network/config.ts#L32)

Soroban RPC base URL.

***

### url

> **url**: `string`

Defined in: [network/config.ts:30](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/network/config.ts#L30)

Horizon API base URL.
