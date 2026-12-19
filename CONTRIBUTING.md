# Contributing to Astral Loom Kit

We welcome contributions to `astral-loom-kit`! Please follow these guidelines to help maintain a reliable, well-typed Stellar & Soroban SDK.

## Local Setup

1. **Clone the repository:**
   ```bash
   git clone https://github.com/astral-loom/astral-loom-kit.git
   cd astral-loom-kit
   ```

2. **Install dependencies (Node.js >= 22):**
   ```bash
   npm install
   ```

3. **Run verification checks:**
   ```bash
   npm run lint
   npm run format:check
   npm run typecheck
   npm test
   npm run build
   npm run check:bundle
   ```

## Coding Conventions

- **TypeScript:** Write all new code in strict TypeScript (avoid `any`).
- **Formatting:** Format code with Prettier (`npm run format`).
- **Linting:** Ensure ESLint passes with `npm run lint`.
- **Error Handling:** Map and throw `StellarKitError` via `mapStellarError()` so consumers always receive real `Error` instances with typed codes.
- **Testing:** Add unit and integration tests for both happy paths and error cases.

## API Documentation

API reference documentation is generated from TypeScript signatures and JSDoc comments.

- **Update JSDoc:** Every exported function, class, interface and type from `src/index.ts` must have a description. Exported functions and classes must also include `@example` blocks. Document parameters with `@param`, return values with `@returns`, and thrown errors with `@throws`.
- **Check JSDoc completeness:** Run `npm run docs:check` to verify that no public export is missing documentation.
- **Generate API docs:** Run `npm run docs:api` to generate Markdown API reference files under `docs/api/`. The build fails on TypeDoc warnings such as undocumented exports or broken links.
- **CI check:** The CI workflow runs the JSDoc check to catch documentation regressions.

## Pull Request Guidelines

1. Create a feature or fix branch: `git checkout -b feat/my-feature` or `git checkout -b fix/my-bug`.
2. Write or update tests covering your changes.
3. Ensure `lint`, `format:check`, `typecheck`, `test`, and `build` all pass locally.
4. Open a Pull Request linking any related issue (`Closes #<issue>`).

## Bundle Size Budgets

After `npm run build`, run `npm run check:bundle` to verify every `dist/*.mjs` and `dist/*.js` entry point against its gzipped budget and confirm that peer dependencies are never bundled inline. The script exits non-zero when a budget is exceeded or an externalization check fails.

| Entry point | Max gzipped size |
| --- | --- |
| `dist/index.mjs` | 62 KB |
| `dist/index.js` | 62 KB |
| Any other `dist/*.mjs` or `dist/*.js` entry point | 25 KB (default) |

The configured budgets live in `scripts/check-bundle-size.ts` (`BUNDLE_BUDGETS_KB` and `DEFAULT_BUNDLE_BUDGET_KB`). Update this table whenever a budget changes.

The following peer dependencies must always remain external (never inlined into `dist/`):

- `@stellar/stellar-sdk`
- `@stellar/freighter-api`
- `@albedo-link/intent`

## Adding Wallet Adapters

To add support for another Stellar wallet, implement the `WalletAdapter` interface in `src/wallets/adapters.ts`, place the implementation in its own file (`src/wallets/<wallet>.ts`) with full unit tests (`src/wallets/<wallet>.test.ts`), and export it from `src/wallets/index.ts`.

## Integration guides

- [Architecture and errors](docs/ARCHITECTURE.md)
- [Soroban calls and restoration](docs/SOROBAN_GUIDE.md)
- [Custom wallet adapters](docs/WALLET_ADAPTERS.md)

## Performance Benchmarks

High-throughput benchmarks live in `src/__benchmarks__/core.bench.ts` and are excluded from `npm test` so normal test runs stay fast.

### Running Benchmarks

Requires Node.js >= 22:

```bash
npm run bench
```

### Baseline Numbers (Apple Silicon, Node.js v24.22.1)

| Benchmark | Throughput (`ops/sec`) | `p99` (ms) |
| --- | ---: | ---: |
| `buildPayment` (single XLM payment) | ~25,245 | 0.1396 |
| `buildBatchPayment` (100 operations) | ~657 | 2.2321 |
| `jsToScVal` (`i128`) | ~2,400,575 | 0.0008 |
| `scValToJs` (`i128`) | ~1,908,717 | 0.0007 |
| `jsToScVal` (`address`) | ~247,712 | 0.0087 |
| `scValToJs` (`address`) | ~150,292 | 0.0144 |
| `jsToScVal` + `scValToJs` (nested round-trip) | ~67,503 | 0.0615 |
| `scValToJs` (pre-encoded nested) | ~216,900 | 0.0158 |
| `mapStellarError` (Horizon `result_codes`) | ~83,827 | 0.0255 |
| `mapStellarError` (Soroban simulation error) | ~83,241 | 0.0187 |
| `mapStellarError` (fallback `Error` message) | ~81,017 | 0.0192 |
| `validatePreSubmissionTx` (single payment XDR) | ~164,782 | 0.0147 |
| `validatePreSubmissionTx` (100-op batch XDR) | ~7,916 | 0.2265 |

### Profiling

To capture a V8 CPU profile for hotspot analysis:

```bash
NODE_OPTIONS="--cpu-prof" npm run bench
```

Load the generated `*.cpuprofile` file in Chrome DevTools (**Performance** tab) or `speedscope` to inspect flamegraphs.
