import { isValidGitHubOwner, isValidGitHubRepoName } from './repo-name';

/**
 * GitHub repo URL parser — shared between the migrate wizard (Phase 10) and
 * the new import flow (Phase 16 Plan 16-02).
 *
 * Per CONTEXT D-02 (Phase 16): full GitHub URLs only. Bare `owner/repo` is
 * intentionally rejected — minimizes ambiguity with future GitHub Enterprise
 * support, matches the migrate-wizard regex, and short-circuits SSRF concerns
 * (the regex enforces github.com host before any Octokit call).
 *
 * Provenance: extracted verbatim from `code/src/components/MigrateRepoWizard.tsx`
 * lines 94-102 (the inline `const GITHUB_URL_RE` + `parseRepoUrl` function).
 * The migrate wizard now imports from this module — single source of truth
 * (Plan 16-02 Task 1 acceptance criterion: no local regex definitions remain).
 *
 * Regex breakdown:
 *   - `^https?://` — http or https scheme required.
 *   - `github\.com/` — only github.com host (T-16-07 SSRF mitigation per
 *     16-PLAN threat model).
 *   - `([\w.-]+)` — owner: word chars + dot + hyphen (matches GitHub username
 *     and org slug rules).
 *   - `([\w.-]+?)` — repo name: same charset, non-greedy so the `.git` suffix
 *     can match the optional group below.
 *   - `(?:\.git)?` — optional `.git` suffix (some users paste clone URLs).
 *   - `/?$` — optional trailing slash.
 */

export const GITHUB_URL_RE =
  /^https?:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/;

/**
 * Parses a full GitHub URL into `{ owner, name }`.
 *
 * @param url — User-supplied URL string. Whitespace-trimmed before matching.
 * @returns `{ owner, name }` on success, `null` on any non-matching input
 *   (bare `owner/repo`, ssh URLs, non-github hosts, empty strings, gibberish).
 */
export function parseRepoUrl(
  url: string,
): { owner: string; name: string } | null {
  if (typeof url !== 'string') return null;
  const match = GITHUB_URL_RE.exec(url.trim());
  if (!match) return null;
  // `.` and `..` pass the character class but would become dot segments in a
  // GitHub REST path (lib/github/repo-name.ts).
  if (!isValidGitHubOwner(match[1]) || !isValidGitHubRepoName(match[2])) return null;
  return { owner: match[1], name: match[2] };
}
