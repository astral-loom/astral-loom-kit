# Contributing to Astral Loom Kit

We highly welcome contributions to Astral Loom Kit! Please follow these guidelines to help us maintain a high-quality codebase.

## Local Setup

1. **Clone the repository:**
   ```bash
   git clone https://github.com/astral-loom/astral-loom-kit.git
   cd astral-loom-kit
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Run tests:**
   ```bash
   npm run test
   ```

4. **Build the project:**
   ```bash
   npm run build
   ```

## Coding Conventions

- **TypeScript:** Write all new code in TypeScript.
- **Formatting:** We use Prettier for code formatting. Run `npm run format` to automatically format your code, and `npm run format:check` to verify formatting.
- **Linting:** We use ESLint. Ensure your code passes the linter by running `npm run lint`.
- **Types:** Run `npm run typecheck` to verify TypeScript types without emitting files.
- **Small functions:** Keep functions small, focused, and well-typed.
- **Errors:** Throw `StellarKitError` from new helpers so callers get a stable error code and readable message.

## API Documentation

API reference documentation is generated from TypeScript signatures and JSDoc comments.

- **Update JSDoc:** Every exported function, class, interface and type from `src/index.ts` must have a description. Exported functions and classes must also include `@example` blocks. Document parameters with `@param`, return values with `@returns`, and thrown errors with `@throws`.
- **Check JSDoc completeness:** Run `npm run docs:check` to verify that no public export is missing documentation.
- **Generate API docs:** Run `npm run docs:api` to generate Markdown API reference files under `docs/api/`. The build fails on TypeDoc warnings such as undocumented exports or broken links.
- **CI check:** The CI workflow runs the JSDoc check and generates docs as a dry run to catch documentation regressions.

Example of a documented export:

```ts
/**
 * Builds an unsigned Stellar payment transaction.
 *
 * @param params - Payment parameters.
 * @returns An unsigned Stellar transaction.
 * @throws {MappedError} When the transaction cannot be built.
 *
 * @example
 * ```ts
 * import { buildPayment } from 'astral-loom-kit';
 *
 * const tx = buildPayment(params);
 * ```
 */
export function buildPayment(params: BuildPaymentParams) {
  // ...
}
```

## Pull Request Guidelines

1. **Create a branch** for your feature or bug fix: `git checkout -b feature/my-new-feature` or `git checkout -b fix/my-bug-fix`.
2. **Write tests** for any new utilities or logic.
3. **Ensure CI passes**, including tests, linting, formatting checks, type checking and documentation checks.
4. **Submit a Pull Request** with a clear description of the changes and the problem they solve.

## Adding Wallet Adapters

If you want to add a new wallet adapter (e.g., Albedo, xBull), please implement the `WalletAdapter` interface found in `src/wallets/adapters.ts` and export it from `src/wallets/index.ts`.
