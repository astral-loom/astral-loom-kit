/**
 * Removes every trailing `/` from `value` in linear time.
 *
 * Replaces `value.replace(/\/+$/, '')`: on untrusted input such as a long run
 * of slashes followed by another character, that regex backtracks from every
 * starting position and runs in quadratic time (CodeQL js/polynomial-redos).
 *
 * Internal helper; not re-exported from `src/sep/index.ts`.
 */
export function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 0x2f /* '/' */) {
    end -= 1;
  }
  return end === value.length ? value : value.slice(0, end);
}
