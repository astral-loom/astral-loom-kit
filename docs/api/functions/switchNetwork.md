[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / switchNetwork

# Function: switchNetwork()

> **switchNetwork**(`name`): `HorizonServer`

Defined in: [network/config.ts:107](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/network/config.ts#L107)

Returns a configured Horizon Server instance for the given network name.

## Parameters

### name

[`NetworkName`](../type-aliases/NetworkName.md)

Network name to connect to.

## Returns

`HorizonServer`

A Horizon server instance for the selected network.

## Throws

When the network name is unknown.

## Example

```ts
import { switchNetwork } from 'astral-loom-kit';

const server = switchNetwork('testnet');
const ledger = await server.ledgers().order('desc').limit(1).call();
console.log(ledger.records[0].sequence);
```
