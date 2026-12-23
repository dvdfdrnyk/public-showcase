/**
 * getRepoStructure — the v2 read-path section-listing orchestration, extracted
 * from `app/api/projects/[id]/repo/structure/route.ts` so it can be called BOTH
 * by that HTTP route (thin status-code mapper) AND directly by the
 * `/projects/[id]` Server Component (de-loopback #2). Returns a discriminated
 * union instead of NextResponse so each caller maps it to its own surface:
 *   - the route → NextResponse.json with the matching HTTP status,
 *   - the page  → inline error panel / `redirect` / thrown error.
 *
 * Behaviour is a verbatim port of the former route body — same access checks,
 * same `withFreshToken` token-refresh wrapping, same yml-audit dedup, same
 * deviation + wikilink-index passes, same error precedence. The only shape
 * change: `data` is run through `toPlainJSON` so it is byte-identical to what
 * the old loopback `await res.json()` produced (Date→ISO string) and stays
 * RSC-serializable when handed straight to the Server Component as props.
 *
 * NEVER touches Octokit / raw `fetch('https://api.github.com')` directly —
 * every GitHub API access flows through `@/lib/github/cache` (PATTERNS §3
 * lib-gate), exactly as the route did.
 */

import { hasGitHubToken } from '@/lib/github-tokens';
import { registerProcessMap } from '@/lib/process-maps';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import { getOrFetchTree, getOrFetchBlob } from '@/lib/github/cache';
import {
  detectDeviations,
  detectFrontmatterDeviations,
  buildSectionsFromProfile,
  applyTeamSyncYmlOverrides,
  emitDeviationAudits,
  isGsdRepo,
  buildGsdSections,
  mergeGsdSections,
  resolveWantGsd,
} from '@/lib/github/conventions';
import type { DeviationReport, RenderedSection } from '@/lib/github/conventions';
import { parseAndValidate as parseYml, type ParseError } from '@/lib/github/team-sync-yml';
import { toYmlProblems } from '@/lib/yml-problem-text';
import { ensureIndexFresh } from '@/lib/wikilink/index-cache';
import {
  beginWikilinkBuild,
  reportWikilinkBuild,
  endWikilinkBuild,
} from '@/lib/wikilink/build-progress';
import { recordAudit } from '@/lib/audit';
import { withFreshToken, checkRepoAccess } from '@/lib/github-app';
import { encryptToken } from '@/lib/encryption';
import { getCachedAccess, refreshAccess } from '@/lib/github/access-cache';
import { toPlainJSON } from '@/lib/serialize';
import type { AccountDocument } from '@/models/Account';
import type { StructureResponse } from '@/components/repo/ProjectRepoView';
import { isDemoMode } from '@/lib/demo';
import { demoRepoAccess } from '@/lib/demo-github';
import { cacheToken, withTokenOrDemo } from '@/lib/github/demo-aware';

/**
 * Module-level dedup for the yml-status audit emissions (bug #18). page.tsx can
 * invoke this path twice on a single navigation in dev (RSC re-render),
 * producing duplicate `team_sync_yml_invalid` / `_unknown_key` audit rows.
 * Symmetric with the client-side dedup added in #17. Key includes the audit
 * action so an error + a later warn both record, bucketed by first error
 * message so distinct subsequent errors still audit. 1s window matches the
 * client-side guard; genuine re-navigation outside that window still records.
 */
const _ymlAuditFiredAt = registerProcessMap('github.ymlAuditFiredAt', 'off-in-demo', new Map<string, number>());
function shouldSkipDuplicateYmlAudit(key: string): boolean {
  const now = Date.now();
  if (_ymlAuditFiredAt.size > 64) {
    for (const [k, t] of _ymlAuditFiredAt) {
      if (now - t > 60_000) _ymlAuditFiredAt.delete(k);
    }
  }
  const lastAt = _ymlAuditFiredAt.get(key) ?? 0;
  if (now - lastAt < 1000) return true;
  _ymlAuditFiredAt.set(key, now);
  return false;
}

/**
 * Phase 16 D-10a + D-19: throttled dedup for the `legacy_yml_profile_warning`
 * audit emission — fired whenever the yml parser surfaces a `legacy_profile_field`
 * WARN code. Separate map from the existing yml audit dedup so the throttles
 * don't share keys. Same 1-second window + 64-entry cap + 60-second sweep.
 */
const _legacyYmlAuditFiredAt = registerProcessMap('github.legacyYmlAuditFiredAt', 'off-in-demo', new Map<string, number>());
function shouldSkipDuplicateLegacyYmlAudit(key: string): boolean {
  const now = Date.now();
  if (_legacyYmlAuditFiredAt.size > 64) {
    for (const [k, t] of _legacyYmlAuditFiredAt) {
      if (now - t > 60_000) _legacyYmlAuditFiredAt.delete(k);
    }
  }
  const lastAt = _legacyYmlAuditFiredAt.get(key) ?? 0;
  if (now - lastAt < 1000) return true;
  _legacyYmlAuditFiredAt.set(key, now);
  return false;
}

/**
 * Minimal structural view of the fields getRepoStructure reads off the project.
 * Satisfied by both the route's lean `ProjectDocument` and the page's already-
 * loaded `ProjectListItem`, so neither caller pays a second project load.
 */
export interface RepoStructureProject {
  _id: unknown;
  github_repos?: Array<{ owner: string; name: string; default_branch: string }> | null;
  classification?: string | null;
}

/** Error discriminants the caller maps to its own surface (status / panel / redirect). */
export type RepoStructureError =
  | 'not_v2_mode'
  | 'no_github_token'
  | 'data_integrity_violation'
  | 'no_repo_access'
  | 'repo_not_found'
  | 'session_expired';

export type RepoStructureResult =
  | { ok: true; data: StructureResponse }
  | { ok: false; error: RepoStructureError };

export async function getRepoStructure(
  project: RepoStructureProject,
  user: AccountDocument,
): Promise<RepoStructureResult> {
  await connectDB();

  // D-05 + D-06: v2-mode requires exactly one github_repos entry. Any other
  // length is a v1-mode project (length=0) or a forbidden multi-repo state.
  if (!project.github_repos || project.github_repos.length !== 1) {
    return { ok: false, error: 'not_v2_mode' };
  }

  // D-18: caller must have a stored OAuth token to reach GitHub. A null value
  // means a legacy v1 row that hasn't completed the OAuth claim flow.
  if (!isDemoMode() && !(await hasGitHubToken(user))) {
    return { ok: false, error: 'no_github_token' };
  }

  const { owner, name, default_branch } = project.github_repos[0];

  // D-NEW-11-A + Phase 16 D-10: v2-mode projects MUST have a non-null
  // classification — null here is a data-integrity violation (wizard bug,
  // manual DB mutation, or partial migration).
  if (project.classification === null || project.classification === undefined) {
    console.error('[11-03] v2 project missing classification', {
      project_id: String(project._id),
      owner,
      name,
    });
    return { ok: false, error: 'data_integrity_violation' };
  }
  const classification = project.classification; // type-safe: string

  const account_id = user._id as mongoose.Types.ObjectId;

  // #37: independent live access check BEFORE serving from cache, so a user who
  // lost repo access can't keep seeing cached content until cache expiry.
  // v2.1 perf: the 5-min access cache (P1a) amortizes the check across navs,
  // matching the tree/content TTL; Refresh-access invalidates for instant recovery.
  const cachedAccess = isDemoMode() ? await demoRepoAccess(owner, name) : getCachedAccess(account_id, owner, name);
  if (cachedAccess !== null) {
    if (!cachedAccess.access) {
      return { ok: false, error: 'no_repo_access' };
    }
    // Cache hit + access granted — fall through with no extra GitHub roundtrip.
  } else {
    try {
      const accessCheck = await withFreshToken(user, async (accessToken) => {
        return await checkRepoAccess(accessToken, owner, name);
      });
      refreshAccess(account_id, owner, name, accessCheck);
      if (!accessCheck.access) {
        return { ok: false, error: 'no_repo_access' };
      }
    } catch (err) {
      const e = err as Error;
      if (e.message?.includes('GitHub OAuth refresh failed')) {
        return { ok: false, error: 'session_expired' };
      }
      throw err;
    }
  }

  // Fetch the recursive tree via the lib-gate cache layer (TTL, 304s, gzip,
  // serve-stale-on-rate-limit). #28: withFreshToken auto-refreshes an expired
  // access token; if refresh ALSO fails we surface session_expired.
  let tree;
  try {
    tree = await withTokenOrDemo(user, async (accessToken) => {
      return await getOrFetchTree({
        encryptedToken: cacheToken(accessToken),
        account_id,
        owner,
        name,
        ref: default_branch,
      });
    });
  } catch (err) {
    const e = err as Error;
    if (e.name === 'ForbiddenError') {
      return { ok: false, error: 'no_repo_access' };
    }
    if (e.name === 'NotFoundError') {
      return { ok: false, error: 'repo_not_found' };
    }
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return { ok: false, error: 'session_expired' };
    }
    throw err;
  }

  // D-09/D-10/D-11: discover and parse `.team-sync.yml` if present. Parser is
  // total — never throws — and returns structured errors. Audits split by
  // severity per D-17.
  const hasYml = tree.entries.some(
    (e) => e.path === '.team-sync.yml' && e.type === 'blob',
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let ymlConfig: any = null;
  let ymlErrors: ParseError[] = [];
  if (hasYml) {
    try {
      const blob = await withTokenOrDemo(user, async (accessToken) => {
        return await getOrFetchBlob({
          encryptedToken: cacheToken(accessToken),
          account_id,
          owner,
          name,
          path: '.team-sync.yml',
          ref: default_branch,
        });
      });
      const parsed = parseYml(blob.content);
      ymlConfig = parsed.config;
      ymlErrors = parsed.errors;
      const firstErr = parsed.errors.find((e) => e.severity === 'error');
      const firstWarn = parsed.errors.find((e) => e.severity === 'warn');
      // Phase 16 D-10a + D-19: detect the `legacy_profile_field` WARN and emit
      // the `legacy_yml_profile_warning` AuditLog row, throttled per repo.
      const legacyProfileWarn = parsed.errors.find(
        (e) => e.severity === 'warn' && e.code === 'legacy_profile_field',
      );
      if (legacyProfileWarn) {
        const dedupKey = `legacy_profile:${String(account_id)}:${owner}/${name}`;
        if (!shouldSkipDuplicateLegacyYmlAudit(dedupKey)) {
          // D-NEW-7: recordAudit never throws — NOT wrapped in try/catch.
          await recordAudit({
            account_id,
            action: 'legacy_yml_profile_warning',
            repo: { owner, name },
            success: true,
            yml_error_message:
              'schema_version: 1 + profile field; recommend migrating to schema_version: 2 + classification field',
          });
        }
      }
      if (firstErr) {
        const dedupKey = `invalid:${String(account_id)}:${owner}/${name}:${firstErr.message}`;
        if (!shouldSkipDuplicateYmlAudit(dedupKey)) {
          await recordAudit({
            account_id,
            action: 'team_sync_yml_invalid',
            repo: { owner, name },
            success: false,
            yml_error_message: firstErr.message,
          });
        }
      } else if (firstWarn && firstWarn.code !== 'legacy_profile_field') {
        const dedupKey = `unknown_key:${String(account_id)}:${owner}/${name}:${firstWarn.message}`;
        if (!shouldSkipDuplicateYmlAudit(dedupKey)) {
          await recordAudit({
            account_id,
            action: 'team_sync_yml_unknown_key',
            repo: { owner, name },
            success: true,
            yml_error_message: firstWarn.message,
          });
        }
      }
    } catch {
      // .team-sync.yml fetch failed entirely (transient blob error after the
      // tree listed it). Treat as no yml; proceed with profile default. No
      // audit — a fetch failure is not a config problem with the user's repo.
      ymlConfig = null;
    }
  }

  // v2.0.5 E-07 (+ E-07 GSD+yml merge): GSD-aware render mode, now yml-
  // expressible so one yml can describe a pure-code repo, a pure-GSD repo, OR
  // a hybrid (code sections + rendered `.planning/`). Two shapes reach GSD
  // rendering, computed as `wantGsd`:
  //   (1) no-yml GSD (`gsdMode`) — a `.planning/` repo carrying NO
  //       `.team-sync.yml`. Rendered as PURE GSD sections; the convention-
  //       deviation report is suppressed (base E-07 behavior — a zero-config
  //       planning repo is not expected to match a profile scaffold).
  //   (2) yml + GSD — a `.team-sync.yml` on a `.planning/` repo. The yml/profile
  //       sections build as usual (buildSectionsFromProfile +
  //       applyTeamSyncYmlOverrides), THEN the GSD `.planning/` sections are
  //       MERGED on top (deduped by name/path; the yml's version wins on
  //       conflict, so no duplicate Overview). Deviation handling is unchanged
  //       for this path — the yml already governs it (gsdMode stays false).
  // Option B (2026-07-07): a yml WITHOUT `gsd` FALLS BACK to auto-detection
  // (`gsd ?? isGsdRepo`), so a GSD repo renders `.planning/` even under a code-
  // rendering yml (e.g. team-sync) and freshly-imported GSD repos aren't
  // shadowed by a generated yml that lacks the flag. `gsd: false` opts OUT.
  const isGsd = isGsdRepo(tree.entries);
  const gsdMode = !ymlConfig && isGsd;
  const wantGsd = resolveWantGsd(ymlConfig?.gsd, isGsd);

  // Build default sections from the classification's PROFILES preset, then layer
  // `.team-sync.yml` overrides on top. Phase 16 D-14: unknown classifications
  // return []; the yml's `sections:` carries the load.
  let sections: RenderedSection[];
  if (gsdMode) {
    // No-yml GSD — pure GSD sections (base E-07 path, unchanged).
    sections = buildGsdSections({ tree_entries: tree.entries });
  } else {
    sections = buildSectionsFromProfile({
      classification,
      tree_entries: tree.entries,
    });
    if (ymlConfig) {
      sections = applyTeamSyncYmlOverrides(sections, ymlConfig, tree.entries);
    }
    if (wantGsd) {
      // yml+gsd hybrid — merge the GSD `.planning/` sections onto the yml/
      // profile sections (dedupe by name/path; yml wins on conflict).
      sections = mergeGsdSections(
        sections,
        buildGsdSections({ tree_entries: tree.entries }),
      );
    }
  }

  // D-19: structural deviation detection. `truncated` propagates the GitHub
  // Trees API truncation flag (LOW-1) so conventions.ts can emit a
  // `tree_truncated` deviation audit when present. Suppressed entirely in GSD
  // mode (E-07) — a planning repo is not expected to match a profile scaffold.
  const deviationReport: DeviationReport = gsdMode
    ? { profile: classification as DeviationReport['profile'], deviations: [] }
    : detectDeviations({
        classification,
        tree_entries: tree.entries,
        truncated: tree.truncated,
      });

  // MED-5: outreach-specific frontmatter telemetry per D-08. Coding sections do
  // not declare frontmatter — skip the round trips entirely. Also skipped in
  // GSD mode so the suppressed deviation report stays empty.
  if (!gsdMode && classification === 'outreach') {
    const fmDevs = await detectFrontmatterDeviations({
      classification,
      tree_entries: tree.entries,
      fetchFile: async (path) => {
        const blob = await withFreshToken(user, async (accessToken) => {
          return await getOrFetchBlob({
            encryptedToken: encryptToken(accessToken),
            account_id,
            owner,
            name,
            path,
            ref: default_branch,
          });
        });
        return blob.content;
      },
    });
    deviationReport.deviations.push(...fmDevs);
  }

  // Throttled audit emission — convention_deviation_observed deduped per
  // (repo, type, actual, hour-bucket) in conventions.ts.
  if (deviationReport.deviations.length > 0 && !isDemoMode()) {
    await emitDeviationAudits({
      account_id,
      owner,
      name,
      report: deviationReport,
    });
  }

  // Phase 19 (WIKI-05): best-effort wikilink-index self-refresh on page view.
  // FIRE-AND-FORGET: a COLD build fetches one GitHub blob per markdown file, so
  // for a large repo it previously held the structure response (and the whole
  // page render) for many seconds — reading as a hang. It now runs in the
  // BACKGROUND, with progress tracked in the in-memory build-progress store and
  // polled by the REPO tab (build progress bar). On App Runner (persistent Node,
  // min=max=1) the floating promise completes on the event loop — same pattern
  // as withAuth's fire-and-forget RequestLog.create.
  //
  // `beginWikilinkBuild` is an atomic guard: the page SSR and the client's own
  // structure refresh both reach here on first load, but only the first kicks
  // off the build. Best-effort throughout — failure only marks the build
  // 'error'; it can NEVER alter or break the structure response below.
  // Defensive: the ENTIRE kickoff is best-effort and must NEVER bubble into the
  // structure response / page render. The async path has its own `.catch`, but a
  // SYNCHRONOUS throw here — evaluating the begin-guard or building the closures
  // (e.g. a transient dev-recompile module-resolution error) — would otherwise
  // escape to the page error boundary. Wrap it so a wikilink hiccup can never
  // break the repo view.
  try {
    if (!isDemoMode() && beginWikilinkBuild(owner, name, default_branch)) {
      void ensureIndexFresh({
        owner,
        name,
        ref: default_branch,
        currentSha: tree.sha,
        fetchTree: () => Promise.resolve({ sha: tree.sha, entries: tree.entries }),
        fetchFile: async (path) => {
          const blob = await withFreshToken(user, async (accessToken) => {
            return await getOrFetchBlob({
              encryptedToken: encryptToken(accessToken),
              account_id,
              owner,
              name,
              path,
              ref: default_branch,
            });
          });
          return blob.content;
        },
        onProgress: (done, total) =>
          reportWikilinkBuild(owner, name, default_branch, done, total),
      })
        .then(() => endWikilinkBuild(owner, name, default_branch, 'done'))
        .catch((e) => {
          console.error('[19] wikilink index refresh failed (non-fatal)', e);
          endWikilinkBuild(owner, name, default_branch, 'error');
        });
    }
  } catch (e) {
    console.error('[19] wikilink index kickoff failed (non-fatal)', e);
  }

  // toPlainJSON reproduces the old loopback `res.json()` shaping (Date→ISO
  // string: tree.fetched_at and rate_limit.resets_at) so the result is byte-
  // identical to the prior HTTP payload AND RSC-serializable as page props.
  const data = toPlainJSON({
    sections,
    fetched_at: tree.fetched_at,
    source_sha: tree.sha,
    // MED-3: cache state classification threaded through for the banner tooltip.
    source: tree.source,
    // LOW-1: GitHub Trees API truncation flag (>100k-entry partial data).
    truncated: tree.truncated,
    rate_limit: tree.rate_limit,
    // Each problem's code, variant, line and subject: the validator's
    // messages stay in the audit rows above, never in the page payload.
    yml_errors: toYmlProblems(ymlErrors),
    deviations: deviationReport,
  }) as unknown as StructureResponse;

  return { ok: true, data };
}

export type RepoPathsResult =
  | { ok: true; data: { paths: string[]; source_sha: string; truncated: boolean } }
  | { ok: false; error: RepoStructureError };

/**
 * Lean sibling of `getRepoStructure` (v2.0.6): returns the repo's flat file-path
 * list — the blob paths from the recursive git tree — for client-side path
 * autocomplete (the inbox context-file picker). Same v2-mode / token / repo-
 * access guards and the SAME cached tree fetch (`getOrFetchTree`), but no
 * classification requirement, no `.team-sync.yml` parse, no sections build, and
 * no wikilink-index kickoff. Error taxonomy matches `getRepoStructure`.
 */
export async function getRepoPaths(
  project: RepoStructureProject,
  user: AccountDocument,
): Promise<RepoPathsResult> {
  await connectDB();

  if (!project.github_repos || project.github_repos.length !== 1) {
    return { ok: false, error: 'not_v2_mode' };
  }
  if (!isDemoMode() && !(await hasGitHubToken(user))) {
    return { ok: false, error: 'no_github_token' };
  }

  const { owner, name, default_branch } = project.github_repos[0];
  const account_id = user._id as mongoose.Types.ObjectId;

  // Live access check before serving the cached tree (mirrors getRepoStructure #37).
  const cachedAccess = isDemoMode() ? await demoRepoAccess(owner, name) : getCachedAccess(account_id, owner, name);
  if (cachedAccess !== null) {
    if (!cachedAccess.access) return { ok: false, error: 'no_repo_access' };
  } else {
    try {
      const accessCheck = await withFreshToken(user, async (accessToken) =>
        checkRepoAccess(accessToken, owner, name),
      );
      refreshAccess(account_id, owner, name, accessCheck);
      if (!accessCheck.access) return { ok: false, error: 'no_repo_access' };
    } catch (err) {
      const e = err as Error;
      if (e.message?.includes('GitHub OAuth refresh failed')) {
        return { ok: false, error: 'session_expired' };
      }
      throw err;
    }
  }

  let tree;
  try {
    tree = await withTokenOrDemo(user, async (accessToken) =>
      getOrFetchTree({
        encryptedToken: cacheToken(accessToken),
        account_id,
        owner,
        name,
        ref: default_branch,
      }),
    );
  } catch (err) {
    const e = err as Error;
    if (e.name === 'ForbiddenError') return { ok: false, error: 'no_repo_access' };
    if (e.name === 'NotFoundError') return { ok: false, error: 'repo_not_found' };
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return { ok: false, error: 'session_expired' };
    }
    throw err;
  }

  const paths = tree.entries
    .filter((e) => e.type === 'blob')
    .map((e) => e.path);

  return {
    ok: true,
    data: { paths, source_sha: tree.sha, truncated: tree.truncated },
  };
}
