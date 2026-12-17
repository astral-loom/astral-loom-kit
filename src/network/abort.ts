import { StellarErrorCode, StellarKitError } from '../errors';

export interface CancellationOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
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
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const externalSignal = options?.signal;
  const timeoutMs = options?.timeoutMs;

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
    if (!Number.isFinite(timeoutMs) || timeoutMs < 0) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        `timeoutMs must be a non-negative finite number, received: ${String(timeoutMs)}`,
      );
    }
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
      // Prevent unhandled rejection if caller's promise later rejects
      promise.catch(() => {});
      return Promise.reject(getAbortError());
    }

    return new Promise<T>((resolve, reject) => {
      const onAbort = (): void => {
        reject(getAbortError());
      };

      controller.signal.addEventListener('abort', onAbort, { once: true });

      promise.then(
        (value) => {
          controller.signal.removeEventListener('abort', onAbort);
          resolve(value);
        },
        (err) => {
          controller.signal.removeEventListener('abort', onAbort);
          if (controller.signal.aborted) {
            reject(getAbortError());
          } else {
            reject(err);
          }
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
      const onAbort = (): void => {
        clearTimeout(sleepTimer);
        reject(getAbortError());
      };

      const sleepTimer = setTimeout(() => {
        controller.signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);

      controller.signal.addEventListener('abort', onAbort, { once: true });
    });
  };

  const cleanup = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  };

  return {
    signal: controller.signal,
    throwIfAborted,
    race,
    sleep,
    cleanup,
  };
}
