[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / HookRegistry

# Interface: HookRegistry

Defined in: observability/hooks.ts:51

## Extends

- [`StellarKitHooks`](StellarKitHooks.md)

## Properties

### clear

> **clear**: () => `void`

Defined in: observability/hooks.ts:55

Removes all registered hooks.

#### Returns

`void`

***

### hasHooks

> **hasHooks**: () => `boolean`

Defined in: observability/hooks.ts:57

Returns true when at least one hook set is registered.

#### Returns

`boolean`

***

### onError?

> `optional` **onError?**: (`event`) => `void`

Defined in: observability/hooks.ts:48

#### Parameters

##### event

[`ErrorHookEvent`](ErrorHookEvent.md)

#### Returns

`void`

#### Inherited from

[`StellarKitHooks`](StellarKitHooks.md).[`onError`](StellarKitHooks.md#onerror)

***

### onSimulationEnd?

> `optional` **onSimulationEnd?**: (`event`) => `void`

Defined in: observability/hooks.ts:45

#### Parameters

##### event

[`SimulationEndEvent`](SimulationEndEvent.md)

#### Returns

`void`

#### Inherited from

[`StellarKitHooks`](StellarKitHooks.md).[`onSimulationEnd`](StellarKitHooks.md#onsimulationend)

***

### onSimulationStart?

> `optional` **onSimulationStart?**: (`event`) => `void`

Defined in: observability/hooks.ts:44

#### Parameters

##### event

[`SimulationStartEvent`](SimulationStartEvent.md)

#### Returns

`void`

#### Inherited from

[`StellarKitHooks`](StellarKitHooks.md).[`onSimulationStart`](StellarKitHooks.md#onsimulationstart)

***

### onTxConfirmed?

> `optional` **onTxConfirmed?**: (`event`) => `void`

Defined in: observability/hooks.ts:47

#### Parameters

##### event

[`TxConfirmedEvent`](TxConfirmedEvent.md)

#### Returns

`void`

#### Inherited from

[`StellarKitHooks`](StellarKitHooks.md).[`onTxConfirmed`](StellarKitHooks.md#ontxconfirmed)

***

### onTxSubmitted?

> `optional` **onTxSubmitted?**: (`event`) => `void`

Defined in: observability/hooks.ts:46

#### Parameters

##### event

[`TxSubmittedEvent`](TxSubmittedEvent.md)

#### Returns

`void`

#### Inherited from

[`StellarKitHooks`](StellarKitHooks.md).[`onTxSubmitted`](StellarKitHooks.md#ontxsubmitted)

***

### register

> **register**: (`hooks`) => () => `void`

Defined in: observability/hooks.ts:53

Registers a hook set and returns an unsubscribe function.

#### Parameters

##### hooks

[`StellarKitHooks`](StellarKitHooks.md)

#### Returns

() => `void`

***

### size

> **size**: () => `number`

Defined in: observability/hooks.ts:59

Returns the number of registered hook sets.

#### Returns

`number`
