import { describe, it, expect } from 'vitest';
import {
  parseFrontmatter,
  parseInboxBody,
  serializeFrontmatter,
  updateFrontmatter,
  normalizeEstimate,
  estimateToSuffixed,
  readableEstimate,
  upsertEstimateLine,
  type InboxFrontmatter,
} from './frontmatter';
import { parseFrontmatter as parseFrontmatterFromProfileSchemas } from '../github/profile-schemas';

/**
 * Unit tests for the Phase 17 PC-03 frontmatter utility module.
 *
 * Plan 17-01 (Wave 1 schema-layer plan) lands these tests + the module
 * together; downstream plans 17-02 (lib-gate) and 17-03 (API routes)
 * import `serializeFrontmatter` + `updateFrontmatter` to write Issue body
 * frontmatter back to GitHub.
 *
 * `parseFrontmatter` itself is a re-export of the Phase 16 implementation
 * in `lib/github/profile-schemas.ts` — Test 1 below pins the re-export.
 *
 * LM5 mitigation: tests cover the round-trip preservation contract noted in
 * 17-RESEARCH.md "Pitfall 5: Frontmatter round-trip drift" (semantic
 * preservation; byte-for-byte preservation is not contracted).
 */

describe('frontmatter', () => {
  it('Test 1: re-exports parseFrontmatter from profile-schemas with identical behavior', () => {
    const input = '---\ncontext_files:\n  - docs/a.md\n---\n\nHello';
    const localResult = parseFrontmatter(input);
    const upstreamResult = parseFrontmatterFromProfileSchemas(input);

    expect(localResult).toEqual(upstreamResult);
    expect(localResult.frontmatter).toEqual({ context_files: ['docs/a.md'] });
    expect(localResult.body).toBe('Hello');
    // Also pin reference equality: the re-export should be the same function
    // identity (not a wrapper) so the parser stays a single source of truth.
    expect(parseFrontmatter).toBe(parseFrontmatterFromProfileSchemas);
  });

  it('Test 2: serializeFrontmatter with empty object returns body unchanged', () => {
    expect(serializeFrontmatter({}, 'Hello body')).toBe('Hello body');
  });

  it('Test 3: serializeFrontmatter with non-empty object emits leading --- block', () => {
    const result = serializeFrontmatter({ context_files: ['docs/a.md'] }, 'Hello body');
    expect(result.startsWith('---\n')).toBe(true);
    expect(result.includes('context_files:')).toBe(true);
    expect(result.endsWith('\n---\n\nHello body')).toBe(true);
  });

  it('Test 4: updateFrontmatter identity mutator round-trips to identical parsed shape', () => {
    const input = '---\ncontext_files:\n  - docs/a.md\n---\n\nHello';
    const output = updateFrontmatter(input, (fm) => fm);
    const reparsed = parseFrontmatter(output);
    expect(reparsed.frontmatter).toEqual({ context_files: ['docs/a.md'] });
    expect(reparsed.body).toBe('Hello');
  });

  it('Test 5: updateFrontmatter mutator can append to context_files list', () => {
    const input = '---\ncontext_files:\n  - docs/a.md\n---\n\nHi';
    const output = updateFrontmatter(input, (fm) => ({
      ...fm,
      context_files: [...(fm.context_files as string[]), 'docs/b.md'],
    }));
    const reparsed = parseFrontmatter(output);
    expect(reparsed.frontmatter).toEqual({
      context_files: ['docs/a.md', 'docs/b.md'],
    });
  });

  it('Test 6: InboxFrontmatter type accepts both point and range estimate shapes', () => {
    // Compile-time-only assertion via `satisfies` — runtime assert is a tautology.
    // If the type shape regresses, `tsc --noEmit` fails before this test runs.
    const pointForm = {
      estimated_time: { manual: { value: 4, unit: 'hours' as const } },
    } satisfies InboxFrontmatter;
    const rangeForm = {
      estimated_time: { manual: { low: 2, high: 6, unit: 'days' as const } },
    } satisfies InboxFrontmatter;
    expect(pointForm).toBeTruthy();
    expect(rangeForm).toBeTruthy();
  });

  it('Test 8: due_date (E-08) round-trips as a plain YYYY-MM-DD string', () => {
    // Serialize a due_date + context_files, then parse back — semantic round-trip.
    const serialized = serializeFrontmatter(
      { due_date: '2026-07-06', context_files: ['docs/a.md'] },
      'body',
    );
    // yaml v2 core schema emits the date unquoted and does NOT coerce to a Date.
    expect(serialized.includes('due_date: 2026-07-06')).toBe(true);
    const reparsed = parseFrontmatter(serialized);
    expect(reparsed.frontmatter).toEqual({
      due_date: '2026-07-06',
      context_files: ['docs/a.md'],
    });
    expect(typeof (reparsed.frontmatter as { due_date: unknown }).due_date).toBe(
      'string',
    );
    expect(reparsed.body).toBe('body');
  });

  it('Test 9: absent due_date — items without one round-trip unchanged (backward-compat)', () => {
    const input = '---\ncontext_files:\n  - docs/a.md\n---\n\nHello';
    const reparsed = parseFrontmatter(input);
    expect(reparsed.frontmatter).toEqual({ context_files: ['docs/a.md'] });
    expect('due_date' in reparsed.frontmatter).toBe(false);
  });

  it('Test 10: InboxFrontmatter type accepts an optional due_date', () => {
    const withDue = {
      due_date: '2026-07-06',
      context_files: ['docs/a.md'],
    } satisfies InboxFrontmatter;
    expect(withDue.due_date).toBe('2026-07-06');
  });

  it('Test 7: raw-body passthrough — input without frontmatter is a no-op on both sides', () => {
    const input = 'Just a body, no leading --- block.';
    const parsed = parseFrontmatter(input);
    expect(parsed).toEqual({ frontmatter: {}, body: input });
    // And the serialize half: empty frontmatter on the same body returns
    // the body unchanged (does NOT prepend a `---` block).
    expect(serializeFrontmatter({}, input)).toBe(input);
  });
});

describe('v2.0.6 estimate rendering (unit-suffixed YAML + readable body line)', () => {
  it('serializeFrontmatter writes a range estimate unit-suffixed (drops the split unit line)', () => {
    const out = serializeFrontmatter(
      { estimated_time: { manual: { low: 2, high: 3, unit: 'hours' } } },
      'body',
    );
    expect(out).toContain('low: 2 hours');
    expect(out).toContain('high: 3 hours');
    // The bare numeric + standalone `unit:` line must NOT be emitted.
    expect(out).not.toMatch(/^\s*unit: hours$/m);
    expect(out).not.toMatch(/low: 2$/m);
  });

  it('serializeFrontmatter singularizes a point estimate of 1', () => {
    const out = serializeFrontmatter(
      { estimated_time: { manual: { value: 1, unit: 'hours' } } },
      'body',
    );
    expect(out).toContain('value: 1 hour');
  });

  it('parseInboxBody normalizes a suffixed estimate back to canonical numbers', () => {
    const stored =
      '---\nestimated_time:\n  manual:\n    low: 2 hours\n    high: 3 hours\n---\n\nbody';
    const { frontmatter } = parseInboxBody(stored);
    expect(frontmatter).toEqual({
      estimated_time: { manual: { low: 2, high: 3, unit: 'hours' } },
    });
  });

  it('parseInboxBody still reads the legacy numeric+unit shape (backward-compat)', () => {
    const legacy =
      '---\nestimated_time:\n  manual:\n    value: 4\n    unit: hours\n---\n\nbody';
    const { frontmatter } = parseInboxBody(legacy);
    expect(frontmatter).toEqual({
      estimated_time: { manual: { value: 4, unit: 'hours' } },
    });
  });

  it('serialize → parseInboxBody round-trips a numeric estimate unchanged', () => {
    const fm = { estimated_time: { manual: { low: 5, high: 8, unit: 'days' as const } } };
    const serialized = serializeFrontmatter(fm, 'body');
    const { frontmatter } = parseInboxBody(serialized);
    expect(frontmatter).toEqual(fm);
  });

  it('estimateToSuffixed is idempotent on already-suffixed input', () => {
    const once = estimateToSuffixed({ low: 2, high: 3, unit: 'hours' });
    const twice = estimateToSuffixed(once);
    expect(once).toEqual({ low: '2 hours', high: '3 hours' });
    expect(twice).toEqual(once);
  });

  it('normalizeEstimate returns null for malformed input (caller leaves it untouched)', () => {
    expect(normalizeEstimate(undefined)).toBeNull();
    expect(normalizeEstimate({ low: 'nonsense' })).toBeNull();
    expect(normalizeEstimate({ value: 2 })).toBeNull(); // numeric with no unit key
  });

  it('readableEstimate renders point + range with correct pluralization', () => {
    expect(readableEstimate({ value: 2, unit: 'hours' })).toBe('2 hours');
    expect(readableEstimate({ value: 1, unit: 'hours' })).toBe('1 hour');
    expect(readableEstimate({ low: 2, high: 3, unit: 'hours' })).toBe('2–3 hours');
  });

  it('upsertEstimateLine adds, refreshes, and clears the managed line idempotently', () => {
    const added = upsertEstimateLine('Do the thing', { low: 2, high: 3, unit: 'hours' });
    expect(added).toBe('**Estimated effort:** 2–3 hours\n\nDo the thing');
    // Refresh to a new value — must not stack two lines.
    const refreshed = upsertEstimateLine(added, { value: 5, unit: 'hours' });
    expect(refreshed).toBe('**Estimated effort:** 5 hours\n\nDo the thing');
    // Clearing removes the line, leaving the prose.
    expect(upsertEstimateLine(refreshed, null)).toBe('Do the thing');
  });

  it('does not disturb actual_time (only estimated_time.manual is suffixed)', () => {
    const out = serializeFrontmatter(
      { actual_time: { value: 3, unit: 'hours' } },
      'body',
    );
    expect(out).toContain('value: 3');
    expect(out).toMatch(/unit: hours/);
  });
});
