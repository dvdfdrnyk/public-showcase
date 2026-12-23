/**
 * Finds @mentions of known account names in a text.
 *
 * The reply composer inserts `@<account name> `, and names can contain spaces
 * ("Dana Smith"), so a mention can't be cut at the first whitespace. At each
 * `@` that starts a mention (start of text, or after a non-word character, so
 * `jo@example.com` is not one) the known names are tried longest first, and a
 * name only counts if it isn't followed by a letter, digit or combining mark
 * (`@Dana` doesn't match inside `@Danaë`). No regex is built from user text.
 *
 * Names are compared by key (N6, lib/display-name.ts): NFKC and case are
 * folded on both sides, so `@ＤＡＶＩＤ` (fullwidth), `@david` and `@DAVID` all
 * find "David", and a fullwidth `＠` starts a mention like `@` does.
 */
import { foldDisplayName } from '@/lib/display-name';

export interface MentionMatch {
  /** Index of the `@`. */
  start: number;
  /** Index just past the name, in the original text. */
  end: number;
  /** The known name as stored on the account. */
  name: string;
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;
/** What may not follow a name: a letter, digit, underscore or combining mark. */
const NAME_CONTINUES = /^[\p{L}\p{N}\p{M}_]/u;
const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

export function findMentions(text: string, names: readonly string[]): MentionMatch[] {
  // One name per key. The text may spell a name differently from how it is
  // stored (width, case), so the slice after each `@` is folded the same way
  // and looked up by key; `end` stays an index into the original text.
  const byKey = new Map<string, string>();
  for (const name of names) {
    if (typeof name !== 'string' || !name.trim()) continue;
    const key = foldDisplayName(name);
    if (!byKey.has(key)) byKey.set(key, name);
  }
  if (byKey.size === 0) return [];
  let maxKeyLength = 0;
  for (const key of byKey.keys()) maxKeyLength = Math.max(maxKeyLength, key.length);
  // NFKC can turn several characters into one (a letter and its combining
  // marks), so a slice may be longer than the key it folds to; never by this much.
  const maxSliceLength = maxKeyLength * 4 + 16;

  const out: MentionMatch[] = [];
  // `@`, and the fullwidth `＠` (U+FF20) that NFKC folds to it.
  const atSign = /[@\uFF20]/g;
  let found: RegExpExecArray | null;
  while ((found = atSign.exec(text)) !== null) {
    const at = found.index;
    if (at > 0 && WORD_CHAR.test(text[at - 1])) continue;
    // The longest name wins: a folded slice only grows as it lengthens, so the
    // last slice that is a whole name is the longest name here.
    let matched: MentionMatch | null = null;
    const last = Math.min(text.length, at + 1 + maxSliceLength);
    for (let end = at + 2; end <= last; end++) {
      // Never cut a surrogate pair in half.
      if (end < text.length && isLowSurrogate(text.charCodeAt(end)) && isHighSurrogate(text.charCodeAt(end - 1))) continue;
      const key = foldDisplayName(text.slice(at + 1, end));
      if (key.length > maxKeyLength) break;
      const name = byKey.get(key);
      if (name !== undefined && !NAME_CONTINUES.test(text.slice(end, end + 2))) {
        matched = { start: at, end, name };
      }
    }
    if (matched) {
      out.push(matched);
      atSign.lastIndex = matched.end;
    }
  }
  return out;
}
