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

## Pull Request Guidelines

1. Create a feature or fix branch: `git checkout -b feat/my-feature` or `git checkout -b fix/my-bug`.
2. Write or update tests covering your changes.
3. Ensure `lint`, `format:check`, `typecheck`, `test`, and `build` all pass locally.
4. Open a Pull Request linking any related issue (`Closes #<issue>`).

## Bundle Size Budgets

After `npm run build`, run `npm run check:bundle` to verify every `dist/*.mjs` and `dist/*.js` entry point against its gzipped budget and confirm that peer dependencies are never bundled inline. The script exits non-zero when a budget is exceeded or an externalization check fails.

| Entry point | Max gzipped size |
| --- | --- |
| `dist/index.mjs` | 55 KB |
| `dist/index.js` | 55 KB |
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
