import { StrKey } from '@stellar/stellar-sdk';
import { CustomNetworkName } from '../network';
import { StellarErrorCode, StellarKitError } from '../errors';

/** Minimal synchronous storage, satisfied by `localStorage` and `sessionStorage`. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Persisted wallet session. It only ever holds public data. */
export interface WalletSession {
  walletId: string;
  publicKey: string;
  network: CustomNetworkName;
  /** Unix time in milliseconds. */
  connectedAt: number;
  /** Unix time in milliseconds. */
  expiresAt: number;
}

/** Options for {@link WalletSessionStore}. */
export interface WalletSessionStoreOptions {
  /** Defaults to `localStorage` in browsers and to nothing elsewhere. */
  storage?: StorageLike;
  /** Storage key. Defaults to `astral-loom:wallet-session`. */
  key?: string;
  /** Session lifetime in milliseconds. Defaults to 24 hours. */
  ttlMs?: number;
}

const DEFAULT_KEY = 'astral-loom:wallet-session';
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

function browserStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined') return null;
    return (globalThis as { localStorage?: StorageLike }).localStorage ?? null;
  } catch {
    // Reading the property itself throws SecurityError when storage is blocked.
    return null;
  }
}

function isSession(value: unknown): value is WalletSession {
  if (typeof value !== 'object' || value === null) return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.walletId === 'string' &&
    s.walletId !== '' &&
    typeof s.publicKey === 'string' &&
    StrKey.isValidEd25519PublicKey(s.publicKey) &&
    typeof s.network === 'string' &&
    s.network !== '' &&
    Number.isFinite(s.connectedAt) &&
    Number.isFinite(s.expiresAt)
  );
}

/**
 * Stores which wallet was connected, with a TTL. Storage failures (server-side
 * rendering, private browsing, quota) are ignored rather than thrown.
 *
 * @example
 * ```ts
 * const sessionStore = new WalletSessionStore({ ttlMs: 60 * 60 * 1000 });
 * const manager = new WalletManager(wallets, { sessionStore, network: 'testnet' });
 * await manager.autoReconnect();
 * ```
 */
export class WalletSessionStore {
  private readonly storage: StorageLike | null;
  private readonly key: string;
  private readonly ttlMs: number;

  /**
   * @param options - Storage, key and lifetime overrides.
   * @throws StellarKitError with `INVALID_INPUT` if `ttlMs` is not positive.
   */
  constructor(options: WalletSessionStoreOptions = {}) {
    const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'ttlMs must be a positive number of milliseconds.',
      );
    }
    this.ttlMs = ttlMs;
    this.key = options.key ?? DEFAULT_KEY;
    this.storage = options.storage ?? browserStorage();
  }

  /**
   * Persists a session, stamping `connectedAt` and `expiresAt`.
   *
   * @returns `false` when nothing could be written.
   * @throws StellarKitError with `INVALID_INPUT` if a field is invalid, so that
   * nothing but a public key can be stored as `publicKey`.
   */
  save(session: Pick<WalletSession, 'walletId' | 'publicKey' | 'network'>): boolean {
    const now = Date.now();
    // Copy field by field so that extra properties on the argument are not persisted.
    const record: WalletSession = {
      walletId: session.walletId,
      publicKey: session.publicKey,
      network: session.network,
      connectedAt: now,
      expiresAt: now + this.ttlMs,
    };
    if (!isSession(record)) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'A wallet session needs a wallet id, a network and a G... public key.',
      );
    }
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.key, JSON.stringify(record));
      return true;
    } catch {
      return false;
    }
  }

  /** Returns the stored session, clearing it if it is expired or corrupted. */
  load(): WalletSession | null {
    let raw: string | null;
    try {
      raw = this.storage?.getItem(this.key) ?? null;
    } catch {
      return null;
    }
    if (raw === null) return null;
    try {
      const value: unknown = JSON.parse(raw);
      if (isSession(value) && value.expiresAt > Date.now()) return value;
    } catch {
      // Corrupted JSON is cleared below.
    }
    this.clear();
    return null;
  }

  /** Removes the stored session. */
  clear(): void {
    try {
      this.storage?.removeItem(this.key);
    } catch {
      // Blocked storage has nothing to remove.
    }
  }
}
