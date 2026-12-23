import { describe, it, expect } from 'vitest';
import { parseWikilinks, type WikilinkToken } from './parse';

/**
 * Phase 19 (PC-06 WIKI-01) tokenizer tests — Plan 19-01 Task 1.
 *
 * `parseWikilinks` is the single source of `[[...]]` grammar, shared by the
 * 19-02 index builder + the 19-04 remark transformer. Pure regex over raw
 * text (no react-markdown / remark / unist import). Code-fence safety is the
 * REMARK consumer's responsibility (it applies the tokenizer only to `text`
 * AST nodes); the tokenizer itself is intentionally fence-agnostic — see
 * 19-RESEARCH.md Pattern 1.
 */
describe('parseWikilinks', () => {
  it('Test 1: bare link returns one token with correct fields + offsets', () => {
    const text = 'see [[Foo]] here';
    const tokens = parseWikilinks(text);
    expect(tokens).toHaveLength(1);
    const t = tokens[0];
    expect(t.target).toBe('Foo');
    expect(t.alias).toBeNull();
    expect(t.heading).toBeNull();
    expect(t.isEmbed).toBe(false);
    expect(t.raw).toBe('[[Foo]]');
    expect(text.slice(t.start, t.end)).toBe('[[Foo]]');
  });

  it('Test 2: alias is captured', () => {
    const tokens = parseWikilinks('[[Foo|Bar]]');
    expect(tokens).toHaveLength(1);
    expect(tokens[0].target).toBe('Foo');
    expect(tokens[0].alias).toBe('Bar');
  });

  it('Test 3: heading is captured (without leading #)', () => {
    const tokens = parseWikilinks('[[Foo#Section One]]');
    expect(tokens).toHaveLength(1);
    expect(tokens[0].target).toBe('Foo');
    expect(tokens[0].heading).toBe('Section One');
  });

  it('Test 4: alias + heading combined', () => {
    const tokens = parseWikilinks('[[Foo#H|Bar]]');
    expect(tokens).toHaveLength(1);
    expect(tokens[0].target).toBe('Foo');
    expect(tokens[0].heading).toBe('H');
    expect(tokens[0].alias).toBe('Bar');
  });

  it('Test 5: embed (!) sets isEmbed true', () => {
    const tokens = parseWikilinks('![[img.png]]');
    expect(tokens).toHaveLength(1);
    expect(tokens[0].isEmbed).toBe(true);
    expect(tokens[0].target).toBe('img.png');
  });

  it('Test 6: multiple links per line, non-overlapping offsets', () => {
    const text = '[[A]] and [[B]]';
    const tokens = parseWikilinks(text);
    expect(tokens.map((t) => t.target)).toEqual(['A', 'B']);
    // non-overlapping
    expect(tokens[0].end).toBeLessThanOrEqual(tokens[1].start);
    expect(text.slice(tokens[0].start, tokens[0].end)).toBe('[[A]]');
    expect(text.slice(tokens[1].start, tokens[1].end)).toBe('[[B]]');
  });

  it('Test 7: no links → empty array', () => {
    const tokens = parseWikilinks('no links here, [single] and [not a link]');
    expect(tokens).toEqual([]);
  });

  it('Test 8: path-style target preserves slashes', () => {
    const tokens = parseWikilinks('[[docs/foo]]');
    expect(tokens).toHaveLength(1);
    expect(tokens[0].target).toBe('docs/foo');
  });

  it('Test 9: whitespace around target/alias is trimmed', () => {
    const tokens = parseWikilinks('[[  Foo  | Bar ]]');
    expect(tokens).toHaveLength(1);
    expect(tokens[0].target).toBe('Foo');
    expect(tokens[0].alias).toBe('Bar');
  });
});

// Type-only assertion the export exists with the documented shape.
const _shape: WikilinkToken = {
  raw: '[[x]]',
  target: 'x',
  alias: null,
  heading: null,
  isEmbed: false,
  start: 0,
  end: 5,
};
void _shape;

describe('parseWikilinks: bounded work on hostile input (T-19-01)', () => {
  it('stays linear on a long run of [ with no closing ]] (was quadratic)', () => {
    const hostile = '[['.repeat(200_000); // 400k characters
    const started = performance.now();
    expect(parseWikilinks(hostile)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('still finds real links around hostile text', () => {
    const text = `${'['.repeat(10_000)} [[Real Note|alias]] ${'[['.repeat(5_000)} ![[pic.png]]`;
    const tokens = parseWikilinks(text);
    expect(tokens.map((t) => [t.target, t.alias, t.isEmbed])).toEqual([
      ['Real Note', 'alias', false],
      ['pic.png', null, true],
    ]);
  });

  it('does not match a target with [ or a line break, which Obsidian does not allow', () => {
    expect(parseWikilinks('[[a[b]]')).toEqual([]);
    expect(parseWikilinks('[[multi\nline]]')).toEqual([]);
  });
});
