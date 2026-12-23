/**
 * What TeamSync says about a problem in a repository's own `.team-sync.yml`
 * (the import modal's list and the repo view's InvalidYmlBanner).
 *
 * THE ONE EXCEPTION to the no-detail rule (David, 2026-12-21): "this is the
 * one safe error to show the user since it is how TeamSync reads and
 * interacts with the repo". These problems describe the user's own file, so
 * they are shown, one plain sentence each, so the user can fix the file.
 * Everywhere else the blanket rule stands: no error codes, statuses or
 * developer text on a screen (components/error-text.ts).
 *
 * Even here the validator's own message (lib/github/team-sync-yml.ts) never
 * reaches the browser: the server sends each problem's stable code, its
 * variant and the few values the sentence names (a line number, a key or a
 * section name from the file), and this module turns them into the approved
 * sentence. Values from the file are cut to one short line.
 *
 * No server imports: the browser uses it.
 */
import { toSingleLine } from '@/lib/limits';

/** Which form of a problem, where one validator code names several. */
export type YmlProblemVariant =
  | 'syntax' // parse_failed: the YAML itself does not parse
  | 'not_object' // parse_failed: the file parses, but not to a set of settings
  | 'with_profile' // mismatched_schema: classification and profile on schema_version 1
  | 'classification_only' // mismatched_schema: classification on schema_version 1
  | 'unknown_value' // missing_profile: profile holds something other than coding/outreach
  | 'absent' // missing_profile / missing_classification: the line is missing
  | 'empty'; // missing_classification: the line is there but empty

/** One problem as the server sends it to the browser: never the validator's message. */
export interface YmlProblem {
  severity: 'error' | 'warn';
  code: string;
  variant?: YmlProblemVariant;
  /** The file's line, for a syntax error, when the parser knows it. */
  line?: number;
  /** The key or section name from the user's file the problem is about. */
  subject?: string;
}

/** The longest value from the user's file a sentence repeats. */
export const YML_SUBJECT_MAX = 60;

/** The fields a validator problem may carry (lib/github/team-sync-yml.ts ParseError). */
interface ValidatorProblem {
  severity: 'error' | 'warn';
  code: string;
  variant?: YmlProblemVariant;
  line?: number;
  subject?: string;
  message?: string;
}

/**
 * The problems as the browser gets them: code, variant, line and subject
 * only. The validator's message is for the server's log, never the client.
 */
export function toYmlProblems(errors: readonly ValidatorProblem[]): YmlProblem[] {
  return errors.map((e) => ({
    severity: e.severity,
    code: e.code,
    ...(e.variant ? { variant: e.variant } : {}),
    ...(typeof e.line === 'number' ? { line: e.line } : {}),
    ...(typeof e.subject === 'string' ? { subject: e.subject } : {}),
  }));
}

/**
 * A value from the user's file as a sentence repeats it: one line (tabs and
 * line breaks become spaces, control and invisible characters are dropped),
 * at most YML_SUBJECT_MAX characters, never split inside a surrogate pair.
 * An empty value reads `""`.
 */
export function ymlSubject(value: unknown): string {
  const text = typeof value === 'string' ? toSingleLine(value).replace(/\s+/g, ' ').trim() : '';
  if (text === '') return '""';
  if (text.length <= YML_SUBJECT_MAX) return text;
  let end = YML_SUBJECT_MAX - 1;
  if (/[\uD800-\uDBFF]/.test(text[end - 1])) end -= 1;
  return `${text.slice(0, end)}…`;
}

/** A line number the sentence may state: a whole number from 1. */
function lineOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10_000_000 ? value : null;
}

/** Approved by David (2026-12-21), as written. */
const SENTENCE = {
  syntaxAtLine: (line: number) => `The file is not valid YAML. Check line ${line}.`,
  syntax: 'The file is not valid YAML. Check its indentation, colons and quotes.',
  notObject: 'The file must list settings, one per line, such as schema_version: 2.',
  missingSchemaVersion: 'The file needs a schema_version line. Add schema_version: 2.',
  schemaVersionUnsupported: "TeamSync doesn't know this schema_version. Use schema_version: 2.",
  mismatchedWithProfile:
    'classification needs schema_version: 2. Change schema_version to 2 and remove the profile line.',
  mismatchedClassificationOnly: 'classification needs schema_version: 2. Change schema_version to 2.',
  profileUnknownValue: 'profile must be coding or outreach.',
  profileAbsent:
    'The file needs a profile line. Add profile: coding, or change to schema_version: 2 with classification.',
  legacyProfile: 'profile is an older setting. Rename it to classification and change schema_version to 2.',
  conflictingFields: 'Use classification only. Remove the profile line.',
  profileWithSchema2: 'schema_version 2 uses classification, not profile. Rename profile to classification.',
  classificationAbsent: 'The file needs a classification line. Add classification: coding.',
  classificationEmpty: "classification can't be empty. Give it a value such as coding.",
  gsdNeedsSchema2: 'gsd works only with schema_version: 2. Change schema_version to 2 or remove gsd.',
  gsdNotBoolean: 'gsd must be true or false.',
  unknownKey: (key: string) => `TeamSync doesn't know the setting ${key}. Remove it or check its spelling.`,
  unknownRender: (name: string) =>
    `Section ${name} has an unknown render value. Use list, grid, timeline or file_tree.`,
  overrideNotGroup: (section: string) =>
    `render_overrides for ${section} must be a group of settings, not a single value.`,
} as const;

/**
 * The approved sentence for one problem. A code this module does not know
 * (a validator added later) reads as the general syntax sentence, the nearest
 * approved one: never the validator's message.
 */
export function ymlProblemSentence(problem: YmlProblem): string {
  switch (problem.code) {
    case 'parse_failed': {
      if (problem.variant === 'not_object') return SENTENCE.notObject;
      const line = lineOf(problem.line);
      return line === null ? SENTENCE.syntax : SENTENCE.syntaxAtLine(line);
    }
    case 'missing_schema_version':
      return SENTENCE.missingSchemaVersion;
    case 'schema_version_unsupported':
      return SENTENCE.schemaVersionUnsupported;
    case 'mismatched_schema':
      return problem.variant === 'with_profile' ? SENTENCE.mismatchedWithProfile : SENTENCE.mismatchedClassificationOnly;
    case 'missing_profile':
      return problem.variant === 'unknown_value' ? SENTENCE.profileUnknownValue : SENTENCE.profileAbsent;
    case 'legacy_profile_field':
      return SENTENCE.legacyProfile;
    case 'conflicting_fields':
      return SENTENCE.conflictingFields;
    case 'legacy_field_with_new_schema':
      return SENTENCE.profileWithSchema2;
    case 'missing_classification':
      return problem.variant === 'empty' ? SENTENCE.classificationEmpty : SENTENCE.classificationAbsent;
    case 'gsd_requires_schema_2':
      return SENTENCE.gsdNeedsSchema2;
    case 'invalid_gsd_value':
      return SENTENCE.gsdNotBoolean;
    case 'unknown_top_level_key':
      return SENTENCE.unknownKey(ymlSubject(problem.subject));
    case 'invalid_render_value':
      return SENTENCE.unknownRender(ymlSubject(problem.subject));
    case 'unknown_nested_key':
      return SENTENCE.overrideNotGroup(ymlSubject(problem.subject));
    default:
      return SENTENCE.syntax;
  }
}
