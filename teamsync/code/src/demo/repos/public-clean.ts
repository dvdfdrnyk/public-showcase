import type { RepoSnapshot } from './types';

/**
 * What a captured public repo must not carry into the demo (spec R2-1,
 * the 2026-12-18 text-pass review). The capture script applies this before it
 * writes a snapshot; demo-repos.test checks the bundled snapshots against it.
 *
 * - Files that aren't the repo owner's own writing, which the repo's licence
 *   doesn't cover (a third party's full essay, clipped into a notes vault).
 * - Issues that look like spam or tests rather than the project's own work.
 * - Real people's GitHub logins: no demo screen shows an issue's author, and
 *   the public issues have no assignees, so every author becomes GitHub's own
 *   placeholder for a removed account, and assignees are dropped.
 */
export const PUBLIC_EXCLUDED_FILES: Readonly<Record<string, readonly string[]>> = {
  // Kevin Kelly's essay, clipped in full (the repo's MIT licence is Steph Ango's).
  'kepano/kepano-obsidian': ['Clippings/68 Bits of Unsolicited Advice.md'],
};

export const PUBLIC_EXCLUDED_ISSUES: Readonly<Record<string, readonly number[]>> = {
  // A spam-looking issue (#3582) and a permissions test (#3572, "__perm_probe__").
  'pmndrs/zustand': [3582, 3572],
};

export const PUBLIC_AUTHOR_PLACEHOLDER = 'ghost';

/** `snapshot` without the excluded files and issues, and with no real logins. */
export function cleanPublicSnapshot(snapshot: RepoSnapshot): RepoSnapshot {
  const repo = `${snapshot.owner}/${snapshot.name}`;
  const files = new Set(PUBLIC_EXCLUDED_FILES[repo] ?? []);
  const issues = new Set(PUBLIC_EXCLUDED_ISSUES[repo] ?? []);
  return {
    ...snapshot,
    files: snapshot.files.filter((f) => !files.has(f.path)),
    issues: snapshot.issues
      .filter((i) => !issues.has(i.number))
      .map((i) => ({
        ...i,
        user: PUBLIC_AUTHOR_PLACEHOLDER,
        assignees: [],
        comments: i.comments.map((c) => ({ ...c, user: PUBLIC_AUTHOR_PLACEHOLDER })),
      })),
  };
}
