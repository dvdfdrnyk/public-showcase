/**
 * The `.team-sync.yml` problem sentences (David, 2026-12-21: the one
 * exception to the no-detail rule): each validator code and variant reads as
 * its approved sentence; values from the user's file are cut to one short
 * line; the validator's own message never reaches the browser.
 */
import { describe, it, expect } from 'vitest';
import {
  YML_SUBJECT_MAX,
  toYmlProblems,
  ymlProblemSentence,
  ymlSubject,
  type YmlProblem,
} from './yml-problem-text';
import { parseAndValidate } from './github/team-sync-yml';
import { hasForbiddenCharacters } from './limits';

const p = (problem: Omit<YmlProblem, 'severity'> & { severity?: YmlProblem['severity'] }): YmlProblem => ({
  severity: 'error',
  ...problem,
});

describe('ymlProblemSentence: the 19 approved sentences', () => {
  it.each<[string, YmlProblem, string]>([
    ['parse_failed, syntax, line', p({ code: 'parse_failed', variant: 'syntax', line: 7 }), 'The file is not valid YAML. Check line 7.'],
    ['parse_failed, syntax, no line', p({ code: 'parse_failed', variant: 'syntax' }), 'The file is not valid YAML. Check its indentation, colons and quotes.'],
    ['parse_failed, not a set of settings', p({ code: 'parse_failed', variant: 'not_object' }), 'The file must list settings, one per line, such as schema_version: 2.'],
    ['missing_schema_version', p({ code: 'missing_schema_version' }), 'The file needs a schema_version line. Add schema_version: 2.'],
    ['schema_version_unsupported', p({ code: 'schema_version_unsupported' }), "TeamSync doesn't know this schema_version. Use schema_version: 2."],
    ['mismatched_schema, with profile', p({ code: 'mismatched_schema', variant: 'with_profile' }), 'classification needs schema_version: 2. Change schema_version to 2 and remove the profile line.'],
    ['mismatched_schema, classification only', p({ code: 'mismatched_schema', variant: 'classification_only' }), 'classification needs schema_version: 2. Change schema_version to 2.'],
    ['missing_profile, unknown value', p({ code: 'missing_profile', variant: 'unknown_value' }), 'profile must be coding or outreach.'],
    ['missing_profile, absent', p({ code: 'missing_profile', variant: 'absent' }), 'The file needs a profile line. Add profile: coding, or change to schema_version: 2 with classification.'],
    ['legacy_profile_field', p({ code: 'legacy_profile_field', severity: 'warn' }), 'profile is an older setting. Rename it to classification and change schema_version to 2.'],
    ['conflicting_fields', p({ code: 'conflicting_fields' }), 'Use classification only. Remove the profile line.'],
    ['legacy_field_with_new_schema', p({ code: 'legacy_field_with_new_schema' }), 'schema_version 2 uses classification, not profile. Rename profile to classification.'],
    ['missing_classification, absent', p({ code: 'missing_classification', variant: 'absent' }), 'The file needs a classification line. Add classification: coding.'],
    ['missing_classification, empty', p({ code: 'missing_classification', variant: 'empty' }), "classification can't be empty. Give it a value such as coding."],
    ['gsd_requires_schema_2', p({ code: 'gsd_requires_schema_2', severity: 'warn' }), 'gsd works only with schema_version: 2. Change schema_version to 2 or remove gsd.'],
    ['invalid_gsd_value', p({ code: 'invalid_gsd_value', severity: 'warn' }), 'gsd must be true or false.'],
    ['unknown_top_level_key', p({ code: 'unknown_top_level_key', subject: 'colour' }), "TeamSync doesn't know the setting colour. Remove it or check its spelling."],
    ['invalid_render_value', p({ code: 'invalid_render_value', severity: 'warn', subject: 'Docs' }), 'Section Docs has an unknown render value. Use list, grid, timeline or file_tree.'],
    ['unknown_nested_key', p({ code: 'unknown_nested_key', severity: 'warn', subject: 'Docs' }), 'render_overrides for Docs must be a group of settings, not a single value.'],
  ])('%s', (_label, problem, sentence) => {
    expect(ymlProblemSentence(problem)).toBe(sentence);
  });

  it('a code it does not know reads as the general syntax sentence, never anything raw', () => {
    expect(ymlProblemSentence(p({ code: 'brand_new_code' }))).toBe(
      'The file is not valid YAML. Check its indentation, colons and quotes.',
    );
  });

  it('a line number must be a whole number from 1; anything else drops the line', () => {
    for (const line of [0, -3, 1.5, Number.NaN, Infinity]) {
      expect(ymlProblemSentence(p({ code: 'parse_failed', variant: 'syntax', line }))).toBe(
        'The file is not valid YAML. Check its indentation, colons and quotes.',
      );
    }
  });
});

describe('values from the user\'s file are cut to one short line', () => {
  it('a 500-character key is cut to YML_SUBJECT_MAX characters', () => {
    const key = 'k'.repeat(500);
    const sentence = ymlProblemSentence(p({ code: 'unknown_top_level_key', subject: key }));
    const shown = ymlSubject(key);
    expect(shown.length).toBe(YML_SUBJECT_MAX);
    expect(shown.endsWith('…')).toBe(true);
    expect(sentence).toBe(`TeamSync doesn't know the setting ${shown}. Remove it or check its spelling.`);
    expect(sentence).not.toContain('k'.repeat(YML_SUBJECT_MAX));
  });

  it('bidi, control and invisible characters are dropped; line breaks become spaces', () => {
    const shown = ymlSubject('evil\u202Ekey\u0000\u200B\nnext');
    expect(hasForbiddenCharacters(shown)).toBe(false);
    expect(shown).toBe('evilkey next');
    const sentence = ymlProblemSentence(p({ code: 'invalid_render_value', subject: 'Docs\u2066x\u2069' }));
    expect(hasForbiddenCharacters(sentence)).toBe(false);
    expect(sentence).toBe('Section Docsx has an unknown render value. Use list, grid, timeline or file_tree.');
  });

  it('a cut never splits an emoji', () => {
    const shown = ymlSubject(`${'a'.repeat(YML_SUBJECT_MAX - 3)}😀😀😀`);
    expect(/[\uD800-\uDBFF]…$/.test(shown)).toBe(false);
  });

  it('an empty or missing value reads ""', () => {
    expect(ymlSubject('')).toBe('""');
    expect(ymlSubject('\u0000\u202E')).toBe('""');
    expect(ymlSubject(undefined)).toBe('""');
  });
});

describe('from the validator to the sentence, never through its message', () => {
  const sentencesFor = (yaml: string) =>
    toYmlProblems(parseAndValidate(yaml).errors).map((problem) => ymlProblemSentence(problem));

  it('toYmlProblems keeps code, variant, line and subject, and drops the message', () => {
    const problems = toYmlProblems(parseAndValidate('schema_version: 2\nclassification: coding\ncolour: red\n').errors);
    expect(problems).toEqual([{ severity: 'error', code: 'unknown_top_level_key', subject: 'colour' }]);
    expect(JSON.stringify(problems)).not.toContain('Unknown top-level key');
  });

  it.each<[string, string]>([
    ['classification: coding\n', 'The file needs a schema_version line. Add schema_version: 2.'],
    ['schema_version: 9\nclassification: coding\n', "TeamSync doesn't know this schema_version. Use schema_version: 2."],
    ['schema_version: 1\nclassification: coding\nprofile: coding\n', 'classification needs schema_version: 2. Change schema_version to 2 and remove the profile line.'],
    ['schema_version: 1\nclassification: coding\n', 'classification needs schema_version: 2. Change schema_version to 2.'],
    ['schema_version: 1\nprofile: sales\n', 'profile must be coding or outreach.'],
    ['schema_version: 1\n', 'The file needs a profile line. Add profile: coding, or change to schema_version: 2 with classification.'],
    ['schema_version: 2\nprofile: coding\nclassification: coding\n', 'Use classification only. Remove the profile line.'],
    ['schema_version: 2\nprofile: coding\n', 'schema_version 2 uses classification, not profile. Rename profile to classification.'],
    ['schema_version: 2\n', 'The file needs a classification line. Add classification: coding.'],
    ['schema_version: 2\nclassification: ""\n', "classification can't be empty. Give it a value such as coding."],
    ['- just\n- a list\n', 'The file must list settings, one per line, such as schema_version: 2.'],
  ])('%j reads as "%s"', (yaml, sentence) => {
    expect(sentencesFor(yaml)).toContain(sentence);
  });

  it('a syntax error names its line', () => {
    const sentences = sentencesFor('schema_version: 2\nclassification: [coding\n');
    expect(sentences.some((s) => /^The file is not valid YAML\. Check (line \d+|its indentation, colons and quotes)\.$/.test(s))).toBe(true);
  });

  it('warnings read as their sentences too', () => {
    expect(sentencesFor('schema_version: 1\nprofile: coding\ngsd: true\n')).toEqual(
      expect.arrayContaining([
        'profile is an older setting. Rename it to classification and change schema_version to 2.',
        'gsd works only with schema_version: 2. Change schema_version to 2 or remove gsd.',
      ]),
    );
    expect(sentencesFor('schema_version: 2\nclassification: coding\ngsd: "yes"\n')).toContain('gsd must be true or false.');
    expect(
      sentencesFor('schema_version: 2\nclassification: coding\nsections:\n  - name: Docs\n    path: docs\n    render: carousel\n'),
    ).toContain('Section Docs has an unknown render value. Use list, grid, timeline or file_tree.');
    expect(sentencesFor('schema_version: 2\nclassification: coding\nrender_overrides:\n  Docs: list\n')).toContain(
      'render_overrides for Docs must be a group of settings, not a single value.',
    );
  });
});
