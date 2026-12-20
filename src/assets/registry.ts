import { Asset, StrKey } from '@stellar/stellar-sdk';
import { getNetwork, type CustomNetworkName } from '../network';
import { mapStellarError } from '../errors';
import {
  DEFAULT_MAX_NESTING_DEPTH,
  guardJsonNestingDepth,
  stripUnsafeKeys,
} from '../security/sanitize';

export interface RegisteredAsset {
  readonly code?: string;
  readonly issuer?: string;
  readonly contractId: string;
  readonly name?: string | undefined;
  readonly domain?: string | undefined;
  readonly icon?: string | undefined;
  readonly decimals: number;
}

function secureUrl(raw: string): string {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password)
    throw new Error('Expected an HTTPS URL without credentials');
  return url.href;
}

function parseAsset(value: unknown, passphrase: string): RegisteredAsset | undefined {
  if (!value || typeof value !== 'object') return;
  const {
    code,
    issuer,
    contract,
    contractId = contract,
    name,
    domain,
    icon,
    decimals = 7,
  } = value as Record<string, unknown>;
  if (name !== undefined && typeof name !== 'string') return;
  if (domain !== undefined && typeof domain !== 'string') return;
  if (typeof decimals !== 'number' || !Number.isInteger(decimals) || decimals < 0 || decimals > 255)
    return;
  if (icon !== undefined && typeof icon !== 'string') return;
  if (contract !== undefined && contract !== contractId) return;
  const metadata = {
    name,
    domain,
    icon: icon === undefined ? undefined : secureUrl(icon),
    decimals,
  };
  if (
    issuer === undefined &&
    code === undefined &&
    typeof contractId === 'string' &&
    StrKey.isValidContract(contractId)
  ) {
    return { contractId, ...metadata };
  }
  if (
    typeof issuer !== 'string' ||
    !StrKey.isValidEd25519PublicKey(issuer) ||
    typeof code !== 'string' ||
    !/^[a-zA-Z0-9]{1,12}$/.test(code)
  )
    return;
  const derived = new Asset(code, issuer).contractId(passphrase);
  if (contractId !== undefined && contractId !== derived) return;
  return { code, issuer, contractId: derived, ...metadata };
}

/** One network per registry. A successful load replaces the current list. */
export class AssetRegistry {
  private readonly passphrase: string;
  private readonly cache = new Map<string, { expires: number; list: RegisteredAsset[] }>();
  private readonly index = new Map<string, RegisteredAsset>();
  private readonly contracts = new Map<string, RegisteredAsset>();

  constructor(
    network: CustomNetworkName = 'mainnet',
    private readonly ttlMs = 300_000,
    private readonly clock: { now: () => number } = { now: () => Date.now() },
  ) {
    this.passphrase = getNetwork(network).networkPassphrase;
    this.replace([]);
  }

  private replace(list: RegisteredAsset[]) {
    this.contracts.clear();
    this.index.clear();
    const native: RegisteredAsset = {
      code: 'XLM',
      name: 'Stellar Lumens',
      decimals: 7,
      contractId: Asset.native().contractId(this.passphrase),
    };
    for (const item of [native, ...list]) {
      if (this.contracts.has(item.contractId)) continue;
      this.contracts.set(item.contractId, Object.freeze(item));
      if (item.code) this.index.set(item.issuer ? item.code + ':' + item.issuer : item.code, item);
    }
  }

  async load(source: string | readonly unknown[] | { assets: readonly unknown[] }): Promise<void> {
    try {
      const url = typeof source === 'string' ? secureUrl(source) : undefined;
      let data: unknown = source;
      if (url) {
        const cached = this.cache.get(url);
        if (cached && cached.expires > this.clock.now()) return this.replace(cached.list);
        const response = await fetch(url, { redirect: 'error' });
        if (!response.ok) throw new Error('Asset list HTTP ' + response.status);
        if (typeof response.text === 'function') {
          const rawText = await response.text();
          guardJsonNestingDepth(rawText, DEFAULT_MAX_NESTING_DEPTH);
          data = stripUnsafeKeys(JSON.parse(rawText), { maxDepth: DEFAULT_MAX_NESTING_DEPTH });
        } else {
          data = stripUnsafeKeys(await response.json(), { maxDepth: DEFAULT_MAX_NESTING_DEPTH });
        }
      } else {
        data = stripUnsafeKeys(source, { maxDepth: DEFAULT_MAX_NESTING_DEPTH });
      }
      const entries = Array.isArray(data) ? data : (data as { assets?: unknown })?.assets;
      if (!Array.isArray(entries)) throw new Error('Missing assets array');
      const list: RegisteredAsset[] = [];
      for (const entry of entries) {
        try {
          const asset = parseAsset(entry, this.passphrase);
          if (asset) list.push(asset);
        } catch {
          // Discard a bad URL or SDK validation failure without losing valid siblings.
          continue;
        }
      }
      if (url) this.cache.set(url, { expires: this.clock.now() + this.ttlMs, list });
      this.replace(list);
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  get(key: string) {
    return this.index.get(key) ?? this.contracts.get(key);
  }
  search(query: string) {
    const term = query.trim().toLowerCase();
    return [...this.contracts.values()].filter((a) =>
      [a.code, a.name, a.domain].some((v) => v?.toLowerCase().includes(term)),
    );
  }
}
