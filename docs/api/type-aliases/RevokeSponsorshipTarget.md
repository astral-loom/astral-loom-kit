[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / RevokeSponsorshipTarget

# Type Alias: RevokeSponsorshipTarget

> **RevokeSponsorshipTarget** = \{ `account`: `string`; `type`: `"account"`; \} \| \{ `account`: `string`; `asset`: `Asset` \| `LiquidityPoolId`; `type`: `"trustline"`; \} \| \{ `offerId`: `string`; `seller`: `string`; `type`: `"offer"`; \} \| \{ `account`: `string`; `name`: `string`; `type`: `"data"`; \} \| \{ `balanceId`: `string`; `type`: `"claimableBalance"`; \} \| \{ `liquidityPoolId`: `string`; `type`: `"liquidityPool"`; \} \| \{ `account`: `string`; `signer`: [`SponsorshipSigner`](SponsorshipSigner.md); `type`: `"signer"`; \}

Defined in: transactions/sponsorship.ts:149
