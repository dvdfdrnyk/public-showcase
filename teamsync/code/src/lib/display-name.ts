/**
 * Member display names: one normal form, and one comparison key (N6).
 *
 * `normalizeDisplayName` is what every write of a member's name goes through
 * (the accounts PATCH, GitHub sign-up). `displayNameKey` is what two names are
 * compared by: name uniqueness (lib/account-names.ts) and @mentions
 * (lib/mention-match.ts, lib/mentions.ts) use the same key, so `@ＤＡＶＩＤ`
 * (fullwidth) or `@david` reaches the member named "David".
 *
 * Known limit: there is no confusables table (Unicode TR39). NFKC folds
 * width and compatibility forms and the key folds case, but look-alikes from
 * different scripts stay distinct: Latin "a" and Cyrillic "а" give different
 * keys, so "Dаvid" (Cyrillic а) is not refused as a copy of "David".
 * Likewise `toLowerCase` is not full case folding ("ß" and "ss" differ).
 *
 * No server imports: the Settings page imports the texts below.
 */

import { TEXT, tooLongMessage } from '@/lib/limits';

/** Longest stored name, counted after normalizing (UTF-16 code units, as before). */
export const MAX_DISPLAY_NAME_LENGTH = TEXT.displayName;

/**
 * Raw input longer than this is refused before any work is done on it. Well
 * above anything that could normalize down to MAX_DISPLAY_NAME_LENGTH in
 * practice (a name padded with a hundred or so spaces still gets through).
 */
const MAX_RAW_LENGTH = TEXT.displayNameRaw;

/**
 * Refused anywhere in a name, after NFKC and whitespace collapsing:
 *   - \p{Cc} controls (NUL, ESC, DEL, C1 controls, …). Tab, newline and the
 *     other White_Space controls never get here: they are whitespace, so they
 *     collapse to one space first.
 *   - \p{Cf} format characters: bidi embeddings and overrides U+202A–U+202E,
 *     isolates U+2066–U+2069, LRM/RLM, zero-width space/joiners
 *     U+200B–U+200D, word joiner U+2060, BOM U+FEFF, soft hyphen, tag
 *     characters, and the rest of the category. (This also refuses the ZWJ in
 *     emoji sequences like 👨‍👩‍👧 and the ZWNJ some Persian and Indic
 *     spellings use: the price of refusing invisible characters by category.)
 *   - \p{Cs} lone surrogates (a pair is one code point and never matches).
 *   - A few letters and marks that draw nothing but are not \p{Cf}: the
 *     Hangul fillers U+115F, U+1160, U+3164, U+FFA0 (NFKC maps the last two
 *     to U+1160), the braille blank U+2800, and the combining grapheme
 *     joiner U+034F. A name made of these looks blank.
 */
const REFUSED = /[\p{Cc}\p{Cf}\p{Cs}\u115F\u1160\u3164\uFFA0\u2800\u034F]/u;

/** Every Unicode White_Space character (not U+200B or U+FEFF, which are \p{Cf}). */
const WHITESPACE_RUN = /\p{White_Space}+/gu;
const EDGE_SPACES = /^ +| +$/g;

export type DisplayNameRefusal = 'not_a_string' | 'empty' | 'too_long' | 'invisible_characters';

export type DisplayNameResult = { ok: true; name: string } | { ok: false; reason: DisplayNameRefusal };

/**
 * The stored form of a display name: NFKC, whitespace runs collapsed to one
 * space, trimmed; at most MAX_DISPLAY_NAME_LENGTH characters after all that.
 * Refused (with the reason, so a route can answer 400) if it is not a string,
 * is empty, is too long, or holds a control, format or invisible character
 * (see REFUSED above).
 */
export function normalizeDisplayName(raw: unknown): DisplayNameResult {
  if (typeof raw !== 'string') return { ok: false, reason: 'not_a_string' };
  if (raw.length > MAX_RAW_LENGTH) return { ok: false, reason: 'too_long' };
  // Lone surrogates first: nothing after this should have to reason about them.
  if (/\p{Cs}/u.test(raw)) return { ok: false, reason: 'invisible_characters' };
  // Collapse before checking, and check before trimming: String#trim would
  // quietly drop a BOM at either end, which must be refused instead.
  const collapsed = raw.normalize('NFKC').replace(WHITESPACE_RUN, ' ');
  if (REFUSED.test(collapsed)) return { ok: false, reason: 'invisible_characters' };
  const name = collapsed.replace(EDGE_SPACES, '');
  if (!name) return { ok: false, reason: 'empty' };
  if (name.length > MAX_DISPLAY_NAME_LENGTH) return { ok: false, reason: 'too_long' };
  return { ok: true, name };
}

/**
 * The comparison half of the key: NFKC, lower-cased, NFKC again (lower-casing
 * can produce a character NFKC would rewrite). No trimming or whitespace
 * changes, so lib/mention-match.ts can fold a slice of message text with it.
 */
export function foldDisplayName(text: string): string {
  return text.normalize('NFKC').toLowerCase().normalize('NFKC');
}

/**
 * The key two display names are compared by: the stored form, lower-cased,
 * then NFKC again. A name that was stored before normalizing existed (extra
 * spaces, fullwidth letters) gets the same key as its normalized form. Never
 * throws; a name normalizing would refuse still gets a key.
 */
export function displayNameKey(name: string): string {
  const stored = name.normalize('NFKC').replace(WHITESPACE_RUN, ' ').replace(EDGE_SPACES, '');
  return foldDisplayName(stored);
}

// ── Texts ────────────────────────────────────────────────────────────────────

/** Machine codes the accounts PATCH answers with (`{ error, message }`). */
export const NAME_TAKEN_ERROR = 'name_taken';
export const NAME_INVISIBLE_CHARACTERS_ERROR = 'name_invisible_characters';
export const NAME_TOO_LONG_ERROR = 'name_too_long';

/** The name was longer than MAX_DISPLAY_NAME_LENGTH (the shared limit wording, lib/limits.ts). */
export const NAME_TOO_LONG_TEXT = tooLongMessage('Name', MAX_DISPLAY_NAME_LENGTH);

// Approved by David (2026-12-20, N6): a profile save, or a team admin's
// rename of a member, chose a name another active member already has (same key).
// The 409 body's `message` and the Settings toast.
export const NAME_TAKEN_TEXT = 'Another member already uses this name.';

// Approved by David (2026-12-20, N6): the name held a control,
// bidi, zero-width or other invisible character (REFUSED above). The 400
// body's `message` and the Settings toast.
export const NAME_INVISIBLE_CHARACTERS_TEXT = 'Names cannot contain control or invisible formatting characters.';

/** The sentence for a name refusal's machine code, or null for any other code. */
export function displayNameErrorText(code: unknown): string | null {
  if (code === NAME_TAKEN_ERROR) return NAME_TAKEN_TEXT;
  if (code === NAME_INVISIBLE_CHARACTERS_ERROR) return NAME_INVISIBLE_CHARACTERS_TEXT;
  if (code === NAME_TOO_LONG_ERROR) return NAME_TOO_LONG_TEXT;
  return null;
}

/**
 * `name` cut to at most `max` characters (never splitting a surrogate pair),
 * with no space left at the end. For names the app makes up itself (a GitHub
 * sign-up, a suffixed name on reactivation), which must never be refused.
 */
export function cutDisplayName(name: string, max: number = MAX_DISPLAY_NAME_LENGTH): string {
  if (name.length <= max) return name;
  return name
    .slice(0, max)
    .replace(/[\uD800-\uDBFF]$/, '')
    .replace(EDGE_SPACES, '');
}
