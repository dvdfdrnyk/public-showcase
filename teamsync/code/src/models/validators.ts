/**
 * Schema validators shared by the models. The values come from lib/limits.ts,
 * so a schema holds the same limit as the route and the browser.
 *
 * Update validators run on every update (lib/db.ts sets `runValidators`), but
 * only on the paths an update names: an array validator sees the whole array
 * on create, on save and on a `$set` of the array, and only the pushed items
 * on a `$push` or `$addToSet`. So the routes cap an array's growth in their
 * update filters (`{ 'replies.499': { $exists: false } }`); these validators
 * are the backstop for everything else.
 *
 * Every validator here is synchronous: the demo seed checks its documents with
 * validateSync(), which skips asynchronous ones. None reads `this` (in an
 * update validator it is the query, not the document).
 */

/**
 * GitHub's and git's own limits, which lib/limits.ts has no values for: a
 * login or organization (a repository owner), a repository name
 * (lib/github/repo-name.ts checks both), and a ref such as a branch name.
 */
export const GITHUB_LIMITS = { login: 39, repoName: 100, ref: 255 } as const;

/** An array path holds at most `max` items. */
export function maxItems(max: number) {
  return {
    validator: (value: unknown) => !Array.isArray(value) || value.length <= max,
    message: `{PATH} can hold at most ${max.toLocaleString('en-US')} items.`,
  };
}

/** A whole number (with `min`/`max` on the path for the range). */
export const wholeNumber = {
  validator: (value: unknown) => value === null || value === undefined || Number.isInteger(value),
  message: '{PATH} must be a whole number.',
};

/**
 * `text` cut to at most `max` UTF-16 units (what `maxlength` counts), never
 * splitting a surrogate pair. For log rows, which must never be lost to a
 * validator: the audit log (lib/audit.ts) and the request log.
 */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  const code = text.charCodeAt(max - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

/** A setter that cuts a string to `max` (clipText); anything else passes through. */
export function clipTo(max: number) {
  return (value: unknown) => (typeof value === 'string' ? clipText(value, max) : value);
}

/**
 * A string path that may be empty: `required` refuses '', so a path whose
 * empty value is real data (the repository root's path) uses this instead. It
 * refuses null; an absent value is the upsert filter's to supply.
 */
export const presentString = {
  validator: (value: unknown) => typeof value === 'string',
  message: '{PATH} must be a string.',
};
