/**
 * Unit tests for E-06 Phase 1 `lib/warm/project-warmer.ts` — server-side
 * project cache warming.
 *
 * Strategy (mirrors `lib/inbox/issues.test.ts`): mock every lib-gate + data
 * dependency at the module boundary so nothing touches a real DB or GitHub.
 * `withFreshToken` is stubbed to invoke its op with a fake token, so the warm
 * chain (checkRepoAccess → getOrFetchTree → listIssues) runs against spies.
 *
 * Coverage (per the E-06 spec's "tests for selection/dedup/key-match"):
 *   - Project selection: follows OR contributor, skips no-repo, caps + order.
 *   - Dedup guard: cooldown (< 4 min) AND in-flight overlap are no-ops.
 *   - listIssues cache-key match: the warm's listIssues args are byte-identical
 *     to the live INBOX request the browser makes (state=open, per_page=100,
 *     page=1, no assignee/labels) so the per-account InboxCache key matches.
 *   - Warm chain: access populates refreshAccess + is skipped on lost access;
 *     the tree ref matches the page's ref.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type AccessResult = { access: boolean; default_branch: string | null };
type TreeArgs = {
  owner: string;
  name: string;
  ref: string;
  encryptedToken: string;
  account_id: unknown;
};
type ListArgs = {
  owner: string;
  name: string;
  account: unknown;
  state?: string;
  per_page?: number;
  page?: number;
  assignee?: string;
  labels?: string;
};

const {
  mockConnectDB,
  mockGetActivitySortedProjects,
  mockWithFreshToken,
  mockCheckRepoAccess,
  mockGetOrFetchTree,
  mockRefreshAccess,
  mockListIssues,
  mockHasGitHubToken,
} = vi.hoisted(() => ({
  mockConnectDB: vi.fn(async (): Promise<void> => {}),
  mockGetActivitySortedProjects: vi.fn(
    async (_filter: Record<string, unknown>): Promise<unknown[]> => [],
  ),
  mockWithFreshToken: vi.fn(
    async (_account: unknown, op: (token: string) => Promise<unknown>) => op('test-token'),
  ),
  mockCheckRepoAccess: vi.fn(
    async (_token: string, _owner: string, _name: string): Promise<AccessResult> => ({
      access: true,
      default_branch: 'main',
    }),
  ),
  mockGetOrFetchTree: vi.fn(
    async (_args: TreeArgs): Promise<{ sha: string; entries: unknown[] }> => ({
      sha: 'deadbeef',
      entries: [],
    }),
  ),
  mockRefreshAccess: vi.fn(),
  mockListIssues: vi.fn(async (_args: ListArgs): Promise<unknown[]> => []),
  // Tokens are select:false and never ride along on the user object, so the
  // warmer asks lib/github-tokens.ts whether one is stored.
  mockHasGitHubToken: vi.fn(async (_user: unknown): Promise<boolean> => true),
}));

vi.mock('@/lib/db', () => ({ connectDB: mockConnectDB }));
vi.mock('@/lib/projects', () => ({ getActivitySortedProjects: mockGetActivitySortedProjects }));
vi.mock('@/lib/github-app', () => ({
  withFreshToken: mockWithFreshToken,
  checkRepoAccess: mockCheckRepoAccess,
}));
vi.mock('@/lib/encryption', () => ({ encryptToken: vi.fn((s: string) => `enc:${s}`) }));
vi.mock('@/lib/github/cache', () => ({ getOrFetchTree: mockGetOrFetchTree }));
vi.mock('@/lib/github/access-cache', () => ({ refreshAccess: mockRefreshAccess }));
vi.mock('@/lib/inbox/issues', () => ({ listIssues: mockListIssues }));
vi.mock('@/lib/github-tokens', () => ({ hasGitHubToken: mockHasGitHubToken }));

import {
  selectProjectsForWarming,
  resolvePreloadPrefs,
  warmProjectsForUserAsync,
  _resetWarmStateForTests,
  DEFAULT_PRELOAD_PREFS,
  type WarmCandidate,
  type PreloadPrefs,
} from './project-warmer';
import type { AccountDocument } from '@/models/Account';

// Build a full prefs object from the Phase-1 defaults + overrides.
function prefs(overrides: Partial<PreloadPrefs> = {}): PreloadPrefs {
  return { ...DEFAULT_PRELOAD_PREFS, ...overrides };
}

// A user following p1. Whether a token is stored is mockHasGitHubToken's answer
// (true by default, so runWarm doesn't early-return).
function makeUser(overrides: Record<string, unknown> = {}): AccountDocument {
  return {
    _id: 'user-1',
    followed_projects: [{ project_id: 'p1' }],
    ...overrides,
  } as unknown as AccountDocument;
}

function repo(owner: string, name: string, branch = 'main') {
  return { owner, name, default_branch: branch };
}

let logSpy: ReturnType<typeof vi.spyOn>;
let errSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  _resetWarmStateForTests();
  mockConnectDB.mockClear();
  mockGetActivitySortedProjects.mockReset();
  mockGetActivitySortedProjects.mockResolvedValue([]);
  mockWithFreshToken.mockClear();
  mockCheckRepoAccess.mockReset();
  mockCheckRepoAccess.mockResolvedValue({ access: true, default_branch: 'main' });
  mockGetOrFetchTree.mockReset();
  mockGetOrFetchTree.mockResolvedValue({ sha: 'deadbeef', entries: [] });
  mockRefreshAccess.mockClear();
  mockListIssues.mockReset();
  mockListIssues.mockResolvedValue([]);
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  logSpy.mockRestore();
  errSpy.mockRestore();
});

// ─────────────────────────────────────────────────────────────────────────────
// selectProjectsForWarming (pure)
// ─────────────────────────────────────────────────────────────────────────────

describe('selectProjectsForWarming', () => {
  const user = makeUser(); // follows p1, id user-1

  it('includes a project the user FOLLOWS', () => {
    const candidates: WarmCandidate[] = [
      { _id: 'p1', github_repos: [repo('acme', 'a')], contributors: [] },
    ];
    const out = selectProjectsForWarming(candidates, user, prefs());
    expect(out.map((p) => p._id)).toEqual(['p1']);
  });

  it('includes a project the user CONTRIBUTES to (not followed)', () => {
    const candidates: WarmCandidate[] = [
      { _id: 'p2', github_repos: [repo('acme', 'b')], contributors: ['user-1'] },
    ];
    const out = selectProjectsForWarming(candidates, user, prefs());
    expect(out.map((p) => p._id)).toEqual(['p2']);
  });

  it('EXCLUDES a project the user neither follows nor contributes to', () => {
    const candidates: WarmCandidate[] = [
      { _id: 'p3', github_repos: [repo('acme', 'c')], contributors: ['someone-else'] },
    ];
    expect(selectProjectsForWarming(candidates, user, prefs())).toEqual([]);
  });

  it('EXCLUDES a matched project with no linked github_repo', () => {
    const candidates: WarmCandidate[] = [
      { _id: 'p1', github_repos: [], contributors: [] }, // followed but no repo
      { _id: 'p1b', github_repos: null, contributors: ['user-1'] }, // contributor but null repos
    ];
    expect(selectProjectsForWarming(candidates, user, prefs())).toEqual([]);
  });

  it('caps at max_projects and preserves input (recent-activity) order', () => {
    const candidates: WarmCandidate[] = Array.from({ length: 5 }, (_, i) => ({
      _id: `x${i}`,
      github_repos: [repo('acme', `r${i}`)],
      contributors: ['user-1'],
    }));
    const out = selectProjectsForWarming(candidates, user, prefs({ max_projects: 3 }));
    expect(out.map((p) => p._id)).toEqual(['x0', 'x1', 'x2']);
  });

  // ── E-06 Phase 2: prefs honoring ──

  it('EXCLUDES a followed-only project when prefs.following is false', () => {
    const candidates: WarmCandidate[] = [
      { _id: 'p1', github_repos: [repo('acme', 'a')], contributors: [] }, // followed, not contributor
    ];
    expect(selectProjectsForWarming(candidates, user, prefs({ following: false }))).toEqual([]);
  });

  it('EXCLUDES a contributor-only project when prefs.contributor is false', () => {
    const candidates: WarmCandidate[] = [
      { _id: 'p2', github_repos: [repo('acme', 'b')], contributors: ['user-1'] }, // contributor, not followed
    ];
    expect(selectProjectsForWarming(candidates, user, prefs({ contributor: false }))).toEqual([]);
  });

  it('still includes a followed project when only contributor is disabled', () => {
    const candidates: WarmCandidate[] = [
      { _id: 'p1', github_repos: [repo('acme', 'a')], contributors: [] }, // p1 is followed
    ];
    const out = selectProjectsForWarming(candidates, user, prefs({ contributor: false }));
    expect(out.map((p) => p._id)).toEqual(['p1']);
  });

  it('active_only=true skips a candidate whose status is not "active"', () => {
    const candidates: WarmCandidate[] = [
      { _id: 'p1', status: 'archived', github_repos: [repo('acme', 'a')], contributors: [] },
    ];
    expect(selectProjectsForWarming(candidates, user, prefs({ active_only: true }))).toEqual([]);
  });

  it('active_only=false includes a non-active candidate', () => {
    const candidates: WarmCandidate[] = [
      { _id: 'p1', status: 'archived', github_repos: [repo('acme', 'a')], contributors: [] },
    ];
    const out = selectProjectsForWarming(candidates, user, prefs({ active_only: false }));
    expect(out.map((p) => p._id)).toEqual(['p1']);
  });

  it('active_only=true still matches a candidate with no status field (defensive)', () => {
    const candidates: WarmCandidate[] = [
      { _id: 'p1', github_repos: [repo('acme', 'a')], contributors: [] }, // no status
    ];
    const out = selectProjectsForWarming(candidates, user, prefs({ active_only: true }));
    expect(out.map((p) => p._id)).toEqual(['p1']);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// resolvePreloadPrefs (defaults + coercion)
// ─────────────────────────────────────────────────────────────────────────────

describe('resolvePreloadPrefs', () => {
  it('returns the Phase-1 defaults when preload_prefs is absent', () => {
    expect(resolvePreloadPrefs({})).toEqual(DEFAULT_PRELOAD_PREFS);
    expect(resolvePreloadPrefs({ preload_prefs: null })).toEqual(DEFAULT_PRELOAD_PREFS);
  });

  it('fills only the absent fields on a partial pref (lean-doc partial)', () => {
    const out = resolvePreloadPrefs({ preload_prefs: { enabled: false } });
    expect(out.enabled).toBe(false);
    expect(out.contributor).toBe(true);
    expect(out.following).toBe(true);
    expect(out.active_only).toBe(true);
    expect(out.max_projects).toBe(6);
  });

  it('coerces max_projects to a positive integer and clamps to the ceiling', () => {
    expect(resolvePreloadPrefs({ preload_prefs: { max_projects: 3.9 } }).max_projects).toBe(3);
    expect(resolvePreloadPrefs({ preload_prefs: { max_projects: 0 } }).max_projects).toBe(6); // invalid → default
    expect(resolvePreloadPrefs({ preload_prefs: { max_projects: 999 } }).max_projects).toBe(50); // clamped
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Dedup guard
// ─────────────────────────────────────────────────────────────────────────────

describe('warm dedup guard', () => {
  it('skips a second warm within the 4-min cooldown', async () => {
    mockGetActivitySortedProjects.mockResolvedValue([]);
    await warmProjectsForUserAsync(makeUser());
    await warmProjectsForUserAsync(makeUser());
    // Second call short-circuits BEFORE the DB query.
    expect(mockGetActivitySortedProjects).toHaveBeenCalledTimes(1);
  });

  it('skips a concurrent warm while one is in flight', async () => {
    // Make the DB query hang until we release it, so the first run stays in flight.
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    mockGetActivitySortedProjects.mockReturnValueOnce(gate.then(() => []));

    const first = warmProjectsForUserAsync(makeUser());
    // Let the first run advance past connectDB to the (hanging) DB query.
    await new Promise((r) => setTimeout(r, 0));

    // Concurrent call: in-flight guard → immediate no-op (no 2nd DB query).
    await warmProjectsForUserAsync(makeUser());

    release();
    await first;
    expect(mockGetActivitySortedProjects).toHaveBeenCalledTimes(1);
  });

  it('does NOT warm when the user has no stored OAuth token', async () => {
    mockHasGitHubToken.mockResolvedValueOnce(false);
    const user = makeUser();
    await warmProjectsForUserAsync(user);
    expect(mockHasGitHubToken).toHaveBeenCalledWith(user);
    expect(mockGetActivitySortedProjects).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// E-06 Phase 2: prefs gate the run + shape the DB filter
// ─────────────────────────────────────────────────────────────────────────────

describe('preload prefs — run gating + candidate filter', () => {
  it('no-ops (never queries the DB) when preload_prefs.enabled is false', async () => {
    await warmProjectsForUserAsync(makeUser({ preload_prefs: { enabled: false } }));
    expect(mockGetActivitySortedProjects).not.toHaveBeenCalled();
  });

  it('queries with status:"active" when active_only is the default (true)', async () => {
    mockGetActivitySortedProjects.mockResolvedValue([]);
    await warmProjectsForUserAsync(makeUser());
    const filter = mockGetActivitySortedProjects.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.status).toBe('active');
    expect(filter['github_repos.0']).toEqual({ $exists: true });
  });

  it('omits the status filter when active_only is false', async () => {
    mockGetActivitySortedProjects.mockResolvedValue([]);
    await warmProjectsForUserAsync(makeUser({ preload_prefs: { active_only: false } }));
    const filter = mockGetActivitySortedProjects.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.status).toBeUndefined();
    expect(filter['github_repos.0']).toEqual({ $exists: true });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// listIssues cache-key match + warm chain
// ─────────────────────────────────────────────────────────────────────────────

describe('warm chain — cache-key match with the live SSR/inbox request', () => {
  it('calls listIssues with the EXACT args the live INBOX request uses (key match)', async () => {
    // The live cold path: useInboxIssues mounts → GET /inbox?state=open&per_page=100
    // → route listIssues({ state:'open', per_page:100, page:1 }) with NO
    // assignee/labels. The InboxCache key includes state/assignee/labels/page/pp,
    // so the warm MUST pass the same args or the warmed row is never read.
    mockGetActivitySortedProjects.mockResolvedValue([
      { _id: 'p1', github_repos: [repo('acme', 'docs', 'main')], contributors: [] },
    ]);

    const user = makeUser();
    await warmProjectsForUserAsync(user);

    expect(mockListIssues).toHaveBeenCalledTimes(1);
    const args = mockListIssues.mock.calls[0][0] as Record<string, unknown>;
    expect(args.owner).toBe('acme');
    expect(args.name).toBe('docs');
    expect(args.account).toBe(user);
    expect(args.state).toBe('open');
    expect(args.per_page).toBe(100);
    expect(args.page).toBe(1);
    // No assignee/labels → key segments `assignee=:labels=` match the live request.
    expect(args.assignee).toBeUndefined();
    expect(args.labels).toBeUndefined();
  });

  it('populates the access cache and fetches the tree with the page ref', async () => {
    mockGetActivitySortedProjects.mockResolvedValue([
      { _id: 'p1', github_repos: [repo('acme', 'docs', 'release')], contributors: [] },
    ]);
    mockCheckRepoAccess.mockResolvedValue({ access: true, default_branch: 'main' });

    await warmProjectsForUserAsync(makeUser());

    // refreshAccess populated with the checkRepoAccess result.
    expect(mockRefreshAccess).toHaveBeenCalledWith(
      'user-1',
      'acme',
      'docs',
      { access: true, default_branch: 'main' },
    );
    // Tree fetched with the SAME ref the page uses (github_repos[0].default_branch),
    // NOT the access-check's returned default_branch — so the RepoCache key matches.
    const treeArgs = mockGetOrFetchTree.mock.calls[0][0] as Record<string, unknown>;
    expect(treeArgs.owner).toBe('acme');
    expect(treeArgs.name).toBe('docs');
    expect(treeArgs.ref).toBe('release');
  });

  it('skips tree + issue warming for a repo the user lost access to', async () => {
    mockGetActivitySortedProjects.mockResolvedValue([
      { _id: 'p1', github_repos: [repo('acme', 'docs')], contributors: [] },
    ]);
    mockCheckRepoAccess.mockResolvedValue({ access: false, default_branch: null });

    await warmProjectsForUserAsync(makeUser());

    expect(mockRefreshAccess).toHaveBeenCalledTimes(1); // access still recorded
    expect(mockGetOrFetchTree).not.toHaveBeenCalled();
    expect(mockListIssues).not.toHaveBeenCalled();
  });

  it('isolates a per-project failure — one bad repo does not abort the rest', async () => {
    mockGetActivitySortedProjects.mockResolvedValue([
      { _id: 'p1', github_repos: [repo('acme', 'bad')], contributors: ['user-1'] },
      { _id: 'p2', github_repos: [repo('acme', 'good')], contributors: ['user-1'] },
    ]);
    // The 'bad' repo's tree fetch throws; 'good' succeeds. Keyed by repo name
    // (not call order) so the assertion is deterministic under concurrency.
    mockGetOrFetchTree.mockImplementation(async (args: { name: string }) => {
      if (args.name === 'bad') throw new Error('boom');
      return { sha: 'ok', entries: [] };
    });

    await warmProjectsForUserAsync(makeUser({ followed_projects: [] }));

    // Both projects attempted; the good one still warmed its issue list.
    expect(mockGetOrFetchTree).toHaveBeenCalledTimes(2);
    expect(mockListIssues).toHaveBeenCalledTimes(1);
    expect(mockListIssues.mock.calls[0][0]).toMatchObject({ name: 'good' });
  });
});
