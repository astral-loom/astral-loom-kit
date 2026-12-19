[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / decodeJwtPayload

# Function: decodeJwtPayload()

> **decodeJwtPayload**(`token`): [`Sep10JwtClaims`](../interfaces/Sep10JwtClaims.md)

Defined in: sep/sep10.ts:116

Safely decodes the payload claims (`sub`, `iss`, `iat`, `exp`, etc.) of a JWT
without requiring external JWT libraries.

## Parameters

### token

`string`

## Returns

[`Sep10JwtClaims`](../interfaces/Sep10JwtClaims.md)
