/**
 * N6: one normal form for member display names, and one comparison key.
 */
import { describe, it, expect } from 'vitest';
import {
  MAX_DISPLAY_NAME_LENGTH,
  NAME_INVISIBLE_CHARACTERS_TEXT,
  NAME_TAKEN_TEXT,
  NAME_TOO_LONG_TEXT,
  cutDisplayName,
  displayNameErrorText,
  displayNameKey,
  foldDisplayName,
  normalizeDisplayName,
} from './display-name';
import { TEXT } from './limits';

const stored = (raw: unknown) => {
  const result = normalizeDisplayName(raw);
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result.name;
};
const reason = (raw: unknown) => {
  const result = normalizeDisplayName(raw);
  return result.ok ? null : result.reason;
};

describe('normalizeDisplayName', () => {
  it('applies NFKC: fullwidth letters become ASCII, compatibility forms fold', () => {
    expect(stored('ＤＡＶＩＤ')).toBe('DAVID');
    expect(stored('Ｊａｎｅ　Ｄｏｅ')).toBe('Jane Doe'); // with an ideographic space
    expect(stored('ﬁona')).toBe('fiona'); // the "fi" ligature
    expect(stored('Rene\u0301')).toBe('René'); // composed
  });

  it('trims, and collapses every whitespace run to one space', () => {
    expect(stored('  Dana   Smith  ')).toBe('Dana Smith');
    expect(stored('Dana\u00A0\u2003Smith')).toBe('Dana Smith');
    // Tab and newline are whitespace: collapsed, not refused as controls.
    expect(stored('Dana\t\nSmith')).toBe('Dana Smith');
    expect(stored('Dana\u2028Smith')).toBe('Dana Smith');
  });

  it('refuses a bidi override or isolate', () => {
    expect(reason('Dana\u202Eevil')).toBe('invisible_characters');
    for (const ch of ['\u202A', '\u202B', '\u202C', '\u202D', '\u2066', '\u2067', '\u2068', '\u2069', '\u200E', '\u200F']) {
      expect(reason(`Dana${ch}`), ch.codePointAt(0)!.toString(16)).toBe('invisible_characters');
    }
  });

  it('refuses zero-width characters', () => {
    expect(reason('Da\u200Bna')).toBe('invisible_characters'); // zero-width space
    expect(reason('Da\u200Cna')).toBe('invisible_characters'); // ZWNJ
    expect(reason('Da\u200Dna')).toBe('invisible_characters'); // ZWJ
    expect(reason('Da\u2060na')).toBe('invisible_characters'); // word joiner
    // A name of nothing but zero-width spaces is refused, not stored as blank.
    expect(reason('\u200B\u200B')).toBe('invisible_characters');
  });

  it('refuses a BOM anywhere, including at either end where trim() would drop it', () => {
    expect(reason('\uFEFFDana')).toBe('invisible_characters');
    expect(reason('Dana\uFEFF')).toBe('invisible_characters');
    expect(reason('Da\uFEFFna')).toBe('invisible_characters');
  });

  it('refuses a lone surrogate, high or low, but keeps a real pair (an emoji)', () => {
    expect(reason('Dana\uD83D')).toBe('invisible_characters');
    expect(reason('\uDE00Dana')).toBe('invisible_characters');
    expect(stored('Dana \u{1F600}')).toBe('Dana \u{1F600}');
  });

  it('refuses other control characters', () => {
    for (const ch of ['\u0000', '\u0007', '\u001B', '\u007F', '\u0080', '\u009B']) {
      expect(reason(`Da${ch}na`), ch.codePointAt(0)!.toString(16)).toBe('invisible_characters');
    }
  });

  it('refuses invisible fillers that are not format characters', () => {
    for (const ch of ['\u3164', '\uFFA0', '\u115F', '\u1160', '\u2800', '\u034F']) {
      expect(reason(`Dana${ch}`), ch.codePointAt(0)!.toString(16)).toBe('invisible_characters');
    }
  });

  it('counts the 64-character limit (TEXT.displayName) after normalizing', () => {
    expect(MAX_DISPLAY_NAME_LENGTH).toBe(TEXT.displayName);
    expect(MAX_DISPLAY_NAME_LENGTH).toBe(64);
    const atLimit = 'x'.repeat(MAX_DISPLAY_NAME_LENGTH);
    expect(stored(atLimit)).toBe(atLimit);
    expect(reason('x'.repeat(MAX_DISPLAY_NAME_LENGTH + 1))).toBe('too_long');
    // Longer before normalizing, within the limit after: spaces collapse.
    expect(stored(`   ${'x'.repeat(32)}          ${'y'.repeat(31)}   `)).toHaveLength(MAX_DISPLAY_NAME_LENGTH);
    // Within the limit before, over it after: one U+FDFA is 18 characters in NFKC.
    expect('\uFDFA'.repeat(4)).toHaveLength(4);
    expect(reason('\uFDFA'.repeat(4))).toBe('too_long');
  });

  it('refuses raw input over TEXT.displayNameRaw before any work, even if it would collapse', () => {
    const padded = (n: number) => `Dana${' '.repeat(n - 4)}`;
    expect(stored(padded(TEXT.displayNameRaw))).toBe('Dana');
    expect(reason(padded(TEXT.displayNameRaw + 1))).toBe('too_long');
  });

  it('refuses an empty name, a blank one, and anything that is not a string', () => {
    expect(reason('')).toBe('empty');
    expect(reason('   \u3000 ')).toBe('empty');
    expect(reason(null)).toBe('not_a_string');
    expect(reason({ $ne: null })).toBe('not_a_string');
    expect(reason(42)).toBe('not_a_string');
  });
});

describe('displayNameKey', () => {
  it('is the stored form lower-cased and NFKC-normalized again', () => {
    expect(displayNameKey('David')).toBe('david');
    expect(displayNameKey('ＤＡＶＩＤ')).toBe('david');
    expect(displayNameKey('DAVID')).toBe(displayNameKey('david'));
    expect(displayNameKey('Dana Smith')).toBe('dana smith');
  });

  it('gives a name stored before normalizing the key of its normalized form', () => {
    expect(displayNameKey('  Dana   Smith ')).toBe(displayNameKey('Dana Smith'));
    expect(displayNameKey('Ｄａｎａ\u3000Ｓｍｉｔｈ')).toBe('dana smith');
  });

  it('applies NFKC after lower-casing', () => {
    // U+2126 OHM SIGN: NFKC → Ω, lower-cased → ω.
    expect(displayNameKey('\u2126mega')).toBe(displayNameKey('ωmega'));
    expect(foldDisplayName('ＡＢＣ')).toBe('abc');
  });

  it('keeps different names apart (no confusables table: Cyrillic а is not Latin a)', () => {
    expect(displayNameKey('Dana')).not.toBe(displayNameKey('Dan'));
    expect(displayNameKey('D\u0430vid')).not.toBe(displayNameKey('David'));
  });
});

describe('displayNameErrorText', () => {
  it('turns the three name refusals into sentences, and nothing else', () => {
    expect(displayNameErrorText('name_taken')).toBe(NAME_TAKEN_TEXT);
    expect(displayNameErrorText('name_invisible_characters')).toBe(NAME_INVISIBLE_CHARACTERS_TEXT);
    expect(displayNameErrorText('name_too_long')).toBe(NAME_TOO_LONG_TEXT);
    expect(NAME_TOO_LONG_TEXT).toBe('Name must be 64 characters or fewer.');
    expect(displayNameErrorText('Forbidden')).toBeNull();
    expect(displayNameErrorText(undefined)).toBeNull();
  });
});

describe('cutDisplayName', () => {
  it('leaves a name within the limit as it is', () => {
    expect(cutDisplayName('Dana Smith')).toBe('Dana Smith');
    const atLimit = 'x'.repeat(MAX_DISPLAY_NAME_LENGTH);
    expect(cutDisplayName(atLimit)).toBe(atLimit);
  });

  it('cuts a longer one to the limit, never splitting a surrogate pair or ending in a space', () => {
    expect(cutDisplayName('x'.repeat(100))).toHaveLength(MAX_DISPLAY_NAME_LENGTH);
    const emojiAtEdge = `${'x'.repeat(MAX_DISPLAY_NAME_LENGTH - 1)}\u{1F600}`;
    expect(cutDisplayName(emojiAtEdge)).toBe('x'.repeat(MAX_DISPLAY_NAME_LENGTH - 1));
    expect(cutDisplayName(`${'x'.repeat(10)} ${'y'.repeat(10)}`, 11)).toBe('x'.repeat(10));
  });
});
