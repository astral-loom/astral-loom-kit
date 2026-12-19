[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / AccountSummary

# Interface: AccountSummary

Defined in: horizon/account.ts:16

## Properties

### balances

> **balances**: (`BalanceLineNative` \| `BalanceLineAsset`\<`"credit_alphanum4"`\> \| `BalanceLineAsset`\<`"credit_alphanum12"`\> \| `BalanceLineLiquidityPool`)[]

Defined in: horizon/account.ts:24

***

### flags

> **flags**: `Flags`

Defined in: horizon/account.ts:27

***

### minimumReserveXlm

> **minimumReserveXlm**: `bigint`

Defined in: horizon/account.ts:21

***

### publicKey

> **publicKey**: `string`

Defined in: horizon/account.ts:17

***

### reserve

> **reserve**: `object`

Defined in: horizon/account.ts:28

#### baseReserveStroops

> **baseReserveStroops**: `bigint`

#### reserveUnits

> **reserveUnits**: `bigint`

#### sponsored

> **sponsored**: `number`

#### sponsoring

> **sponsoring**: `number`

#### subentries

> **subentries**: `number`

***

### sellingLiabilitiesXlm

> **sellingLiabilitiesXlm**: `bigint`

Defined in: horizon/account.ts:22

***

### sequence

> **sequence**: `string`

Defined in: horizon/account.ts:18

***

### signers

> **signers**: `AccountRecordSigners`[]

Defined in: horizon/account.ts:25

***

### spendableXlm

> **spendableXlm**: `bigint`

Defined in: horizon/account.ts:23

***

### thresholds

> **thresholds**: `AccountThresholds`

Defined in: horizon/account.ts:26

***

### totalXlm

> **totalXlm**: `bigint`

Defined in: horizon/account.ts:20

All four XLM accounting values are exact integer STROOPS.
