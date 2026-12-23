/**
 * Normalise a string to a URL-safe slug.
 * Lowercases, trims, converts whitespace runs to hyphens,
 * and strips all characters that are not lowercase alphanumeric or hyphens.
 *
 * This is the single source of truth — imported by TagCombobox, lib/tags.ts,
 * and lib/parseMarkdown.ts. Do not duplicate this logic elsewhere.
 */
export function normalizeSlug(input: string): string {
  return input.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
}

export default normalizeSlug;
