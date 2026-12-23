/**
 * `.team-sync.yml` parser + D-10/D-10a validator (CONTEXT D-09, D-10, D-10a,
 * D-11; RESEARCH Q2).
 *
 * **Library:** `yaml` v2.x (NOT js-yaml) — picked in RESEARCH Q2 for the
 * structured-error `Document.errors[]` API, smaller bundle, and native
 * TypeScript types.
 *
 * **Pattern (PATTERNS §7):** pure parser returning `{config, errors}`.
 * Mirrors `code/src/lib/parseTodoMarkdown.ts` — caller decides what to do
 * with errors (banner, AuditLog row, fallback to profile default).
 *
 * **Validation rules (D-10 + Phase 16 D-10a transition layer):**
 *   - YAML parse failure → ERROR `parse_failed`.
 *   - Missing `schema_version` → ERROR `missing_schema_version`.
 *   - `schema_version` not in {1, 2} → ERROR `schema_version_unsupported`
 *     (forward-compat: future schemas show "newer version" banner).
 *   - D-10a 5-case transition for the profile/classification field combo:
 *     * schema_version 1 + profile only → WARN `legacy_profile_field`
 *       (translate to classification in-memory; flow through)
 *     * schema_version 1 + classification only → ERROR `mismatched_schema`
 *     * schema_version 1 + both → ERROR `mismatched_schema`
 *     * schema_version 1 + neither → ERROR `missing_profile`
 *     * schema_version 2 + classification only → use directly (must be
 *       non-empty string per D-10 free-form; empty → `missing_classification`)
 *     * schema_version 2 + profile only → ERROR `legacy_field_with_new_schema`
 *     * schema_version 2 + both → ERROR `conflicting_fields`
 *     * schema_version 2 + neither → ERROR `missing_classification`
 *   - Unknown top-level key → ERROR `unknown_top_level_key`.
 *   - Unknown `render` value in a section → WARN `invalid_render_value`
 *     (render falls back to `file_tree`; D-10 footnote).
 *   - Non-object under `render_overrides.<section>` → WARN `unknown_nested_key`.
 *
 * Errors short-circuit `config` to null. Warnings flow through; `config`
 * is returned populated with `classification: string` regardless of input
 * schema_version (legacy `profile` is normalized away).
 */

import YAML from 'yaml';
import type { YmlProblemVariant } from '@/lib/yml-problem-text';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Validated `.team-sync.yml` config — what a downstream caller (Plan 11-03)
 * passes to `conventions.applyTeamSyncYmlOverrides`.
 *
 * Phase 16 (D-10): `classification` replaces the v1 `profile` field as a
 * free-form string. Legacy yml (`schema_version: 1` + `profile:` field) is
 * translated to `classification` in-memory by the parser — downstream callers
 * never observe the legacy field name.
 */
export interface TeamSyncYmlConfig {
  schema_version: 1 | 2;
  classification: string;
  /**
   * E-07 GSD+yml merge: opt this yml-configured repo into GSD `.planning/`
   * rendering. When `true`, the read-path MERGES the structured GSD sections
   * (Roadmap / Phases / Todos / State / …) on top of the yml/profile sections
   * so one yml can describe a pure-code repo, a pure-GSD repo, OR a hybrid
   * (code sections + rendered `.planning/`). Schema_version 2 ONLY — on
   * schema_version 1 the parser WARNs and ignores it (leaving `gsd` unset).
   * A yml WITHOUT this field behaves exactly as before (no GSD sections).
   */
  gsd?: boolean;
  sections?: Array<{
    name: string;
    path: string;
    render: 'list' | 'grid' | 'timeline' | 'file_tree';
  }>;
  ignore?: string[];
  render_overrides?: Record<string, Record<string, unknown>>;
}

/**
 * Structured parse/validation error. The base `code` values cover D-10's
 * original decision tree; the D-10a additions (legacy_profile_field,
 * mismatched_schema, legacy_field_with_new_schema, conflicting_fields,
 * missing_classification) cover the Phase 16 schema_version 1 → 2 transition.
 * `line` is populated for parse failures when the `yaml` lib exposes
 * positional info; absent for semantic validation errors.
 */
export interface ParseError {
  severity: 'error' | 'warn';
  code:
    | 'parse_failed'
    | 'missing_schema_version'
    | 'schema_version_unsupported'
    | 'missing_profile'
    | 'unknown_top_level_key'
    | 'unknown_nested_key'
    | 'invalid_render_value'
    // --- Phase 16 D-10a transition codes ---
    | 'legacy_profile_field' // WARN — schema_version 1 + profile field present
    | 'mismatched_schema' // ERROR — schema_version 1 + classification field present
    | 'legacy_field_with_new_schema' // ERROR — schema_version 2 + profile (no classification)
    | 'conflicting_fields' // ERROR — schema_version 2 + both profile AND classification
    | 'missing_classification' // ERROR — schema_version 2 missing/empty classification
    // --- E-07 GSD+yml merge codes ---
    | 'gsd_requires_schema_2' // WARN — `gsd` present on schema_version 1; ignored
    | 'invalid_gsd_value'; // WARN — `gsd` present but not a boolean; ignored
  /** For the server's log only: the browser gets code, variant, line and subject (lib/yml-problem-text.ts). */
  message: string;
  line?: number;
  /** Which form of the problem, where one code names several (the browser's sentence picks by it). */
  variant?: YmlProblemVariant;
  /** The key or section name from the file the problem is about. */
  subject?: string;
}

export interface ParseResult {
  config: TeamSyncYmlConfig | null;
  errors: ParseError[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Known keys / valid values
// ─────────────────────────────────────────────────────────────────────────────

/**
 * D-10 — top-level keys recognized by the parser. Unknown keys = ERROR.
 * Phase 16 D-10a: `classification` is the new schema_version 2 key;
 * `profile` is RETAINED so the parser can recognize and warn on legacy v1
 * yml during the transition window.
 */
const TOP_LEVEL_KEYS = new Set([
  'schema_version',
  'profile',
  'classification',
  'gsd', // E-07 GSD+yml merge — schema_version-2 opt-in for GSD `.planning/` rendering
  'sections',
  'ignore',
  'render_overrides',
]);

/** D-10 — valid render values for a section override. Unknown = WARN, falls back to file_tree. */
const VALID_RENDER_VALUES = new Set(['list', 'grid', 'timeline', 'file_tree']);

// ─────────────────────────────────────────────────────────────────────────────
// Parser entry point
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parses `.team-sync.yml` content and validates against the v1 schema
 * (D-09 + D-10).
 *
 * Always returns a result — never throws. `config: null` means at least one
 * ERROR-severity issue was found; the caller falls back to profile default
 * per D-11 and surfaces the errors in the InvalidYmlBanner.
 */
export function parseAndValidate(yamlContent: string): ParseResult {
  const errors: ParseError[] = [];

  // 1. Parse via yaml v2.x structured-error API. parseDocument never throws
  //    on syntax errors — it surfaces them through `doc.errors[]`. Wrap in
  //    try/catch defensively for any unexpected internal exception.
  let doc: YAML.Document;
  try {
    doc = YAML.parseDocument(yamlContent);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      config: null,
      errors: [{ severity: 'error', code: 'parse_failed', message: msg, variant: 'syntax' }],
    };
  }

  for (const e of doc.errors) {
    errors.push({
      severity: 'error',
      code: 'parse_failed',
      message: e.message,
      line: e.linePos?.[0]?.line,
      variant: 'syntax',
    });
  }
  if (errors.some((e) => e.severity === 'error')) {
    return { config: null, errors };
  }

  const parsed = doc.toJS() as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      config: null,
      errors: [
        {
          severity: 'error',
          code: 'parse_failed',
          message: 'YAML root is not an object',
          variant: 'not_object',
        },
      ],
    };
  }

  const obj = parsed as Record<string, unknown>;

  // 2. schema_version REQUIRED and must be 1 or 2 (D-10 + D-10a Phase 16).
  let schemaVersion: 1 | 2 | null = null;
  if (!('schema_version' in obj)) {
    errors.push({
      severity: 'error',
      code: 'missing_schema_version',
      message: 'schema_version key is required',
    });
  } else if (obj.schema_version === 1) {
    schemaVersion = 1;
  } else if (obj.schema_version === 2) {
    schemaVersion = 2;
  } else {
    errors.push({
      severity: 'error',
      code: 'schema_version_unsupported',
      message: `Unsupported schema_version: ${String(
        obj.schema_version,
      )}. Update team-sync to apply.`,
    });
  }

  // 3. D-10a 5-case decision tree on schema_version × profile × classification.
  //    schemaVersion null (missing/unsupported) skips this branch — the
  //    schema-version error above is already terminal.
  const hasProfile = 'profile' in obj;
  const hasClassification = 'classification' in obj;
  if (schemaVersion === 1) {
    if (hasProfile && hasClassification) {
      // v1 + both → user is straddling schemas; clear migration path needed.
      errors.push({
        severity: 'error',
        code: 'mismatched_schema',
        message:
          'classification field requires schema_version: 2 (and replaces profile).',
        variant: 'with_profile',
      });
    } else if (hasClassification && !hasProfile) {
      errors.push({
        severity: 'error',
        code: 'mismatched_schema',
        message: 'classification field requires schema_version: 2.',
        variant: 'classification_only',
      });
    } else if (hasProfile) {
      // v1 + profile only → legacy form. Translate to classification in-memory
      // and WARN — caller (Plan 16-01 Task 3 /structure route) emits a
      // throttled `legacy_yml_profile_warning` AuditLog row per D-19.
      if (obj.profile !== 'coding' && obj.profile !== 'outreach') {
        errors.push({
          severity: 'error',
          code: 'missing_profile',
          message: `Unknown profile: ${String(
            obj.profile,
          )}. Must be 'coding' or 'outreach' on schema_version 1.`,
          variant: 'unknown_value',
        });
      } else {
        errors.push({
          severity: 'warn',
          code: 'legacy_profile_field',
          message:
            'profile is deprecated; rename to classification and bump schema_version to 2.',
        });
        // Translate legacy field to the canonical name so downstream code
        // never observes `profile`.
        obj.classification = obj.profile;
      }
    } else {
      // v1 + neither → preserves the original D-10 missing_profile error code
      // so existing callers / tests continue to recognize the failure mode.
      errors.push({
        severity: 'error',
        code: 'missing_profile',
        message: 'profile key is required for schema_version 1',
        variant: 'absent',
      });
    }
  } else if (schemaVersion === 2) {
    if (hasProfile && hasClassification) {
      errors.push({
        severity: 'error',
        code: 'conflicting_fields',
        message: 'specify only classification, not profile',
      });
    } else if (hasProfile) {
      errors.push({
        severity: 'error',
        code: 'legacy_field_with_new_schema',
        message: 'profile is not valid in schema_version 2; use classification',
      });
    } else if (!hasClassification) {
      errors.push({
        severity: 'error',
        code: 'missing_classification',
        message: 'classification key is required for schema_version 2',
        variant: 'absent',
      });
    } else if (
      typeof obj.classification !== 'string' ||
      obj.classification.trim() === ''
    ) {
      errors.push({
        severity: 'error',
        code: 'missing_classification',
        message: 'classification must be a non-empty string',
        variant: 'empty',
      });
    }
  }

  // 3b. E-07 GSD+yml merge — `gsd` is a schema_version-2 boolean opt-in for
  //     GSD `.planning/` rendering. It is NOT part of the schema_version 1
  //     surface: on v1 we WARN and ignore (parity with how the file treats
  //     other v2-only fields on v1 — non-fatal, config still flows through).
  //     A present-but-non-boolean value is a config typo → WARN + ignore
  //     (same "invalid value falls back to default" pattern as
  //     `invalid_render_value`). `schemaVersion === null` (missing/unsupported)
  //     is already terminal above — the config is discarded regardless.
  let gsdEnabled = false;
  if ('gsd' in obj) {
    if (schemaVersion === 1) {
      errors.push({
        severity: 'warn',
        code: 'gsd_requires_schema_2',
        message:
          'gsd requires schema_version: 2; ignoring on schema_version 1.',
      });
    } else if (schemaVersion === 2) {
      if (typeof obj.gsd === 'boolean') {
        gsdEnabled = obj.gsd;
      } else {
        errors.push({
          severity: 'warn',
          code: 'invalid_gsd_value',
          message: `gsd must be a boolean (got ${typeof obj.gsd}); ignoring.`,
        });
      }
    }
  }

  // 4. Top-level unknown keys → ERROR.
  for (const key of Object.keys(obj)) {
    if (!TOP_LEVEL_KEYS.has(key)) {
      errors.push({
        severity: 'error',
        code: 'unknown_top_level_key',
        message: `Unknown top-level key: ${key}`,
        subject: key,
      });
    }
  }

  // 5. sections[].render — invalid values are WARN-severity (D-10 footnote).
  if (Array.isArray(obj.sections)) {
    for (const s of obj.sections as Array<Record<string, unknown>>) {
      const render = s.render;
      if (render && typeof render === 'string' && !VALID_RENDER_VALUES.has(render)) {
        errors.push({
          severity: 'warn',
          code: 'invalid_render_value',
          message: `Unknown render value: ${render} (section "${
            typeof s.name === 'string' ? s.name : '<unnamed>'
          }"); falling back to file_tree`,
          // The section the sentence names: its name, else its path.
          ...(typeof s.name === 'string' && s.name
            ? { subject: s.name }
            : typeof s.path === 'string' && s.path
              ? { subject: s.path }
              : {}),
        });
      }
    }
  }

  // 6. render_overrides nested shape — each override value must be an object.
  if (obj.render_overrides && typeof obj.render_overrides === 'object') {
    const overrides = obj.render_overrides as Record<string, unknown>;
    for (const sectionName of Object.keys(overrides)) {
      const v = overrides[sectionName];
      if (v && typeof v !== 'object') {
        errors.push({
          severity: 'warn',
          code: 'unknown_nested_key',
          message: `render_overrides.${sectionName} must be an object`,
          subject: sectionName,
        });
      }
    }
  }

  if (errors.some((e) => e.severity === 'error')) {
    return { config: null, errors };
  }

  // 7. Build validated config. Casts are safe because we just validated.
  //    `obj.classification` is always populated post-validation: either set
  //    directly (v2 path) or translated from `obj.profile` (v1 legacy path).
  //
  //    Path normalization (added 2026-05-26 — see PHASE-16-EMPTY-FOLDERS-BUG):
  //    strip trailing `/` from `sections[].path` and `ignore[]` entries so the
  //    in-memory shape matches the PROFILES convention (no trailing slash).
  //    `applyTeamSyncYmlOverrides` (conventions.ts) appends `/` to build the
  //    prefix-match key against tree entries — without this strip a yml that
  //    has `path: 'docs/'` produced `startsWith('docs//')` and never matched
  //    files. Defensive: handles any hand-written or older-import-generated
  //    yml that ships paths with trailing slashes.
  const rawSections = obj.sections as TeamSyncYmlConfig['sections'];
  const normalizedSections = rawSections?.map((s) => ({
    ...s,
    path: s.path.replace(/\/$/, ''),
  }));
  const rawIgnore = obj.ignore as string[] | undefined;
  const normalizedIgnore = rawIgnore?.map((p) => p.replace(/\/$/, ''));

  const config: TeamSyncYmlConfig = {
    schema_version: (schemaVersion ?? 1) as 1 | 2,
    classification: obj.classification as string,
    // E-07: only surface `gsd` when it resolved to `true` (schema_version 2 +
    // a boolean-true value). A v1 field, an invalid value, or an explicit
    // `false` leaves it unset so downstream `!!ymlConfig.gsd` reads false.
    ...(gsdEnabled ? { gsd: true } : {}),
    sections: normalizedSections,
    ignore: normalizedIgnore,
    render_overrides: obj.render_overrides as
      | Record<string, Record<string, unknown>>
      | undefined,
  };
  return { config, errors };
}
