[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / FootprintKeyType

# Type Alias: FootprintKeyType

> **FootprintKeyType** = `"contractCode"` \| `"contractInstance"` \| `"persistent"` \| `"temporary"` \| `"account"` \| `"trustline"` \| `"offer"` \| `"data"` \| `"claimableBalance"` \| `"liquidityPool"` \| `"configSetting"` \| `"ttl"` \| `"unknown"`

Defined in: soroban/footprint-diff.ts:26

Classification of a decoded footprint or state change ledger key.

`contractInstance` marks a contract data key for the contract instance entry.
`persistent` and `temporary` mark contract data keys by durability.
