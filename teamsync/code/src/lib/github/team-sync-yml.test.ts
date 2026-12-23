import { describe, it, expect } from 'vitest';
import { parseAndValidate } from './team-sync-yml';

/**
 * Phase 11 Plan 11-02 T7 baseline: `it.todo` scaffolds for v1 parser behavior.
 *
 * Phase 16 Plan 16-01 Task 2 addition: 8 concrete cases verifying the D-10a
 * 5-case decision tree for schema_version 1 + 2 × profile/classification
 * field combinations. Each test asserts the exact ParseError code + severity
 * emitted by `parseAndValidate`.
 */

describe('github/team-sync-yml.ts — yaml v2.x parser + D-10 validation', () => {
  it.todo('parseAndValidate returns errors=[] on valid yml with schema_version=1 + profile');
  it.todo("parseAndValidate returns error 'missing_schema_version' when key is absent");
  it.todo("parseAndValidate returns error 'missing_profile' when profile key is absent (v1)");
  it.todo("parseAndValidate returns error 'unknown_top_level_key' for unknown top-level keys");
  it.todo("parseAndValidate returns warn 'invalid_render_value' for unknown render type");
  it.todo("parseAndValidate returns error 'parse_failed' on malformed YAML");
  it.todo('parseAndValidate captures line numbers in error.line for parse failures');
});

describe('github/team-sync-yml.ts — D-10a 5-case decision tree (Phase 16 Plan 16-01)', () => {
  // ─── schema_version 1 cases ──────────────────────────────────────────────

  it('Case 1: schema_version 1 + profile only → WARN legacy_profile_field, translate to classification', () => {
    const yaml = `schema_version: 1\nprofile: coding\n`;
    const { config, errors } = parseAndValidate(yaml);
    const warns = errors.filter((e) => e.severity === 'warn');
    const errs = errors.filter((e) => e.severity === 'error');
    expect(errs).toEqual([]);
    expect(warns.some((e) => e.code === 'legacy_profile_field')).toBe(true);
    expect(config).not.toBeNull();
    expect(config?.classification).toBe('coding');
    expect(config?.schema_version).toBe(1);
  });

  it('Case 2: schema_version 1 + classification only → ERROR mismatched_schema', () => {
    const yaml = `schema_version: 1\nclassification: coding\n`;
    const { config, errors } = parseAndValidate(yaml);
    expect(config).toBeNull();
    expect(
      errors.some(
        (e) => e.severity === 'error' && e.code === 'mismatched_schema',
      ),
    ).toBe(true);
  });

  it('Case 3: schema_version 1 + both profile AND classification → ERROR mismatched_schema', () => {
    const yaml = `schema_version: 1\nprofile: coding\nclassification: coding\n`;
    const { config, errors } = parseAndValidate(yaml);
    expect(config).toBeNull();
    expect(
      errors.some(
        (e) => e.severity === 'error' && e.code === 'mismatched_schema',
      ),
    ).toBe(true);
  });

  it('Case 4: schema_version 1 + neither → ERROR missing_profile (existing D-10 behavior preserved)', () => {
    const yaml = `schema_version: 1\n`;
    const { config, errors } = parseAndValidate(yaml);
    expect(config).toBeNull();
    expect(
      errors.some(
        (e) => e.severity === 'error' && e.code === 'missing_profile',
      ),
    ).toBe(true);
  });

  // ─── schema_version 2 cases ──────────────────────────────────────────────

  it('Case 5: schema_version 2 + classification only → use directly (no errors)', () => {
    const yaml = `schema_version: 2\nclassification: imported-custom\n`;
    const { config, errors } = parseAndValidate(yaml);
    const errs = errors.filter((e) => e.severity === 'error');
    expect(errs).toEqual([]);
    expect(config).not.toBeNull();
    expect(config?.classification).toBe('imported-custom');
    expect(config?.schema_version).toBe(2);
  });

  it('Case 6: schema_version 2 + profile only → ERROR legacy_field_with_new_schema', () => {
    const yaml = `schema_version: 2\nprofile: coding\n`;
    const { config, errors } = parseAndValidate(yaml);
    expect(config).toBeNull();
    expect(
      errors.some(
        (e) =>
          e.severity === 'error' && e.code === 'legacy_field_with_new_schema',
      ),
    ).toBe(true);
  });

  it('Case 7: schema_version 2 + both profile AND classification → ERROR conflicting_fields', () => {
    const yaml = `schema_version: 2\nprofile: coding\nclassification: coding\n`;
    const { config, errors } = parseAndValidate(yaml);
    expect(config).toBeNull();
    expect(
      errors.some(
        (e) => e.severity === 'error' && e.code === 'conflicting_fields',
      ),
    ).toBe(true);
  });

  it('Case 8: schema_version 2 + neither → ERROR missing_classification', () => {
    const yaml = `schema_version: 2\n`;
    const { config, errors } = parseAndValidate(yaml);
    expect(config).toBeNull();
    expect(
      errors.some(
        (e) =>
          e.severity === 'error' && e.code === 'missing_classification',
      ),
    ).toBe(true);
  });

  // ─── Free-form classification validation (D-10) ──────────────────────────

  it('schema_version 2 + empty string classification → ERROR missing_classification', () => {
    const yaml = `schema_version: 2\nclassification: ""\n`;
    const { config, errors } = parseAndValidate(yaml);
    expect(config).toBeNull();
    expect(
      errors.some(
        (e) =>
          e.severity === 'error' && e.code === 'missing_classification',
      ),
    ).toBe(true);
  });

  it('schema_version 2 + free-form value accepted (no enum constraint)', () => {
    const yaml = `schema_version: 2\nclassification: my-custom-tag\n`;
    const { config, errors } = parseAndValidate(yaml);
    const errs = errors.filter((e) => e.severity === 'error');
    expect(errs).toEqual([]);
    expect(config?.classification).toBe('my-custom-tag');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// E-07 GSD+yml merge — the `gsd` schema_version-2 opt-in
// ─────────────────────────────────────────────────────────────────────────────

describe('github/team-sync-yml.ts — `gsd` flag (E-07 GSD+yml merge)', () => {
  it('schema_version 2 + gsd: true → accepted, config.gsd === true, no errors', () => {
    const yaml = `schema_version: 2\nclassification: coding\ngsd: true\n`;
    const { config, errors } = parseAndValidate(yaml);
    const errs = errors.filter((e) => e.severity === 'error');
    const warns = errors.filter((e) => e.severity === 'warn');
    expect(errs).toEqual([]);
    expect(warns).toEqual([]);
    expect(config).not.toBeNull();
    expect(config?.gsd).toBe(true);
  });

  it('`gsd` is NOT rejected as unknown_top_level_key (v2)', () => {
    const yaml = `schema_version: 2\nclassification: coding\ngsd: true\n`;
    const { errors } = parseAndValidate(yaml);
    expect(errors.some((e) => e.code === 'unknown_top_level_key')).toBe(false);
  });

  it('schema_version 2 + gsd: false → accepted, config.gsd unset (omitted, reads falsy)', () => {
    const yaml = `schema_version: 2\nclassification: coding\ngsd: false\n`;
    const { config, errors } = parseAndValidate(yaml);
    const errs = errors.filter((e) => e.severity === 'error');
    expect(errs).toEqual([]);
    expect(config).not.toBeNull();
    // Omitted rather than emitted as `false` — downstream `!!config.gsd` is false.
    expect(config?.gsd).toBeUndefined();
  });

  it('schema_version 2 + non-boolean gsd → WARN invalid_gsd_value, ignored (config non-null, gsd unset)', () => {
    const yaml = `schema_version: 2\nclassification: coding\ngsd: "yes"\n`;
    const { config, errors } = parseAndValidate(yaml);
    const errs = errors.filter((e) => e.severity === 'error');
    expect(errs).toEqual([]);
    expect(errors.some((e) => e.severity === 'warn' && e.code === 'invalid_gsd_value')).toBe(true);
    expect(config).not.toBeNull();
    expect(config?.gsd).toBeUndefined();
  });

  it('schema_version 1 + gsd: true → WARN gsd_requires_schema_2, ignored (config still flows via profile)', () => {
    const yaml = `schema_version: 1\nprofile: coding\ngsd: true\n`;
    const { config, errors } = parseAndValidate(yaml);
    const errs = errors.filter((e) => e.severity === 'error');
    expect(errs).toEqual([]);
    expect(
      errors.some((e) => e.severity === 'warn' && e.code === 'gsd_requires_schema_2'),
    ).toBe(true);
    expect(config).not.toBeNull();
    expect(config?.classification).toBe('coding');
    // Ignored on v1 — never enables GSD.
    expect(config?.gsd).toBeUndefined();
  });

  it('a yml WITHOUT `gsd` leaves config.gsd unset (backward-compat: unchanged shape)', () => {
    const yaml = `schema_version: 2\nclassification: coding\n`;
    const { config, errors } = parseAndValidate(yaml);
    const errs = errors.filter((e) => e.severity === 'error');
    expect(errs).toEqual([]);
    expect(config?.gsd).toBeUndefined();
  });
});
