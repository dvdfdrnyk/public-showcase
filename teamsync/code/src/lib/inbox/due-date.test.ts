import { describe, it, expect } from 'vitest';
import {
  parseDueDate,
  isOverdue,
  formatDueDate,
  extractDueDate,
} from './due-date';

/**
 * Unit tests for the E-08 inbox due-date pure helpers.
 *
 * The overdue computation takes an injectable `now` so the "past/today/future"
 * boundary is deterministic (no dependency on the wall clock).
 */

describe('due-date/parseDueDate', () => {
  it('parses a valid YYYY-MM-DD into a local-midnight Date', () => {
    const d = parseDueDate('2026-07-06');
    expect(d).not.toBeNull();
    expect(d!.getFullYear()).toBe(2026);
    expect(d!.getMonth()).toBe(6); // July (0-indexed)
    expect(d!.getDate()).toBe(6);
    expect(d!.getHours()).toBe(0);
  });

  it('trims surrounding whitespace', () => {
    expect(parseDueDate('  2026-07-06  ')).not.toBeNull();
  });

  it('returns null for absent / empty / malformed input', () => {
    expect(parseDueDate(undefined)).toBeNull();
    expect(parseDueDate(null)).toBeNull();
    expect(parseDueDate('')).toBeNull();
    expect(parseDueDate('not-a-date')).toBeNull();
    expect(parseDueDate('2026/07/06')).toBeNull();
    expect(parseDueDate('07-06-2026')).toBeNull();
  });

  it('rejects calendar-invalid dates that JS would roll over', () => {
    expect(parseDueDate('2026-13-01')).toBeNull(); // month 13
    expect(parseDueDate('2026-02-30')).toBeNull(); // Feb 30
    expect(parseDueDate('2026-00-10')).toBeNull(); // month 0
  });
});

describe('due-date/isOverdue', () => {
  const now = new Date(2026, 6, 6, 15, 30); // Mon Jul 6 2026, 3:30pm local

  it('is true for a date strictly before today', () => {
    expect(isOverdue('2026-07-05', now)).toBe(true);
    expect(isOverdue('2020-01-01', now)).toBe(true);
  });

  it('is false for today (due today is not overdue)', () => {
    expect(isOverdue('2026-07-06', now)).toBe(false);
  });

  it('is false for a future date', () => {
    expect(isOverdue('2026-07-07', now)).toBe(false);
    expect(isOverdue('2030-12-31', now)).toBe(false);
  });

  it('is false for absent / invalid input (never flagged)', () => {
    expect(isOverdue(undefined, now)).toBe(false);
    expect(isOverdue(null, now)).toBe(false);
    expect(isOverdue('garbage', now)).toBe(false);
  });

  it('ignores the time-of-day component of "now"', () => {
    const earlyToday = new Date(2026, 6, 6, 0, 1);
    const lateToday = new Date(2026, 6, 6, 23, 59);
    expect(isOverdue('2026-07-05', earlyToday)).toBe(true);
    expect(isOverdue('2026-07-06', lateToday)).toBe(false);
  });
});

describe('due-date/formatDueDate', () => {
  it('formats a valid date human-readably', () => {
    expect(formatDueDate('2026-07-06')).toBe('Jul 6, 2026');
    expect(formatDueDate('2026-12-25')).toBe('Dec 25, 2026');
  });

  it('returns empty string for absent / invalid input', () => {
    expect(formatDueDate(undefined)).toBe('');
    expect(formatDueDate(null)).toBe('');
    expect(formatDueDate('')).toBe('');
    expect(formatDueDate('nope')).toBe('');
  });
});

describe('due-date/extractDueDate', () => {
  it('returns a valid due_date string from frontmatter', () => {
    expect(extractDueDate({ due_date: '2026-07-06' })).toBe('2026-07-06');
    expect(extractDueDate({ due_date: '  2026-07-06 ' })).toBe('2026-07-06');
  });

  it('returns undefined when absent, non-string, or malformed', () => {
    expect(extractDueDate({})).toBeUndefined();
    expect(extractDueDate(undefined)).toBeUndefined();
    expect(extractDueDate({ due_date: 42 as unknown as string })).toBeUndefined();
    expect(extractDueDate({ due_date: 'not-a-date' })).toBeUndefined();
    expect(extractDueDate({ due_date: '2026-13-40' })).toBeUndefined();
  });
});
