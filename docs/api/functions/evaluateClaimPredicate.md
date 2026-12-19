[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / evaluateClaimPredicate

# Function: evaluateClaimPredicate()

> **evaluateClaimPredicate**(`predicate`, `nowMs?`, `lastModifiedMs?`): [`ClaimPredicateEvaluation`](../interfaces/ClaimPredicateEvaluation.md)

Defined in: horizon/claimables.ts:197

Evaluates a Horizon recursive claim predicate (`unconditional`, `abs_before`,
`abs_before_epoch`, `rel_before`, `not`, `and`, `or`) at `nowMs` relative to `lastModifiedMs`.

## Parameters

### predicate

[`ClaimPredicate`](../interfaces/ClaimPredicate.md)

### nowMs?

`number` = `...`

### lastModifiedMs?

`number` = `nowMs`

## Returns

[`ClaimPredicateEvaluation`](../interfaces/ClaimPredicateEvaluation.md)
