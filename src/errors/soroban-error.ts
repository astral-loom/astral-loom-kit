export const SOROBAN_ERROR_CATEGORIES = [
  'Contract',
  'WasmVm',
  'Context',
  'Storage',
  'Object',
  'Crypto',
  'Events',
  'Budget',
  'Value',
  'Auth',
] as const;

export type SorobanErrorCategory = (typeof SOROBAN_ERROR_CATEGORIES)[number];

export interface ParsedSorobanError {
  category: SorobanErrorCategory;
  /** Numeric custom contract error code (e.g. `4` from `Error(Contract, #4)`). */
  code?: number;
  /** Named error variant (e.g. `InvalidAction`) or resolved custom contract error name. */
  name?: string;
  /** Raw matched Soroban error fragment (e.g. `Error(Contract, #4)`). */
  raw: string;
}

/**
 * Duck-typed subset of `@stellar/stellar-sdk`'s `contract.Spec` so callers can pass
 * either a plain `{ [code: number]: string }` map or a `ContractSpec` instance.
 */
export interface SorobanContractSpecLike {
  entries?: ReadonlyArray<{
    switch?: () => { name?: string };
    udtErrorEnumV0?: () => {
      cases?: () => ReadonlyArray<{
        value: () => number;
        name: () => { toString: () => string };
      }>;
    };
  }>;
}

export type SorobanCustomErrorMap = Record<number, string> | SorobanContractSpecLike;

const CATEGORY_SET = new Set<string>(SOROBAN_ERROR_CATEGORIES);

// Matches e.g. `Error(Contract, #4)`, `HostError: Error(Auth, InvalidAction)`, `Error(Budget, ExceededLimit)`
const SOROBAN_ERROR_PATTERN = /Error\(\s*([A-Za-z]+)\s*,\s*(#(\d+)|([A-Za-z0-9_]+))\s*\)/;

function extractErrorText(errorOrText: unknown): string | null {
  if (typeof errorOrText === 'string') {
    return errorOrText;
  }
  if (typeof errorOrText !== 'object' || errorOrText === null) {
    return null;
  }
  const obj = errorOrText as Record<string, unknown>;

  const simulation = obj.simulation as Record<string, unknown> | undefined;
  if (simulation && typeof simulation.error === 'string' && simulation.error) {
    return simulation.error;
  }

  const result = obj.result as Record<string, unknown> | undefined;
  if (result && typeof result.error === 'string' && result.error) {
    return result.error;
  }

  if (typeof obj.error === 'string' && obj.error) {
    return obj.error;
  }

  if (typeof obj.message === 'string' && obj.message) {
    return obj.message;
  }

  return null;
}

function resolveCustomErrorName(
  code: number,
  customErrorMap?: SorobanCustomErrorMap,
): string | undefined {
  if (!customErrorMap) {
    return undefined;
  }

  if (
    'entries' in customErrorMap &&
    Array.isArray((customErrorMap as SorobanContractSpecLike).entries)
  ) {
    const entries = (customErrorMap as SorobanContractSpecLike).entries ?? [];
    for (const entry of entries) {
      const switchName = entry.switch?.()?.name;
      if (switchName === 'scSpecEntryUdtErrorEnumV0') {
        const cases = entry.udtErrorEnumV0?.()?.cases?.() ?? [];
        for (const c of cases) {
          if (c.value() === code) {
            return c.name().toString();
          }
        }
      }
    }
    return undefined;
  }

  const record = customErrorMap as Record<number, string>;
  const mapped = record[code];
  return typeof mapped === 'string' ? mapped : undefined;
}

/**
 * Parses a Soroban RPC `HostError` / `Error(Category, Detail)` string or error object
 * into structured category, numeric code, and human-readable name.
 *
 * Returns `null` cleanly for non-Soroban errors without throwing.
 */
export function parseSorobanContractError(
  errorOrText: unknown,
  customErrorMap?: SorobanCustomErrorMap,
): ParsedSorobanError | null {
  try {
    const text = extractErrorText(errorOrText);
    if (!text) {
      return null;
    }

    const match = SOROBAN_ERROR_PATTERN.exec(text);
    if (!match) {
      return null;
    }

    const rawCategory = match[1];
    if (!rawCategory || !CATEGORY_SET.has(rawCategory)) {
      return null;
    }

    const category = rawCategory as SorobanErrorCategory;
    const raw = match[0];
    const numericStr = match[3];
    const namedVariant = match[4];

    if (numericStr !== undefined) {
      const code = Number(numericStr);
      const name = resolveCustomErrorName(code, customErrorMap);
      return name !== undefined ? { category, code, name, raw } : { category, code, raw };
    }

    if (namedVariant !== undefined) {
      return { category, name: namedVariant, raw };
    }

    return { category, raw };
  } catch {
    return null;
  }
}
