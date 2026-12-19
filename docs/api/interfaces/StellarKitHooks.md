[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / StellarKitHooks

# Interface: StellarKitHooks

Defined in: observability/hooks.ts:43

## Extended by

- [`HookRegistry`](HookRegistry.md)

## Properties

### onError?

> `optional` **onError?**: (`event`) => `void`

Defined in: observability/hooks.ts:48

#### Parameters

##### event

[`ErrorHookEvent`](ErrorHookEvent.md)

#### Returns

`void`

***

### onSimulationEnd?

> `optional` **onSimulationEnd?**: (`event`) => `void`

Defined in: observability/hooks.ts:45

#### Parameters

##### event

[`SimulationEndEvent`](SimulationEndEvent.md)

#### Returns

`void`

***

### onSimulationStart?

> `optional` **onSimulationStart?**: (`event`) => `void`

Defined in: observability/hooks.ts:44

#### Parameters

##### event

[`SimulationStartEvent`](SimulationStartEvent.md)

#### Returns

`void`

***

### onTxConfirmed?

> `optional` **onTxConfirmed?**: (`event`) => `void`

Defined in: observability/hooks.ts:47

#### Parameters

##### event

[`TxConfirmedEvent`](TxConfirmedEvent.md)

#### Returns

`void`

***

### onTxSubmitted?

> `optional` **onTxSubmitted?**: (`event`) => `void`

Defined in: observability/hooks.ts:46

#### Parameters

##### event

[`TxSubmittedEvent`](TxSubmittedEvent.md)

#### Returns

`void`
