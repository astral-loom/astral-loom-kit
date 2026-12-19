import { StellarErrorCode, StellarKitError } from '../errors';

export interface CancellationOptions {
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
}

export interface ManagedAbortContext {
  signal: AbortSignal;
  throwIfAborted: () => void;
  race: <T>(promise: Promise<T>) => Promise<T>;
  sleep: (ms: number) => Promise<void>;
  cleanup: () => void;
}

function toAbortError(reason: unknown, timedOut: boolean, timeoutMs?: number): StellarKitError {
  if (reason instanceof StellarKitError) {
    return reason;
  }
  if (timedOut) {
    return new StellarKitError(
      StellarErrorCode.NETWORK_TIMEOUT,
      `Operation timed out after ${timeoutMs}ms.`,
      reason,
    );
  }
  const message =
    reason instanceof Error && reason.message ? reason.message : 'The operation was aborted.';
  return new StellarKitError(StellarErrorCode.ABORTED, message, reason);
}

/**
 * Creates a combined AbortController context for an optional caller `AbortSignal`
 * and optional `timeoutMs`, ensuring all timers and listeners are cleaned up.
 */
export function createManagedAbortContext(options?: CancellationOptions): ManagedAbortContext {
  const timeoutMs = options?.timeoutMs;

  // Validate before registering any external listeners so invalid options cannot leak them.
  if (timeoutMs !== undefined && (!Number.isFinite(timeoutMs) || timeoutMs < 0)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `timeoutMs must be a non-negative finite number, received: ${String(timeoutMs)}`,
    );
  }

  const controller = new AbortController();
  const externalSignal = options?.signal;
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const onExternalAbort = (): void => {
    if (!controller.signal.aborted) {
      controller.abort(externalSignal?.reason);
    }
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  if (timeoutMs !== undefined && !controller.signal.aborted) {
    if (timeoutMs === 0) {
      timedOut = true;
      controller.abort(
        new StellarKitError(
          StellarErrorCode.NETWORK_TIMEOUT,
          `Operation timed out after ${timeoutMs}ms.`,
        ),
      );
    } else {
      timer = setTimeout(() => {
        timer = undefined;
        timedOut = true;
        if (!controller.signal.aborted) {
          controller.abort(
            new StellarKitError(
              StellarErrorCode.NETWORK_TIMEOUT,
              `Operation timed out after ${timeoutMs}ms.`,
            ),
          );
        }
      }, timeoutMs);
    }
  }

  const getAbortError = (): StellarKitError =>
    toAbortError(controller.signal.reason, timedOut, timeoutMs);

  const throwIfAborted = (): void => {
    if (controller.signal.aborted) {
      throw getAbortError();
    }
  };

  const race = <T>(promise: Promise<T>): Promise<T> => {
    if (controller.signal.aborted) {
      // Prevent unhandled rejection if caller's promise later rejects.
      promise.catch(() => {});
      return Promise.reject(getAbortError());
    }

    return new Promise<T>((resolve, reject) => {
      let settled = false;

      const removeAbortListener = (): void => {
        controller.signal.removeEventListener('abort', onAbort);
      };

      const onAbort = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        removeAbortListener();
        reject(getAbortError());
      };

      controller.signal.addEventListener('abort', onAbort, { once: true });

      promise.then(
        (value) => {
          if (settled) {
            return;
          }
          settled = true;
          removeAbortListener();
          resolve(value);
        },
        (error: unknown) => {
          if (settled) {
            return;
          }
          settled = true;
          removeAbortListener();
          reject(controller.signal.aborted ? getAbortError() : error);
        },
      );
    });
  };

  const sleep = (ms: number): Promise<void> => {
    if (controller.signal.aborted) {
      return Promise.reject(getAbortError());
    }
    if (ms <= 0) {
      return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
      const sleepTimer: ReturnType<typeof setTimeout> = setTimeout(() => {
        controller.signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);

      const onAbort = (): void => {
        clearTimeout(sleepTimer);
        controller.signal.removeEventListener('abort', onAbort);
        reject(getAbortError());
      };

      controller.signal.addEventListener('abort', onAbort, { once: true });
    });
  };

  const cleanup = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    externalSignal?.removeEventListener('abort', onExternalAbort);
  };

  return {
    signal: controller.signal,
    throwIfAborted,
    race,
    sleep,
    cleanup,
  };
}
