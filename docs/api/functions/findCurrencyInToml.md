[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / findCurrencyInToml

# Function: findCurrencyInToml()

> **findCurrencyInToml**(`toml`, `code`, `issuer?`): [`StellarTomlCurrency`](../interfaces/StellarTomlCurrency.md) \| `undefined`

Defined in: sep/toml.ts:674

Looks up a currency entry inside a parsed SEP-0001 `StellarToml` by asset `code`
and optional `issuer` public key.

## Parameters

### toml

[`StellarToml`](../interfaces/StellarToml.md)

### code

`string`

### issuer?

`string`

## Returns

[`StellarTomlCurrency`](../interfaces/StellarTomlCurrency.md) \| `undefined`
