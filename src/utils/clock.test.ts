import { describe, expect, it, vi } from 'vitest';
import { systemClock } from './clock';

describe('systemClock', () => {
  it('returns the current system time in milliseconds', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T00:00:00.000Z'));

    try {
      expect(systemClock.now()).toBe(Date.parse('2026-12-19T00:00:00.000Z'));
    } finally {
      vi.useRealTimers();
    }
  });
});
