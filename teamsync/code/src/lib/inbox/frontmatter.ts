/**
 * Phase 17 (PC-03) frontmatter utility module.
 *
 * Provides the read AND write halves for YAML-frontmatter-on-Issue-body —
 * the schema carrier locked in 17-CONTEXT.md Area #9 (Path A: Issue body
 * frontmatter, NOT a separate Mongo collection).
 *
 * **Read side (`parseFrontmatter`):** re-exported from the Phase 16
 * `lib/github/profile-schemas.ts` implementation (lines 314-348). Single
 * source of truth — do NOT re-implement here. Keeping a single parser keeps
 * the BOM handling, the LF/CRLF detection, and the "list/scalar-at-root"
 * fallback semantics consistent across the codebase.
 *
 * **Write side (`serializeFrontmatter`, `updateFrontmatter`):** new to
 * Phase 17. `yaml` v2.x is the YAML library (already in `code/package.json`
 * `dependencies` line 56; LM4 forbids new dependencies). Phase 17 explicitly
 * avoided other markdown-frontmatter helper libraries (e.g. the popular
 * front-matter parser) per RESEARCH "Don't Hand-Roll" + Pattern 3 — one
 * YAML lib (`yaml` v2) for all parsing in this codebase.
 *
 * **Type contract (`InboxFrontmatter`):** mirrors 17-CONTEXT.md Area #4
 * (three-tier estimate schema) + Area #9 (`context_files` list). v2.1.1
 * actually populates `manual` only; `claude_assistant` / `claude_centric`
 * stay null until v2.2.X AI auto-estimation ships.
 *
 * LM5 mitigation: round-trip preservation tested in `frontmatter.test.ts`
 * Test 4. Byte-for-byte preservation is NOT contracted (yaml v2 stringify
 * is deterministic enough for our purposes); semantic round-trip IS.
 */

import YAML from 'yaml';
import { parseFrontmatter as parseFrontmatterImpl } from '../github/profile-schemas';

// Re-export — Phase 16 lib/github/profile-schemas.ts owns the implementation.
// Re-exporting the SAME binding (not a wrapper) so callers get identical
// function identity — pinned by Test 1 (`parseFrontmatter === parseFrontmatterImpl`).
export { parseFrontmatter } from '../github/profile-schemas';

/**
 * Phase 17 frontmatter shape — written into the top of an Issue body as a
 * YAML block. v2.1.1 surfaces only `context_files` + `estimated_time.manual`
 * + `actual_time`; `rollup` lands with sub-issue rollup (Plan 17-05).
 *
 * Units constraint (17-CONTEXT Area #4): hours | days | weeks | months only
 * — explicitly excludes minutes (too granular) and years (out-of-scope).
 */
export interface InboxFrontmatter {
  /** Repo-relative paths to markdown context files attached to this Issue. */
  context_files?: string[];

  /**
   * E-08 — OPTIONAL due date as an ISO calendar date (`YYYY-MM-DD`). Stored as
   * a plain string; the `yaml` v2 core schema round-trips it without Date
   * coercion. Absent on items with no due date (backward-compatible). Pure
   * helpers (overdue / format / parse) live in ./due-date.
   */
  due_date?: string;

  estimated_time?: {
    /**
     * User-entered estimate. Either point (`{ value, unit }`) or range
     * (`{ low, high, unit }`) — same UX surface, different shape.
     */
    manual?:
      | { value: number; unit: 'hours' | 'days' | 'weeks' | 'months' }
      | { low: number; high: number; unit: 'hours' | 'days' | 'weeks' | 'months' };
    /** Populated v2.2.1 (AI auto-estimation) — null until then. */
    claude_assistant?: null;
    /** Populated v2.2.1 (AI auto-estimation) — null until then. */
    claude_centric?: null;
  };

  /**
   * Captured on Issue close (17-CONTEXT Area #6). Soft default pre-fills
   * `time_since_creation`; user may accept, adjust, or skip (null allowed).
   */
  actual_time?: { value: number; unit: 'hours' | 'days' | 'weeks' | 'months' } | null;

  /**
   * Sub-issue rollup state (17-CONTEXT Area #5).
   * 'auto' = parent estimate computed as sum-of-children (range arithmetic).
   * 'manual' = user pinned the parent to override the sum.
   */
  rollup?: 'auto' | 'manual';
}

// ─────────────────────────────────────────────────────────────────────────────
// Human-readable estimate rendering (v2.0.6)
// ─────────────────────────────────────────────────────────────────────────────
//
// v2.0.6 makes the estimate legible in the generated Issue body TWO ways:
//   1. The `estimated_time.manual` values are written to the YAML as
//      unit-suffixed strings (`low: 2 hours` instead of a bare `low: 2` with a
//      separate `unit: hours` line), so the raw frontmatter reads naturally.
//   2. A `**Estimated effort:** …` line is inserted at the top of the body prose
//      (visible on github.com, where the frontmatter comment block is hidden).
//
// CRITICAL INVARIANT: the *in-memory* estimate stays numeric everywhere in code
// (`EstimateValue` = `{ value|low|high: number, unit }`). The string form exists
// ONLY in the on-disk YAML. All conversion happens at exactly two boundaries:
//   - WRITE: `serializeFrontmatter` suffixes `estimated_time.manual` on the way
//     out (idempotent — safe on already-suffixed data).
//   - READ:  `parseInboxBody` normalizes it back to numbers on the way in.
// So the timeline/rollup/validation code (which reads numeric estimates) never
// sees a string, and existing Issues written in the legacy numeric+`unit` form
// keep parsing unchanged (backward-compatible).

type EstimateUnitLocal = 'hours' | 'days' | 'weeks' | 'months';
const CANON_UNITS: readonly EstimateUnitLocal[] = ['hours', 'days', 'weeks', 'months'];
const SINGULAR_UNIT: Record<EstimateUnitLocal, string> = {
  hours: 'hour',
  days: 'day',
  weeks: 'week',
  months: 'month',
};

type NumericEstimate =
  | { value: number; unit: EstimateUnitLocal }
  | { low: number; high: number; unit: EstimateUnitLocal };

/** `"2 hours"` / `"1 hour"` / `"1.5 days"` → `{ n, unit }`, else null. */
function parseSuffixed(s: string): { n: number; unit: EstimateUnitLocal } | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s+([a-zA-Z]+)\s*$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  let word = m[2].toLowerCase();
  if (word.endsWith('s')) word = word.slice(0, -1); // strip plural
  const map: Record<string, EstimateUnitLocal> = {
    hour: 'hours',
    day: 'days',
    week: 'weeks',
    month: 'months',
  };
  const unit = map[word];
  return unit ? { n, unit } : null;
}

/**
 * Normalize a `manual` estimate — accepting EITHER the canonical numeric+`unit`
 * form (`{ low: 2, high: 3, unit: 'hours' }`) OR the v2.0.6 unit-suffixed-string
 * form (`{ low: '2 hours', high: '3 hours' }`) — to the canonical numeric shape.
 * Returns null when the value is absent/malformed (caller leaves it untouched).
 */
export function normalizeEstimate(manual: unknown): NumericEstimate | null {
  if (!manual || typeof manual !== 'object') return null;
  const m = manual as Record<string, unknown>;
  const rawUnit = typeof m.unit === 'string' ? m.unit.toLowerCase() : null;
  const unitKey =
    rawUnit && (CANON_UNITS as readonly string[]).includes(rawUnit)
      ? (rawUnit as EstimateUnitLocal)
      : null;

  const coerce = (v: unknown): { n: number; unit: EstimateUnitLocal } | null => {
    if (typeof v === 'number' && Number.isFinite(v)) {
      return unitKey ? { n: v, unit: unitKey } : null;
    }
    if (typeof v === 'string') return parseSuffixed(v);
    return null;
  };

  if ('value' in m) {
    const c = coerce(m.value);
    return c ? { value: c.n, unit: c.unit } : null;
  }
  if ('low' in m && 'high' in m) {
    const lo = coerce(m.low);
    const hi = coerce(m.high);
    if (!lo || !hi) return null;
    return { low: lo.n, high: hi.n, unit: lo.unit };
  }
  return null;
}

/** `2, 'hours'` → `"2 hours"`; `1, 'hours'` → `"1 hour"`. */
function suffix(n: number, unit: EstimateUnitLocal): string {
  return `${n} ${n === 1 ? SINGULAR_UNIT[unit] : unit}`;
}

/**
 * Convert a `manual` estimate (any accepted form) to the unit-suffixed-string
 * object written into the YAML, or null when unparseable (leave as-is).
 * Idempotent: suffixing already-suffixed data yields the same result.
 */
export function estimateToSuffixed(manual: unknown): Record<string, string> | null {
  const e = normalizeEstimate(manual);
  if (!e) return null;
  if ('value' in e) return { value: suffix(e.value, e.unit) };
  return { low: suffix(e.low, e.unit), high: suffix(e.high, e.unit) };
}

/** Human-readable estimate for the body line: `"2 hours"` / `"2–3 hours"`. */
export function readableEstimate(manual: unknown): string | null {
  const e = normalizeEstimate(manual);
  if (!e) return null;
  if ('value' in e) return suffix(e.value, e.unit);
  const unit = e.high === 1 ? SINGULAR_UNIT[e.unit] : e.unit;
  return `${e.low}–${e.high} ${unit}`;
}

/**
 * Insert / refresh / remove the managed `**Estimated effort:** …` line at the
 * top of a body's PROSE (frontmatter already stripped). Strips any existing
 * leading estimate line first, so it is idempotent and safe to call on every
 * estimate change. Passing an absent/cleared estimate just removes the line.
 */
export function upsertEstimateLine(body: string, manual: unknown): string {
  const stripped = body.replace(/^\*\*Estimated effort:\*\*[^\n]*\n*/, '');
  const readable = readableEstimate(manual);
  if (!readable) return stripped;
  const line = `**Estimated effort:** ${readable}`;
  return stripped.length > 0 ? `${line}\n\n${stripped}` : line;
}

/** Shallow-clone `frontmatter` with `estimated_time.manual` suffixed for YAML. */
function withSuffixedEstimate(
  frontmatter: Record<string, unknown>,
): Record<string, unknown> {
  const et = frontmatter.estimated_time as Record<string, unknown> | undefined;
  if (!et || et.manual == null) return frontmatter;
  const suffixed = estimateToSuffixed(et.manual);
  if (!suffixed) return frontmatter;
  return { ...frontmatter, estimated_time: { ...et, manual: suffixed } };
}

/** Shallow-clone `frontmatter` with `estimated_time.manual` normalized to numbers. */
function withNumericEstimate(
  frontmatter: Record<string, unknown>,
): Record<string, unknown> {
  const et = frontmatter.estimated_time as Record<string, unknown> | undefined;
  if (!et || et.manual == null) return frontmatter;
  const numeric = normalizeEstimate(et.manual);
  if (!numeric) return frontmatter;
  return { ...frontmatter, estimated_time: { ...et, manual: numeric } };
}

/**
 * Parse an Issue body, normalizing `estimated_time.manual` back to the canonical
 * numeric form regardless of whether it was stored suffixed (v2.0.6) or as the
 * legacy numeric+`unit` shape. Use this — not the raw `parseFrontmatter` — on
 * every inbox READ path so downstream code always sees numeric estimates.
 */
export function parseInboxBody(content: string): {
  frontmatter: Record<string, unknown>;
  body: string;
} {
  const { frontmatter, body } = parseFrontmatterImpl(content);
  return { frontmatter: withNumericEstimate(frontmatter), body };
}

/**
 * Serialize a frontmatter object + body string into the on-disk Issue body
 * representation.
 *
 * Contract:
 *   - Empty frontmatter (zero keys) → body returned unchanged (no `---`
 *     block prepended). This keeps Issues without metadata clean on
 *     github.com.
 *   - Non-empty frontmatter → `---\n{yaml}\n---\n\n{body}`.
 *   - `estimated_time.manual` is written unit-suffixed (`low: 2 hours`) via
 *     `withSuffixedEstimate` so the raw YAML reads naturally (v2.0.6). This is
 *     idempotent, so it round-trips through `updateFrontmatter` without drift.
 *   - `lineWidth: 0` disables YAML line-wrapping so the output is
 *     deterministic regardless of input string lengths.
 */
export function serializeFrontmatter(
  frontmatter: Record<string, unknown>,
  body: string,
): string {
  if (Object.keys(frontmatter).length === 0) {
    return body;
  }
  const yamlBlock = YAML.stringify(withSuffixedEstimate(frontmatter), {
    lineWidth: 0,
  }).trimEnd();
  return `---\n${yamlBlock}\n---\n\n${body}`;
}

/**
 * Parse → mutate → serialize a content string.
 *
 * Convenience for the common downstream-plan pattern: "fetch Issue body,
 * modify one frontmatter field (e.g., add a context_file), write back to
 * GitHub." Single round-trip; downstream callers don't need to import
 * `parseFrontmatter` + `serializeFrontmatter` separately.
 *
 * The mutator receives a plain JS object (the YAML-parsed frontmatter,
 * empty object `{}` if absent) and returns the next frontmatter object.
 * Returning `{}` results in a body with no leading `---` block (matches
 * `serializeFrontmatter` empty-object contract).
 */
export function updateFrontmatter(
  content: string,
  mutator: (current: Record<string, unknown>) => Record<string, unknown>,
): string {
  const { frontmatter, body } = parseFrontmatterImpl(content);
  const next = mutator(frontmatter);
  return serializeFrontmatter(next, body);
}
