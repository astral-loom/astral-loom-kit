import type { CustomNetworkName } from '../network/config';
import type { StellarKitError } from '../errors/mapper';

export interface SimulationStartEvent {
  network: CustomNetworkName;
  contractId?: string | undefined;
  method?: string | undefined;
  timestamp: number;
}

export interface SimulationEndEvent {
  network: CustomNetworkName;
  status: 'success' | 'restore' | 'error';
  durationMs: number;
  minResourceFee?: string;
  contractId?: string | undefined;
  method?: string | undefined;
  error?: StellarKitError;
}

export interface TxSubmittedEvent {
  network: CustomNetworkName;
  hash: string;
  timestamp: number;
}

export interface TxConfirmedEvent {
  network: CustomNetworkName;
  hash: string;
  ledger?: number;
  durationMs: number;
  status: 'SUCCESS';
}

export interface ErrorHookEvent {
  network?: CustomNetworkName;
  operation: string;
  error: StellarKitError;
  durationMs?: number;
  hash?: string | undefined;
}

export interface StellarKitHooks {
  onSimulationStart?: (event: SimulationStartEvent) => void;
  onSimulationEnd?: (event: SimulationEndEvent) => void;
  onTxSubmitted?: (event: TxSubmittedEvent) => void;
  onTxConfirmed?: (event: TxConfirmedEvent) => void;
  onError?: (event: ErrorHookEvent) => void;
}

export interface HookRegistry extends StellarKitHooks {
  /** Registers a hook set and returns an unsubscribe function. */
  register: (hooks: StellarKitHooks) => () => void;
  /** Removes all registered hooks. */
  clear: () => void;
  /** Returns true when at least one hook set is registered. */
  hasHooks: () => boolean;
  /** Returns the number of registered hook sets. */
  size: () => number;
}

/**
 * Safely invokes a user-provided hook callback.
 * Synchronous exceptions and rejected promises are swallowed so faulty
 * observability hooks can never break core SDK workflows or mask Stellar errors.
 */
export function invokeHookSafely<T>(hook: ((event: T) => void) | undefined, event: T): void {
  if (!hook) {
    return;
  }
  try {
    const result: unknown = hook(event);
    if (
      result !== null &&
      typeof result === 'object' &&
      typeof (result as PromiseLike<unknown>).then === 'function'
    ) {
      Promise.resolve(result).catch(() => {
        // Intentionally swallow async hook errors
      });
    }
  } catch {
    // Intentionally swallow synchronous hook errors
  }
}

/**
 * Creates a composable hook registry that fans out lifecycle events to multiple
 * listeners (e.g. Sentry + Datadog + custom logger) while isolating failures.
 * The returned registry itself satisfies `StellarKitHooks` and can be passed
 * directly into any `hooks` option.
 */
export function createHookRegistry(initialHooks?: StellarKitHooks): HookRegistry {
  const listeners = new Set<StellarKitHooks>();
  if (initialHooks) {
    listeners.add(initialHooks);
  }

  return {
    register(hooks: StellarKitHooks): () => void {
      listeners.add(hooks);
      return () => {
        listeners.delete(hooks);
      };
    },

    clear(): void {
      listeners.clear();
    },

    hasHooks(): boolean {
      return listeners.size > 0;
    },

    size(): number {
      return listeners.size;
    },

    onSimulationStart(event: SimulationStartEvent): void {
      if (listeners.size === 0) return;
      for (const listener of listeners) {
        invokeHookSafely(listener.onSimulationStart, event);
      }
    },

    onSimulationEnd(event: SimulationEndEvent): void {
      if (listeners.size === 0) return;
      for (const listener of listeners) {
        invokeHookSafely(listener.onSimulationEnd, event);
      }
    },

    onTxSubmitted(event: TxSubmittedEvent): void {
      if (listeners.size === 0) return;
      for (const listener of listeners) {
        invokeHookSafely(listener.onTxSubmitted, event);
      }
    },

    onTxConfirmed(event: TxConfirmedEvent): void {
      if (listeners.size === 0) return;
      for (const listener of listeners) {
        invokeHookSafely(listener.onTxConfirmed, event);
      }
    },

    onError(event: ErrorHookEvent): void {
      if (listeners.size === 0) return;
      for (const listener of listeners) {
        invokeHookSafely(listener.onError, event);
      }
    },
  };
}
