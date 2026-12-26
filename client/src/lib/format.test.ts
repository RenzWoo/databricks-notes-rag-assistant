import { describe, expect, it } from 'vitest';
import { formatDate, formatDuration } from './format';

describe('formatDuration', () => {
  it('formats seconds, minutes, and hours compactly', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(60)).toBe('1m');
    expect(formatDuration(95)).toBe('1m 35s');
    expect(formatDuration(3599)).toBe('59m 59s');
    expect(formatDuration(3600)).toBe('1h');
    expect(formatDuration(3660)).toBe('1h 1m');
    expect(formatDuration(90061)).toBe('25h 1m');
  });

  it('floors fractional values and clamps invalid input to zero', () => {
    expect(formatDuration(12.9)).toBe('12s');
    expect(formatDuration(-10)).toBe('0s');
    expect(formatDuration(Number.NaN)).toBe('0s');
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe('0s');
  });
});

describe('formatDate', () => {
  it('formats timestamps as a short English date', () => {
    const localNoon = new Date(2026, 2, 5, 12, 0, 0);
    expect(formatDate(localNoon.toISOString())).toBe('Mar 5, 2026');
  });

  it('returns the original value for empty or invalid input', () => {
    expect(formatDate('')).toBe('');
    expect(formatDate('   ')).toBe('   ');
    expect(formatDate('not-a-date')).toBe('not-a-date');
  });
});
