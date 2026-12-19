[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / ClaimPredicateSpec

# Type Alias: ClaimPredicateSpec

> **ClaimPredicateSpec** = \{ `type`: `"unconditional"`; \} \| \{ `timestamp`: `number` \| `bigint`; `type`: `"beforeAbsTime"`; \} \| \{ `seconds`: `number` \| `bigint`; `type`: `"beforeRelTime"`; \} \| \{ `predicate`: `ClaimPredicateSpec`; `type`: `"not"`; \} \| \{ `left`: `ClaimPredicateSpec`; `right`: `ClaimPredicateSpec`; `type`: `"and"`; \} \| \{ `left`: `ClaimPredicateSpec`; `right`: `ClaimPredicateSpec`; `type`: `"or"`; \}

Defined in: transactions/claimable.ts:7
