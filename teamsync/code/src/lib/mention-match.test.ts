/**
 * findMentions: longest known name first, compared by name key (N6), with
 * indexes into the original text (the renderer slices the text with them).
 */
import { describe, it, expect } from 'vitest';
import { findMentions } from './mention-match';

describe('findMentions', () => {
  it('finds a fullwidth mention by key, returns the stored name, and indexes the original text', () => {
    const text = 'hi @ＤＡＶＩＤ, see this';
    const [m, ...rest] = findMentions(text, ['David', 'Dana Smith']);
    expect(rest).toEqual([]);
    expect(m).toEqual({ start: 3, end: 9, name: 'David' });
    expect(text.slice(m.start, m.end)).toBe('@ＤＡＶＩＤ');
  });

  it('finds a differently-cased mention, and one after a fullwidth at sign', () => {
    expect(findMentions('@dAVID', ['David'])).toEqual([{ start: 0, end: 6, name: 'David' }]);
    expect(findMentions('x ＠David', ['David'])).toEqual([{ start: 2, end: 8, name: 'David' }]);
  });

  it('keeps the longest name first, and a name must not run on into a letter, digit or mark', () => {
    expect(findMentions('@Dana Smith hi', ['Dana', 'Dana Smith']).map((m) => m.name)).toEqual(['Dana Smith']);
    expect(findMentions('@Dana Smithers', ['Dana', 'Dana Smith']).map((m) => m.name)).toEqual(['Dana']);
    expect(findMentions('@Danaë', ['Dana'])).toEqual([]);
    expect(findMentions('@Dana\u0308', ['Dana'])).toEqual([]); // ä, decomposed
    expect(findMentions('@Dana2', ['Dana'])).toEqual([]);
  });

  it('matches a decomposed spelling of a composed name, with end past the marks', () => {
    const text = '@Rene\u0301!';
    expect(findMentions(text, ['René'])).toEqual([{ start: 0, end: 6, name: 'René' }]);
  });

  it('is not a mention inside a word, and nothing matches with no names', () => {
    expect(findMentions('jo@david.example', ['David'])).toEqual([]);
    expect(findMentions('@David', [])).toEqual([]);
    expect(findMentions('@ and @', ['David'])).toEqual([]);
  });
});
