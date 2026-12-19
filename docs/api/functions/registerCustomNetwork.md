[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / registerCustomNetwork

# Function: registerCustomNetwork()

> **registerCustomNetwork**(`name`, `config`, `options?`): [`NetworkConfig`](../interfaces/NetworkConfig.md)

Defined in: network/config.ts:115

Registers a custom network configuration (e.g. local Stellar Quickstart or a private chain).
Built-in presets (`mainnet`, `testnet`, `futurenet`) cannot be overwritten unless
`options.allowOverride` is explicitly `true`.

## Parameters

### name

`string`

### config

`Omit`\<[`NetworkConfig`](../interfaces/NetworkConfig.md), `"name"`\> & `object`

### options?

[`RegisterCustomNetworkOptions`](../interfaces/RegisterCustomNetworkOptions.md) = `{}`

## Returns

[`NetworkConfig`](../interfaces/NetworkConfig.md)
