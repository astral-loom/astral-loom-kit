[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / FailoverSorobanClient

# Class: FailoverSorobanClient

Defined in: network/failover.ts:283

Multi-endpoint Soroban RPC client with automatic failover and circuit-breaker health tracking.

## Extends

- [`FailoverNetworkClient`](FailoverNetworkClient.md)\<`rpc.Server`\>

## Constructors

### Constructor

> **new FailoverSorobanClient**(`options`): `FailoverSorobanClient`

Defined in: network/failover.ts:284

#### Parameters

##### options

[`FailoverClientOptions`](../interfaces/FailoverClientOptions.md)\<`RpcServer`\>

#### Returns

`FailoverSorobanClient`

#### Overrides

[`FailoverNetworkClient`](FailoverNetworkClient.md).[`constructor`](FailoverNetworkClient.md#constructor)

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

#### Inherited from

[`FailoverNetworkClient`](FailoverNetworkClient.md).[`execute`](FailoverNetworkClient.md#execute)

***

### getEndpointHealth()

> **getEndpointHealth**(): [`EndpointHealth`](../interfaces/EndpointHealth.md)[]

Defined in: network/failover.ts:219

Returns a point-in-time health snapshot for every configured endpoint.

#### Returns

[`EndpointHealth`](../interfaces/EndpointHealth.md)[]

#### Inherited from

[`FailoverNetworkClient`](FailoverNetworkClient.md).[`getEndpointHealth`](FailoverNetworkClient.md#getendpointhealth)

***

### resetHealth()

> **resetHealth**(): `void`

Defined in: network/failover.ts:240

Resets all endpoint health counters and clears active cooldowns.

#### Returns

`void`

#### Inherited from

[`FailoverNetworkClient`](FailoverNetworkClient.md).[`resetHealth`](FailoverNetworkClient.md#resethealth)
