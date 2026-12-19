[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / AssetRegistry

# Class: AssetRegistry

Defined in: assets/registry.ts:67

One network per registry. A successful load replaces the current list.

## Constructors

### Constructor

> **new AssetRegistry**(`network?`, `ttlMs?`): `AssetRegistry`

Defined in: assets/registry.ts:73

#### Parameters

##### network?

[`CustomNetworkName`](../type-aliases/CustomNetworkName.md) = `'mainnet'`

##### ttlMs?

`number` = `300_000`

#### Returns

`AssetRegistry`

## Methods

### get()

> **get**(`key`): [`RegisteredAsset`](../interfaces/RegisteredAsset.md) \| `undefined`

Defined in: assets/registry.ts:127

#### Parameters

##### key

`string`

#### Returns

[`RegisteredAsset`](../interfaces/RegisteredAsset.md) \| `undefined`

***

### load()

> **load**(`source`): `Promise`\<`void`\>

Defined in: assets/registry.ts:97

#### Parameters

##### source

`string` \| readonly `unknown`[] \| \{ `assets`: readonly `unknown`[]; \}

#### Returns

`Promise`\<`void`\>

***

### search()

> **search**(`query`): [`RegisteredAsset`](../interfaces/RegisteredAsset.md)[]

Defined in: assets/registry.ts:130

#### Parameters

##### query

`string`

#### Returns

[`RegisteredAsset`](../interfaces/RegisteredAsset.md)[]
