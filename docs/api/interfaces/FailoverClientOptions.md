[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / FailoverClientOptions

# Interface: FailoverClientOptions\<TClient\>

Defined in: network/failover.ts:16

## Type Parameters

### TClient

`TClient`

## Properties

### allowHttp?

> `optional` **allowHttp?**: `boolean`

Defined in: network/failover.ts:26

Explicitly allow plain HTTP endpoints (e.g. local dev). Defaults to false (HTTPS only).

***

### clientFactory?

> `optional` **clientFactory?**: (`url`, `allowHttp`) => `TClient`

Defined in: network/failover.ts:30

Optional factory to instantiate or mock the underlying client per endpoint URL.

#### Parameters

##### url

`string`

##### allowHttp

`boolean`

#### Returns

`TClient`

***

### cooldownMs?

> `optional` **cooldownMs?**: `number`

Defined in: network/failover.ts:22

Cooldown duration in milliseconds before re-enabling a tripped endpoint. Defaults to 30000ms.

***

### endpoints

> **endpoints**: `string`[]

Defined in: network/failover.ts:18

Ordered list of endpoint URLs (primary first, then backups).

***

### failureThreshold?

> `optional` **failureThreshold?**: `number`

Defined in: network/failover.ts:20

Consecutive retryable failures before tripping cooldown. Defaults to 3.

***

### now?

> `optional` **now?**: () => `number`

Defined in: network/failover.ts:28

Optional clock function for deterministic testing. Defaults to `Date.now`.

#### Returns

`number`

***

### timeoutMs?

> `optional` **timeoutMs?**: `number`

Defined in: network/failover.ts:24

Per-request timeout in milliseconds. Defaults to 15000ms. Pass 0 to disable.
