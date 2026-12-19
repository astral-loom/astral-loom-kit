[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / diffSimulationFootprint

# Function: diffSimulationFootprint()

> **diffSimulationFootprint**(`simulation`): [`FootprintDiff`](../interfaces/FootprintDiff.md)

Defined in: soroban/footprint-diff.ts:633

Compare a Soroban simulation footprint with its state changes.

The function decodes `transactionData` footprint keys into human-readable
ledger key objects. Contract data keys are classified as contract instance,
persistent or temporary, and contract code, account and trustline keys are
classified by their ledger type. State change before/after values for
contract data entries are decoded with `scValToJs`.

Read-only simulations with no writes return empty `readWriteKeys`,
`created`, `updated` and `deleted` arrays.

## Parameters

### simulation

`unknown`

Parsed or raw Soroban simulation response containing `transactionData` and optional `stateChanges`.

## Returns

[`FootprintDiff`](../interfaces/FootprintDiff.md)

The decoded footprint keys, grouped state changes and a summary.

## Throws

When the simulation is invalid or a simulation error is present.

## Example

```ts
import { diffSimulationFootprint } from 'astral-loom-kit';

const diff = diffSimulationFootprint(simulation);
console.log(diff.readOnlyKeys, diff.readWriteKeys);
console.log(diff.summary.totalFootprintKeys);
```
