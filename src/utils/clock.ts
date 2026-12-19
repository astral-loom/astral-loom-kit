/**
 * Minimal clock abstraction for deterministic time-dependent SDK behavior.
 */
export interface Clock {
  /** Returns the current time in milliseconds since the Unix epoch. */
  now(): number;
}

/** Default clock backed by the system wall clock. */
export const systemClock: Clock = {
  now: () => Date.now(),
};
