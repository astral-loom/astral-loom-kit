import { Horizon, rpc } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors/mapper';
import { systemClock, type Clock } from '../utils/clock';

export interface EndpointHealth {
  url: string;
  healthy: boolean;
  consecutiveFailures: number;
  totalRequests: number;
  totalFailures: number;
  cooldownUntil: number | null;
  lastError?: string | undefined;
  lastSuccessAt?: number | undefined;
  lastFailureAt?: number | undefined;
}

export interface FailoverClientOptions<TClient> {
  /** Ordered list of endpoint URLs (primary first, then backups). */
  endpoints: string[];
  /** Consecutive retryable failures before tripping cooldown. Defaults to 3. */
  failureThreshold?: number;
  /** Cooldown duration in milliseconds before re-enabling a tripped endpoint. Defaults to 30000ms. */
  cooldownMs?: number;
  /** Per-request timeout in milliseconds. Defaults to 15000ms. Pass 0 to disable. */
  timeoutMs?: number;
  /** Explicitly allow plain HTTP endpoints (e.g. local dev). Defaults to false (HTTPS only). */
  allowHttp?: boolean;
  /** Optional clock for deterministic testing. Defaults to the system clock. */
  clock?: Clock;
  /** Legacy clock function for deterministic testing. Takes precedence over `clock`. */
  now?: () => number;
  /** Optional factory to instantiate or mock the underlying client per endpoint URL. */
  clientFactory?: (url: string, allowHttp: boolean) => TClient;
}

interface EndpointState<TClient> {
  url: string;
  client: TClient;
  consecutiveFailures: number;
  totalRequests: number;
  totalFailures: number;
  cooldownUntil: number | null;
  lastError?: string | undefined;
  lastSuccessAt?: number | undefined;
  lastFailureAt?: number | undefined;
}

function validateEndpointUrl(endpoint: string, allowHttp: boolean): void {
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid endpoint URL: ${endpoint}`,
    );
  }
  if (parsed.protocol === 'https:') {
    return;
  }
  if (parsed.protocol === 'http:' && allowHttp) {
    return;
  }
  throw new StellarKitError(
    StellarErrorCode.TRANSACTION_MALFORMED,
    `Insecure or unsupported endpoint protocol "${parsed.protocol}" for "${endpoint}". Use HTTPS or set allowHttp: true.`,
  );
}

function isFailoverEligible(mapped: StellarKitError): boolean {
  if (mapped.isRetryable) {
    return true;
  }
  // Also fail over on any 5xx HTTP status not already marked retryable
  const orig = mapped.originalError;
  if (typeof orig === 'object' && orig !== null) {
    const rec = orig as {
      status?: unknown;
      statusCode?: unknown;
      response?: { status?: unknown; data?: { status?: unknown } };
    };
    const status =
      rec.response?.status ?? rec.response?.data?.status ?? rec.status ?? rec.statusCode;
    if (typeof status === 'number' && status >= 500 && status <= 599) {
      return true;
    }
  }
  return false;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, url: string): Promise<T> {
  if (timeoutMs <= 0) {
    return promise;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(
        new StellarKitError(
          StellarErrorCode.NETWORK_TIMEOUT,
          `Request to ${url} timed out after ${timeoutMs}ms.`,
          undefined,
          { isRetryable: true },
        ),
      );
    }, timeoutMs);
  });

  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  });
}

/**
 * Generic multi-endpoint failover client with circuit-breaker cooldowns,
 * health diagnostics, and automatic fallback on transient transport errors.
 */
export class FailoverNetworkClient<TClient> {
  private readonly states: EndpointState<TClient>[];
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly timeoutMs: number;
  private readonly clock: Clock;

  constructor(
    options: FailoverClientOptions<TClient>,
    defaultFactory: (url: string, allowHttp: boolean) => TClient,
  ) {
    if (!Array.isArray(options.endpoints) || options.endpoints.length === 0) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'FailoverNetworkClient requires at least one endpoint URL.',
      );
    }

    const allowHttp = options.allowHttp === true;
    const factory = options.clientFactory ?? defaultFactory;

    this.failureThreshold = Math.max(1, options.failureThreshold ?? 3);
    this.cooldownMs = Math.max(0, options.cooldownMs ?? 30_000);
    this.timeoutMs = Math.max(0, options.timeoutMs ?? 15_000);
    this.clock = options.now ? { now: options.now } : (options.clock ?? systemClock);

    this.states = options.endpoints.map((url) => {
      validateEndpointUrl(url, allowHttp);
      return {
        url,
        client: factory(url, allowHttp),
        consecutiveFailures: 0,
        totalRequests: 0,
        totalFailures: 0,
        cooldownUntil: null,
      };
    });
  }

  /**
   * Executes an async operation against the healthiest available endpoint,
   * automatically failing over to backup endpoints on transient `429`/`5xx`/timeout
   * errors while immediately surfacing deterministic client/simulation errors.
   */
  public async execute<TResult>(
    operation: (client: TClient, endpointUrl: string) => Promise<TResult>,
  ): Promise<TResult> {
    const candidates = this.getOrderedCandidates();
    let lastError: StellarKitError | undefined;

    for (const state of candidates) {
      state.totalRequests += 1;
      try {
        const result = await withTimeout(
          operation(state.client, state.url),
          this.timeoutMs,
          state.url,
        );
        state.consecutiveFailures = 0;
        state.cooldownUntil = null;
        state.lastSuccessAt = this.clock.now();
        return result;
      } catch (error) {
        const mapped = mapStellarError(error);

        // Deterministic client/simulation errors (e.g. HTTP 400) must NOT fail over
        if (!isFailoverEligible(mapped)) {
          throw mapped;
        }

        const currentTime = this.clock.now();
        state.consecutiveFailures += 1;
        state.totalFailures += 1;
        state.lastFailureAt = currentTime;
        state.lastError = mapped.message;

        if (state.consecutiveFailures >= this.failureThreshold) {
          const effectiveCooldown =
            mapped.retryAfterMs !== undefined
              ? Math.max(this.cooldownMs, mapped.retryAfterMs)
              : this.cooldownMs;
          state.cooldownUntil = currentTime + effectiveCooldown;
        }

        lastError = mapped;
      }
    }

    throw (
      lastError ??
      new StellarKitError(
        StellarErrorCode.NETWORK_UNAVAILABLE,
        'All configured Stellar endpoints failed.',
        undefined,
        { isRetryable: true },
      )
    );
  }

  /**
   * Returns a point-in-time health snapshot for every configured endpoint.
   */
  public getEndpointHealth(): EndpointHealth[] {
    const currentTime = this.clock.now();
    return this.states.map((state) => {
      const inCooldown = state.cooldownUntil !== null && currentTime < state.cooldownUntil;
      return {
        url: state.url,
        healthy: !inCooldown,
        consecutiveFailures: inCooldown ? state.consecutiveFailures : 0,
        totalRequests: state.totalRequests,
        totalFailures: state.totalFailures,
        cooldownUntil: inCooldown ? state.cooldownUntil : null,
        lastError: state.lastError,
        lastSuccessAt: state.lastSuccessAt,
        lastFailureAt: state.lastFailureAt,
      };
    });
  }

  /**
   * Resets all endpoint health counters and clears active cooldowns.
   */
  public resetHealth(): void {
    for (const state of this.states) {
      state.consecutiveFailures = 0;
      state.totalRequests = 0;
      state.totalFailures = 0;
      state.cooldownUntil = null;
      state.lastError = undefined;
      state.lastSuccessAt = undefined;
      state.lastFailureAt = undefined;
    }
  }

  private getOrderedCandidates(): EndpointState<TClient>[] {
    const currentTime = this.clock.now();
    const available: EndpointState<TClient>[] = [];
    const coolingDown: EndpointState<TClient>[] = [];

    for (const state of this.states) {
      if (state.cooldownUntil !== null && currentTime >= state.cooldownUntil) {
        // Cooldown expired — re-enable endpoint
        state.cooldownUntil = null;
        state.consecutiveFailures = 0;
      }

      if (state.cooldownUntil === null) {
        available.push(state);
      } else {
        coolingDown.push(state);
      }
    }

    if (available.length > 0) {
      return available;
    }

    // All endpoints are in cooldown — try the one closest to recovery as a last resort
    return [...coolingDown].sort((a, b) => (a.cooldownUntil ?? 0) - (b.cooldownUntil ?? 0));
  }
}

/**
 * Multi-endpoint Soroban RPC client with automatic failover and circuit-breaker health tracking.
 */
export class FailoverSorobanClient extends FailoverNetworkClient<rpc.Server> {
  constructor(options: FailoverClientOptions<rpc.Server>) {
    super(
      options,
      (url, allowHttp) => new rpc.Server(url, allowHttp ? { allowHttp: true } : undefined),
    );
  }
}

/**
 * Multi-endpoint Horizon client with automatic failover and circuit-breaker health tracking.
 */
export class FailoverHorizonClient extends FailoverNetworkClient<Horizon.Server> {
  constructor(options: FailoverClientOptions<Horizon.Server>) {
    super(
      options,
      (url, allowHttp) => new Horizon.Server(url, allowHttp ? { allowHttp: true } : undefined),
    );
  }
}
