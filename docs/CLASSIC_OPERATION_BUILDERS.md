# Sponsorship, AMM and issuer transactions

These helpers build unsigned classic Stellar transactions. They do not access the
network, sign, or submit. Import every helper and its parameter types from
`astral-loom-kit`. `sourceSequence` / `sponsorSequence` is the current account
sequence: the built transaction uses the next sequence. Obtain a fresh sequence
before building another transaction. Fees are per operation; timeout defaults to
180 seconds, and `timeout: 0` explicitly disables expiration. Memos and CAP-21
`preconditions` are supported throughout.

## Sponsored reserves

```ts
import { Asset, Operation } from '@stellar/stellar-sdk';
import { buildSponsoredTransaction, buildSponsoredCreateAccount,
  buildSponsoredTrustline } from 'astral-loom-kit';

const usd = new Asset('USD', issuer);
const sponsorship = { sponsor, sponsoredAccount, sponsorSequence: '42',
  network: 'testnet' as const };
const tx = buildSponsoredTransaction({ ...sponsorship,
  operations: [Operation.changeTrust({ asset: usd })] });
const create = buildSponsoredCreateAccount({ ...sponsorship, startingBalance: '0' });
const trust = buildSponsoredTrustline({ ...sponsorship, asset: usd, limit: '1000' });
```

The transaction source is the sponsor. The first operation begins sponsorship
with the sponsor as its explicit source; the final operation ends sponsorship
with the sponsored account as its explicit source. Unsourced inner operations
receive the sponsored account as their source; caller-specified sources are
preserved without mutating the input operations. Account creation is explicitly
sourced from the sponsor, who provides the starting balance. Both accounts must
sign where required by the operations; the new account must also authorize the
end-sponsorship operation. Starting balance zero is valid when sponsorship pays
its reserves. Trustline creation is sourced from the sponsored account and also
accepts a `LiquidityPoolAsset`. A pair of wrappers leaves room for 1–98 inner
operations. Equal sponsor/sponsored addresses and nested wrappers are rejected.

## Sponsorship revocation

`buildRevokeSponsorship({ ...common, target })` accepts exactly these target forms:

| `type` | Fields |
| --- | --- |
| `account` | `account` |
| `trustline` | `account`, `asset: Asset \| LiquidityPoolId` |
| `offer` | `seller`, `offerId` (positive int64 decimal string) |
| `data` | `account`, `name` (1–64 UTF-8 bytes) |
| `claimableBalance` | `balanceId` (72 hex characters, version-zero prefix) |
| `liquidityPool` | `liquidityPoolId` (64 hex characters) |
| `signer` | `account`, `signer` |

The signer object contains exactly one of `ed25519PublicKey`, `preAuthTx`,
`sha256Hash`, or `ed25519SignedPayload`. Hashes are 32-byte arrays or 64-character
hex strings; public keys and signed payloads are checksum-validated StrKeys.
The ledger still enforces whether the source can revoke a particular sponsorship.

## Liquidity pools

`deriveLiquidityPoolId(assetA, assetB)` canonically sorts the SDK `Asset` objects
and derives the CAP-38 constant-product pool ID with its fixed 30 basis-point fee.
Identical pairs are rejected.

```ts
import { buildLiquidityPoolDeposit, buildLiquidityPoolWithdraw } from 'astral-loom-kit';

const common = { source, sourceSequence: '42', network: 'testnet' as const };
const deposit = buildLiquidityPoolDeposit({ ...common, assetA: usd, assetB: Asset.native(),
  maxAmountA: '200', maxAmountB: '100', minPrice: { n: 3, d: 2 }, maxPrice: '2' });
const withdraw = buildLiquidityPoolWithdraw({ ...common, assetA: usd, assetB: Asset.native(),
  amount: '5', minAmountA: '1', minAmountB: '1' });
```

Amounts and deposit price bounds refer to the **caller's asset order**. Reversing
the canonical order swaps A/B amounts, and changes the canonical price interval
to `[1 / callerMaxPrice, 1 / callerMinPrice]`. Prices are positive decimal strings
or `{ n, d }` integer ratios; they must reduce exactly to positive int32 components
rather than silently approximate a slippage boundary. Bounds are compared with
BigInt cross multiplication. Classic amounts (including withdrawal limits) must
be positive decimal strings within signed int64 stroop range, with at most seven
fractional digits. The withdrawal `amount` denotes pool shares, not either asset.

## Issuer controls

`buildClawback({ ...common, asset, from, amount })` requires a non-native SDK
asset and a checksum-valid `from` account. `buildClawbackClaimableBalance({
...common, balanceId })` takes the full version-zero claimable balance ID.
The transaction source must have the issuer authority required by Stellar.

`buildSetTrustLineFlags({ ...common, asset, trustor, set, clear })` accepts boolean
selections with keys `authorized`, `authorizedToMaintainLiabilities`, and
`clawbackEnabled`. `true` selects a flag to set/clear; `false` leaves it unchanged.
Setting and clearing the same flag is rejected. At least one change is required.
`clawbackEnabled` can only be cleared on a trustline; enabling clawbacks is an
issuer account setting. Full and maintain-liabilities authorization cannot both
be enabled. Native assets and malformed account keys are rejected.

All builders map failures with `mapStellarError()` and throw `StellarKitError`,
including malformed IDs, amounts, keys, fees, sequences, timeouts and SDK errors.
Transaction construction does not establish that an operation is authorized or
that its target exists; those checks remain with the ledger.
