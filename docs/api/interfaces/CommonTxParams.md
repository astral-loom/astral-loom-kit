[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / CommonTxParams

# Interface: CommonTxParams

Defined in: transactions/helpers.ts:124

## Extended by

- [`BuildPaymentParams`](BuildPaymentParams.md)
- [`BuildCreateAccountParams`](BuildCreateAccountParams.md)
- [`BuildTrustlineParams`](BuildTrustlineParams.md)
- [`BuildBatchPaymentParams`](BuildBatchPaymentParams.md)
- [`BuildPathPaymentParams`](BuildPathPaymentParams.md)
- [`BuildRevokeSponsorshipParams`](BuildRevokeSponsorshipParams.md)
- [`BuildLiquidityPoolDepositParams`](BuildLiquidityPoolDepositParams.md)
- [`BuildLiquidityPoolWithdrawParams`](BuildLiquidityPoolWithdrawParams.md)
- [`BuildClawbackParams`](BuildClawbackParams.md)
- [`BuildClawbackClaimableBalanceParams`](BuildClawbackClaimableBalanceParams.md)
- [`BuildSetTrustLineFlagsParams`](BuildSetTrustLineFlagsParams.md)
- [`BuildManageDataParams`](BuildManageDataParams.md)
- [`BuildSetOptionsParams`](BuildSetOptionsParams.md)
- [`BuildAccountMergeParams`](BuildAccountMergeParams.md)
- [`BuildCreateClaimableBalanceParams`](BuildCreateClaimableBalanceParams.md)
- [`BuildClaimClaimableBalanceParams`](BuildClaimClaimableBalanceParams.md)
- [`BuildManageSellOfferParams`](BuildManageSellOfferParams.md)
- [`BuildManageBuyOfferParams`](BuildManageBuyOfferParams.md)
- [`BuildPassiveSellOfferParams`](BuildPassiveSellOfferParams.md)
- [`BuildCancelOfferParams`](BuildCancelOfferParams.md)
- [`InvokeContractParams`](InvokeContractParams.md)
- [`BuildExtendFootprintTtlParams`](BuildExtendFootprintTtlParams.md)

## Properties

### fee?

> `optional` **fee?**: `string`

Defined in: transactions/helpers.ts:128

***

### memo?

> `optional` **memo?**: `Memo`\<`MemoType`\>

Defined in: transactions/helpers.ts:132

Optional Stellar transaction memo.

***

### network

> **network**: [`CustomNetworkName`](../type-aliases/CustomNetworkName.md)

Defined in: transactions/helpers.ts:127

***

### preconditions?

> `optional` **preconditions?**: [`TransactionPreconditionsInput`](TransactionPreconditionsInput.md)

Defined in: transactions/helpers.ts:134

Optional CAP-21 transaction preconditions.

***

### source

> **source**: `string`

Defined in: transactions/helpers.ts:125

***

### sourceSequence

> **sourceSequence**: `string`

Defined in: transactions/helpers.ts:126

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: transactions/helpers.ts:130

Transaction timeout in seconds. Defaults to 180s. Pass 0 for infinite timeout.
