import { describe, expect, it } from 'vitest';
import {
  BYTES,
  COUNT,
  DATE_MAX,
  DATE_MIN,
  RANGE,
  TEXT,
  hasForbiddenCharacters,
  isObjectIdHex,
  isRealDate,
  isTimestampInRange,
  parseWholeNumber,
  tooLongMessage,
  tooManyMessage,
  utf8Bytes,
} from './limits';
import { formatAccessCodeInput, normalizeAccessCode } from './access-code';
import {
  MAX_IMAGES_PER_REPLY,
  MAX_IMAGE_SIZE_BYTES,
  MAX_LONG_TEXT_CHARS,
  MAX_REPLY_BODY_CHARS,
  MAX_SYNOPSIS_CHARS,
  MAX_TAG_LABEL_CHARS,
} from './upload-constants';

describe('the limits respect the live data (2026-12-20 backup)', () => {
  it('is never below the longest stored value', () => {
    expect(TEXT.projectBody).toBeGreaterThanOrEqual(1_792);
    expect(TEXT.projectDescription).toBeGreaterThanOrEqual(945);
    expect(TEXT.todoText).toBeGreaterThanOrEqual(155);
    expect(TEXT.avatarUrl).toBeGreaterThanOrEqual(53);
    expect(COUNT.trackedPaths).toBeGreaterThanOrEqual(11);
    expect(COUNT.todosTopLevel).toBeGreaterThanOrEqual(8);
    expect(COUNT.todosNested).toBeGreaterThanOrEqual(7);
  });

  it('keeps the old names pointing at the same values', () => {
    expect(MAX_LONG_TEXT_CHARS).toBe(TEXT.projectBody);
    expect(MAX_REPLY_BODY_CHARS).toBe(TEXT.replyBody);
    expect(MAX_SYNOPSIS_CHARS).toBe(TEXT.synopsis);
    expect(MAX_TAG_LABEL_CHARS).toBe(TEXT.tagLabel);
    expect(MAX_IMAGES_PER_REPLY).toBe(COUNT.imagesPerReply);
    expect(MAX_IMAGE_SIZE_BYTES).toBe(BYTES.image);
  });

  it('keeps a tag slug no longer than its label, and the typed code at XXXX-XXXX', () => {
    expect(TEXT.tagSlug).toBeLessThanOrEqual(TEXT.tagLabel);
    expect(TEXT.accessCode).toBe('XXXX-XXXX'.length);
    expect(TEXT.accessCodeRaw).toBeGreaterThan(TEXT.accessCode);
  });
});

describe('hasForbiddenCharacters', () => {
  it('passes ordinary text in any script, emoji sequences included', () => {
    for (const ok of ['Onboarding Redesign', 'Café — ünïcödé', '漢字のタイトル', 'שלום', '👩‍💻 Team', 'a\u200cb']) {
      expect(hasForbiddenCharacters(ok)).toBe(false);
    }
  });

  it('refuses controls, line breaks, direction overrides and invisible characters', () => {
    for (const bad of ['a\nb', 'a\tb', 'a\u0000b', 'a\u007fb', 'a\u0085b', 'abc\u202Egpj.exe', 'a\u2066b', 'a\u200Eb', 'a\u200Bb', 'a\u2028b', '\uFEFFa', 'a\u2060b']) {
      expect(hasForbiddenCharacters(bad)).toBe(true);
    }
  });
});

describe('dates', () => {
  it('accepts real calendar dates from 2000 to 2100', () => {
    for (const ok of [DATE_MIN, DATE_MAX, '2024-02-29', '2026-12-21']) expect(isRealDate(ok)).toBe(true);
  });

  it('refuses impossible dates, other shapes and years out of range', () => {
    for (const bad of ['2026-02-31', '2026-13-01', '2026-00-10', '2025-02-29', '0001-01-01', '1999-12-31', '2101-01-01', '20260-01-01', '2026-1-1', ' 2026-01-01', 20260101, null]) {
      expect(isRealDate(bad)).toBe(false);
    }
  });

  it('accepts ISO timestamps within the years, and nothing else', () => {
    expect(isTimestampInRange(new Date(Date.UTC(2026, 11, 21)).toISOString())).toBe(true);
    expect(isTimestampInRange('2026-12-21')).toBe(true);
    expect(isTimestampInRange('2026-12-21T10:00:00+02:00')).toBe(true);
    for (const bad of ['1970-01-01T00:00:00.000Z', '2200-01-01T00:00:00Z', '2026-02-31T00:00:00Z', '2026-02-30', 'Dec 21 2026', '2026-12-21T99:00:00Z', 'x'.repeat(41), 5]) {
      expect(isTimestampInRange(bad)).toBe(false);
    }
  });
});

describe('ids and numbers', () => {
  it('takes only the 24-hex form of an id', () => {
    expect(isObjectIdHex('0123456789abcdefABCDEF01')).toBe(true);
    for (const bad of ['0123456789abcdef0123456', 'twelve chars', 'g123456789abcdef01234567', 42]) expect(isObjectIdHex(bad)).toBe(false);
  });

  it('reads plain whole numbers in range and refuses every other spelling', () => {
    expect(parseWholeNumber('1', RANGE.page)).toBe(1);
    expect(parseWholeNumber('1000', RANGE.page)).toBe(1000);
    for (const bad of ['0', '1001', '1e3', '0x10', ' 12', '12.0', '2.5', 'Infinity', '-1', '', null]) {
      expect(parseWholeNumber(bad, RANGE.page)).toBeNull();
    }
    expect(parseWholeNumber('2147483647', RANGE.issueNumber)).toBe(2_147_483_647);
    expect(parseWholeNumber('2147483648', RANGE.issueNumber)).toBeNull();
  });

  it('counts UTF-8 bytes', () => {
    expect(utf8Bytes('abc')).toBe(3);
    expect(utf8Bytes('漢')).toBe(3);
    expect(utf8Bytes('👩')).toBe(4);
  });
});

describe('wording', () => {
  it('uses the project form\'s existing templates', () => {
    expect(tooLongMessage('Title', TEXT.projectTitle)).toBe('Title must be 120 characters or fewer.');
    expect(tooLongMessage('Body', TEXT.projectBody)).toBe('Body must be 20,000 characters or fewer.');
    expect(tooManyMessage('A project', COUNT.tagsPerProject, 'tags')).toBe('A project can have at most 20 tags.');
  });
});

describe('the access code field', () => {
  it('formats what is typed or pasted as XXXX-XXXX, never longer than 9', () => {
    expect(formatAccessCodeInput(' abcd efgh')).toBe('ABCD-EFGH');
    expect(formatAccessCodeInput('abcd-efgh')).toBe('ABCD-EFGH');
    expect(formatAccessCodeInput('ABCD')).toBe('ABCD');
    expect(formatAccessCodeInput('ABCD-')).toBe('ABCD');
    expect(formatAccessCodeInput('abcde')).toBe('ABCD-E');
    expect(formatAccessCodeInput('  ab\tcd\u00a0ef-gh  ijkl')).toBe('ABCD-EFGH');
    expect(formatAccessCodeInput('x'.repeat(500)).length).toBe(TEXT.accessCode);
    // Letters outside the alphabet stay, so the server can say the code is wrong.
    expect(formatAccessCodeInput('o0i1-abcd')).toBe('O0I1-ABCD');
  });

  it('agrees with the server on every formatted code', () => {
    expect(normalizeAccessCode(formatAccessCodeInput(' abcd efgh '))).toBe('ABCD-EFGH');
  });

  it('server: takes at most 16 raw characters, ASCII only, before any other work', () => {
    expect(normalizeAccessCode('  ABCD - EFGH  ')).toBe('ABCD-EFGH');
    expect(normalizeAccessCode(' '.repeat(8) + 'ABCDEFGH ')).toBeNull();
    // Letters that only upper-case into the alphabet, and other spaces, are refused.
    for (const bad of ['ſſſſ-ſſſſ', 'ﬀﬀﬀﬀ', 'ABCD\u00a0EFGH', 'ABCD\tEFGH', 'ABCD_EFGH']) expect(normalizeAccessCode(bad)).toBeNull();
  });
});
