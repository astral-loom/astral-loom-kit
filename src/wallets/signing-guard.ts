import { StellarErrorCode, StellarKitError } from '../errors';

/** Default maximum time (in milliseconds) to wait for a wallet signing prompt. */
export const DEFAULT_SIGNING_TIMEOUT_MS = 60_000;

export interface WalletAdapterOptions {
  /** Maximum time in milliseconds to wait for a signing request. Defaults to 60s. */
  signingTimeoutMs?: number;
}

/**
 * Serializes wallet signing requests and enforces a timeout so a hung wallet
 * prompt cannot block the app forever or overlap with another signing request.
 */
export class SigningGuard {
  private readonly timeoutMs: number;
  private inFlight = false;

  constructor(options: WalletAdapterOptions = {}) {
    const timeoutMs = options.signingTimeoutMs ?? DEFAULT_SIGNING_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new Error('signingTimeoutMs must be a positive number of milliseconds.');
    }
    this.timeoutMs = timeoutMs;
  }

  get isSigning(): boolean {
    return this.inFlight;
  }

  async run<T>(operation: () => Promise<T>): Promise<T> {
    if (this.inFlight) {
      throw new StellarKitError(
        StellarErrorCode.SIGNING_IN_PROGRESS,
        'A wallet signing request is already in progress. Wait for it to finish before signing again.',
      );
    }

    this.inFlight = true;
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

    try {
      return await new Promise<T>((resolve, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(
            new StellarKitError(
              StellarErrorCode.SIGNING_TIMEOUT,
              `Wallet signing request timed out after ${this.timeoutMs}ms.`,
            ),
          );
        }, this.timeoutMs);

        operation().then(resolve, reject);
      });
    } finally {
      if (timeoutHandle !== undefined) {
        clearTimeout(timeoutHandle);
      }
      this.inFlight = false;
    }
  }
}
