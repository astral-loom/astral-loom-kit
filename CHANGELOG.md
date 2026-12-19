# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-06

### Added
- **Full Soroban RPC workflow** (`src/soroban/helpers.ts`): `buildInvokeContractTx` (with contract ID validation & configurable timeout/memo), typed `jsToScVal` & `scValToJs`, `simulateContractCall`, `readContract`, `prepareContractTx` (simulate + `rpc.assembleTransaction`), and `submitAndPollTx`.
- **Re-implemented `XBullAdapter`** (`src/wallets/xbull.ts`) targeting `window.xBullSDK` with full unit test coverage (closes #18).
- **New transaction helpers**: `buildCreateAccount` (closes #19) and `buildAndSignTransaction` (closes #27), plus configurable `timeout` (default 180s) and `memo` across all transaction builders.
- **Network utilities**: `createSorobanServer`, `fundTestnetAccount`, `SIMULATION_SOURCE_ACCOUNT`, and optional Horizon/RPC URL overrides on `getNetwork`.
- **`StellarKitError`** extending `Error` with expanded `StellarErrorCode` coverage (`INSUFFICIENT_FEE`, `TX_EXPIRED`, `NO_DESTINATION`, `LINE_FULL`, `LOW_RESERVE`, `NOT_AUTHORIZED`, `WALLET_NOT_INSTALLED`, `USER_REJECTED`, `SIMULATION_FAILED`, `RESOURCE_EXHAUSTED`, `RESTORE_REQUIRED`).
- Package `"exports"` map, `"sideEffects": false`, and `peerDependencies` configuration.

### Fixed
- Fixed broken Soroban RPC URLs for `testnet` (`https://soroban-testnet.stellar.org`) and `mainnet` (`https://mainnet.sorobanrpc.com`).
- Fixed Futurenet network passphrase (`Test SDF Future Network ; October 2022`).
- Fixed `@stellar/freighter-api` v6 `FreighterApiError` object handling (preventing `Error("[object Object]")`) and lazy dynamic imports for Node/SSR compatibility.
- Fixed `AlbedoAdapter` session key caching (`getPublicKey()` / `disconnect()`), browser detection, and standard network identifiers (`'public' | 'testnet'`).
- Fixed `mapStellarError` false positives on generic wallet `{ error }` payloads, added real Soroban `restorePreamble` object detection, and added Stellar SDK v17 `getResultCodes()` support.
- Added empty and 100-operation limit validation to `buildBatchPayment`.

### Changed
- Extracted `AlbedoAdapter` into `src/wallets/albedo.ts` and `XBullAdapter` into `src/wallets/xbull.ts`.
- Moved `@stellar/stellar-sdk` and optional browser wallet libraries to `peerDependencies`.
- Added strict CI checks for Prettier formatting, `tsc --noEmit` (including tests), and enforcing Trivy scans.

## [0.1.0] - 2026-08-31

### Added
- Initial release with `FreighterAdapter`, `buildPayment`, `buildTrustline`, `buildBatchPayment`, `buildPathPayment`, network presets, and `mapStellarError`.
