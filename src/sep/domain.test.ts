import { describe, expect, it } from 'vitest';

import { stripTrailingSlashes } from './domain';

describe('stripTrailingSlashes', () => {
  it('removes only the trailing run of slashes', () => {
    const cases: Array<[string, string]> = [
      ['example.com', 'example.com'],
      ['example.com/', 'example.com'],
      ['example.com///', 'example.com'],
      ['/', ''],
      ['///', ''],
      ['', ''],
      ['a/b/', 'a/b'],
      ['a/b', 'a/b'],
    ];
    for (const [input, expected] of cases) {
      expect(stripTrailingSlashes(input)).toBe(expected);
    }
  });

  it('keeps interior and leading slashes', () => {
    expect(stripTrailingSlashes('//example.com/path//')).toBe('//example.com/path');
  });

  it('handles a long run of slashes that is not at the end in linear time', () => {
    // The input shape CodeQL flagged: many '/' followed by another character.
    const hostile = '/'.repeat(200_000) + 'x';

    const started = performance.now();
    expect(stripTrailingSlashes(hostile)).toBe(hostile);
    expect(stripTrailingSlashes(hostile + '/'.repeat(200_000))).toBe(hostile);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
