/**
 * E-08 (inbox due dates) — pure date helpers.
 *
 * `due_date` is an OPTIONAL ISO calendar date (`YYYY-MM-DD`) stored in an inbox
 * item's body-frontmatter — the same carrier as `context_files` /
 * `estimated_time` (see `InboxFrontmatter` in ./frontmatter). GitHub Issues have
 * no native due date, so the value lives in the YAML frontmatter block. The
 * `yaml` v2 core schema round-trips a bare `YYYY-MM-DD` as a plain string (it
 * does NOT coerce to a Date), so no quoting/parsing gymnastics are required.
 *
 * These are PURE functions (no I/O). "Today" is injected as a parameter so the
 * overdue computation is deterministically testable; callers pass a fresh
 * `new Date()` at render time (the feature computes "today" at render).
 *
 * Date-only values are parsed to LOCAL midnight — NOT via `new Date('YYYY-MM-DD')`,
 * which parses as UTC midnight and can render a day early/late in a non-UTC zone.
 */

/** Structural marker for any list/summary object that may carry a due date. */
export interface HasDueDate {
  due_date?: string;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parse a `YYYY-MM-DD` string into a local-midnight Date. Returns null for
 * absent, malformed, or calendar-invalid input (e.g. `2026-13-40`, which JS
 * would otherwise silently roll over into a later month).
 */
export function parseDueDate(due_date: string | null | undefined): Date | null {
  if (typeof due_date !== 'string') return null;
  const m = ISO_DATE.exec(due_date.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(year, month - 1, day);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return null;
  }
  return dt;
}

/**
 * True when `due_date` is a valid date strictly BEFORE `now`'s calendar day.
 * Same-day is NOT overdue (it is due today). Absent/invalid input → false
 * (never flagged). `now` defaults to the current time but is injectable so the
 * comparison is deterministic in tests.
 */
export function isOverdue(
  due_date: string | null | undefined,
  now: Date = new Date(),
): boolean {
  const due = parseDueDate(due_date);
  if (!due) return false;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return due.getTime() < today.getTime();
}

/**
 * Human-readable due date, e.g. `Jul 6, 2026`. Returns '' for absent/invalid
 * input so callers can render nothing — backward-compat: an item without a
 * due date shows no empty badge.
 */
export function formatDueDate(due_date: string | null | undefined): string {
  const due = parseDueDate(due_date);
  if (!due) return '';
  return due.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Extract a valid `due_date` scalar from a parsed frontmatter object. Returns
 * the trimmed `YYYY-MM-DD` string, or undefined when the key is absent or not a
 * well-formed date. Keeps malformed values out of the surfaced data.
 */
export function extractDueDate(
  frontmatter: Record<string, unknown> | null | undefined,
): string | undefined {
  const raw = frontmatter?.due_date;
  if (typeof raw !== 'string') return undefined;
  return parseDueDate(raw) ? raw.trim() : undefined;
}
