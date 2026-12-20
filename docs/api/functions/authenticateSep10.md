[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / authenticateSep10

# Function: authenticateSep10()

> **authenticateSep10**(`options`): `Promise`\<[`Sep10AuthResult`](../interfaces/Sep10AuthResult.md)\>

Defined in: sep/sep10.ts:180

Performs a strict SEP-0010 Web Authentication handshake using any `WalletAdapter`:
1. Discovers `WEB_AUTH_ENDPOINT` and `SIGNING_KEY` from `stellar.toml` (unless overridden).
2. Requests a challenge transaction from the anchor.
3. Strictly verifies the challenge via `Utils.readChallengeTx()` BEFORE prompting wallet signing.
4. Signs the verified challenge via `adapter.signTransaction()`.
5. Submits the signed challenge and returns the decoded JWT `{ token, claims, expiresAt }`.

## Parameters

### options

[`Sep10AuthOptions`](../interfaces/Sep10AuthOptions.md)

## Returns

`Promise`\<[`Sep10AuthResult`](../interfaces/Sep10AuthResult.md)\>
