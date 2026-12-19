[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / createHookRegistry

# Function: createHookRegistry()

> **createHookRegistry**(`initialHooks?`): [`HookRegistry`](../interfaces/HookRegistry.md)

Defined in: observability/hooks.ts:93

Creates a composable hook registry that fans out lifecycle events to multiple
listeners (e.g. Sentry + Datadog + custom logger) while isolating failures.
The returned registry itself satisfies `StellarKitHooks` and can be passed
directly into any `hooks` option.

## Parameters

### initialHooks?

[`StellarKitHooks`](../interfaces/StellarKitHooks.md)

## Returns

[`HookRegistry`](../interfaces/HookRegistry.md)
