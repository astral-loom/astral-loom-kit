[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / FailoverNetworkClient

# Class: FailoverNetworkClient\<TClient\>

Defined in: network/failover.ts:117

Generic multi-endpoint failover client with circuit-breaker cooldowns,
health diagnostics, and automatic fallback on transient transport errors.

## Extended by

- [`FailoverSorobanClient`](FailoverSorobanClient.md)
- [`FailoverHorizonClient`](FailoverHorizonClient.md)

## Type Parameters

### TClient

`TClient`

## Constructors

### Constructor

> **new FailoverNetworkClient**\<`TClient`\>(`options`, `defaultFactory`): `FailoverNetworkClient`\<`TClient`\>

Defined in: network/failover.ts:124

#### Parameters

##### options

[`FailoverClientOptions`](../interfaces/FailoverClientOptions.md)\<`TClient`\>

##### defaultFactory

(`url`, `allowHttp`) => `TClient`

#### Returns

`FailoverNetworkClient`\<`TClient`\>

## Methods

### execute()

> **execute**\<`TResult`\>(`operation`): `Promise`\<`TResult`\>

Defined in: network/failover.ts:161

Executes an async operation against the healthiest available endpoint,
automatically failing over to backup endpoints on transient `429`/`5xx`/timeout
errors while immediately surfacing deterministic client/simulation errors.

#### Type Parameters

##### TResult

`TResult`

#### Parameters

##### operation

(`client`, `endpointUrl`) => `Promise`\<`TResult`\>

#### Returns

`Promise`\<`TResult`\>

***

### getEndpointHealth()

> **getEndpointHealth**(): [`EndpointHealth`](../interfaces/EndpointHealth.md)[]

Defined in: network/failover.ts:219

Returns a point-in-time health snapshot for every configured endpoint.

#### Returns

[`EndpointHealth`](../interfaces/EndpointHealth.md)[]

***

### resetHealth()

> **resetHealth**(): `void`

Defined in: network/failover.ts:240

Resets all endpoint health counters and clears active cooldowns.

#### Returns

`void`
