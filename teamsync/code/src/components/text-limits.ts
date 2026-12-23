/**
 * maxLength for values a field gets from code (an import, a mention picked
 * from a list, a markdown shortcut): the browser applies maxLength only to
 * what is typed or pasted, so these helpers hold the rest to the same limit.
 * Lengths are in UTF-16 units, as maxLength and the server count them.
 */

/** `text` cut to at most `max` characters, never between the halves of a surrogate pair. */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  const end = /[\uD800-\uDBFF]/.test(text[max - 1]) ? max - 1 : max;
  return text.slice(0, end);
}

/**
 * A byte limit as a sentence states it, in the decimal units BYTES is
 * written in: 1,000,000 bytes is "1 MB", 256,000 is "256 KB". The number is
 * always the constant's own (David: every number a sentence states is exactly
 * the server's limit).
 */
export function megabytes(bytes: number): string {
  return `${(bytes / 1_000_000).toLocaleString('en-US')} MB`;
}

export function kilobytes(bytes: number): string {
  return `${(bytes / 1_000).toLocaleString('en-US')} KB`;
}

/**
 * The value to keep when code would change a field from `prev` to `next`:
 * `next`, unless it grows the field past `max` (then `prev`, as maxLength
 * refuses a keystroke that would not fit). A change that shortens the field,
 * or keeps it within `max`, always goes through.
 */
export function withinLimit(next: string, prev: string, max: number): string {
  return next.length > max && next.length > prev.length ? prev : next;
}
