/**
 * GET /api/modules  — list the calling account's installed modules.
 * POST /api/modules — install a module (first-party registry id OR paste-URL).
 *
 * Account-scoped (no project context): both methods are `withAuth`-wrapped and
 * operate only on the authenticated account's `ModuleInstall` rows via the
 * Phase 18-02 lib-gate (`getInstalls` / `install` / `resolvePasteUrlManifest`).
 * No route handler ever constructs Octokit directly (LM8 / T-18-12) — the only
 * GitHub access (paste-URL manifest fetch) happens inside the lib-gate, which
 * wraps `withFreshToken`.
 *
 * **Scope-grant integrity (C-30 / T-18-09 / T-18-10) — the trust boundary:**
 * the POST handler computes the persisted grant set as the intersection of
 *   (scopes the MANIFEST declares) ∩ (auto-grantable ∪ scopes the request
 *    explicitly lists)
 * so that:
 *   - a scope the manifest never declared is NEVER granted (T-18-10), and
 *   - a sensitive scope is granted ONLY when the request explicitly lists it
 *     (`autoGrantable` returns false for every sensitive scope — T-18-09).
 * The consent UI (18-04) surfaces the click-through; this route enforces the
 * data invariant regardless of what the client sends.
 *
 * Every state change emits a `recordAudit` row (module_installed, plus one
 * module_scope_granted per sensitive scope granted).
 */

import { publicErrorDetail } from '@/lib/http-errors';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth } from '@/lib/auth';
import { getInstalls, install } from '@/lib/modules/install';
import { FIRST_PARTY_MODULES, resolvePasteUrlManifest } from '@/lib/modules/registry';
import {
  SCOPE_REGISTRY,
  autoGrantable,
  isSensitive,
  type ScopeString,
} from '@/lib/modules/scopes';
import { recordAudit } from '@/lib/audit';
import { isValidGitHubOwner, isValidGitHubRepoName, isSafeRepoPath } from '@/lib/github/repo-name';
import { MODULE_ID_PATTERN, type ModuleManifest } from '@/lib/modules/manifest';
import { rateLimitResponse } from '@/lib/rate-limit';
import { isDemoMode } from '@/lib/demo';
import { COUNT, TEXT, tooManyMessage } from '@/lib/limits';
import type mongoose from 'mongoose';

/** Known scope strings — used to narrow untrusted request input to ScopeString. */
const KNOWN_SCOPES = Object.keys(SCOPE_REGISTRY) as ScopeString[];
function isKnownScope(s: string): s is ScopeString {
  return (KNOWN_SCOPES as string[]).includes(s);
}

// Every field bounded: a module id is a namespaced slug (as the share route
// takes it), a source URL is read trimmed, and the requested scopes are known
// ones, each at most once.
const InstallBodySchema = z
  .object({
    module_id: z.string().max(TEXT.moduleId).regex(MODULE_ID_PATTERN).optional(),
    source_url: z.string().max(TEXT.moduleSourceUrl).trim().min(1).optional(),
    granted_scopes: z
      .array(z.enum(KNOWN_SCOPES as [ScopeString, ...ScopeString[]]))
      .max(KNOWN_SCOPES.length)
      .optional(),
  })
  .refine((b) => Boolean(b.module_id) || Boolean(b.source_url), {
    error: 'module_id_or_source_url_required',
  });

/**
 * Parse an owner/name(+optional path) out of a paste-URL or a bare `owner/name`
 * string. Accepts:
 *   - https://github.com/owner/name
 *   - https://github.com/owner/name/blob/<ref>/path/to/module.yml
 *   - owner/name
 *   - owner/name/path/to/module.yml
 * Returns null when an owner/name pair cannot be extracted.
 */
function parseSourceUrl(
  raw: string,
): { owner: string; name: string; path?: string } | null {
  let s = raw.trim();
  // Strip a github.com URL prefix (with or without protocol).
  const ghMatch = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/(.+)$/i);
  if (ghMatch) s = ghMatch[1];
  // Drop a /blob/<ref>/ or /tree/<ref>/ segment, keeping the trailing path.
  s = s.replace(/\/(?:blob|tree)\/[^/]+\//, '/');
  const parts = s.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const [owner, name, ...rest] = parts;
  const path = rest.length > 0 ? rest.join('/') : undefined;
  // Owner, repo and path go into GitHub REST paths: no `.`/`..` (lib/github/repo-name.ts).
  if (!isValidGitHubOwner(owner) || !isValidGitHubRepoName(name)) return null;
  if (path !== undefined && !isSafeRepoPath(path)) return null;
  return { owner, name, path };
}

// ─────────────────────────────────────────────────────────────────────────────
// GET — list the account's installs
// ─────────────────────────────────────────────────────────────────────────────

export const GET = withAuth(async (_req, _ctx, user) => {
  const modules = await getInstalls(user);
  return NextResponse.json({ modules }, { status: 200 });
});

// ─────────────────────────────────────────────────────────────────────────────
// POST — install a module (first-party id OR paste-URL)
// ─────────────────────────────────────────────────────────────────────────────

export const POST = withAuth(async (req, _ctx, user) => {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  const parsed = InstallBodySchema.safeParse(raw);
  if (!parsed.success) {
    // The refine message is the canonical "missing identifier" error.
    const missingIdentifier = parsed.error.issues.some(
      (i) => i.message === 'module_id_or_source_url_required',
    );
    return NextResponse.json(
      {
        error: missingIdentifier ? 'module_id_or_source_url_required' : 'invalid_body',
        detail: parsed.error.message,
      },
      { status: 400 },
    );
  }

  const { module_id, source_url, granted_scopes } = parsed.data;
  const requestedScopes = new Set<string>(granted_scopes ?? []);

  // Each install can cost a GitHub read (a pasted manifest) and a stored row.
  // (The demo copy limits every request per address already and stores nothing
  // per visitor outside its usage records.)
  const limited = isDemoMode() ? null : await rateLimitResponse('moduleInstall', user._id);
  if (limited) return limited;

  // ── Resolve the manifest ──────────────────────────────────────────────────
  let manifest: ModuleManifest;
  let firstParty: boolean;
  let storedSourceUrl: string | undefined;

  if (module_id) {
    const fp = FIRST_PARTY_MODULES.find((m) => m.id === module_id);
    if (!fp) {
      return NextResponse.json({ error: 'module_not_found' }, { status: 404 });
    }
    manifest = fp.manifest;
    firstParty = true;
  } else {
    // source_url is guaranteed present by the schema refine.
    const loc = parseSourceUrl(source_url!);
    if (!loc) {
      return NextResponse.json(
        { error: 'source_url_invalid', detail: 'could not parse owner/name from source_url' },
        { status: 422 },
      );
    }
    let resolved: { manifest: ModuleManifest | null; errors: string[] };
    try {
      resolved = await resolvePasteUrlManifest({
        account: user,
        owner: loc.owner,
        name: loc.name,
        path: loc.path,
      });
    } catch (err) {
      const e = err as Error;
      if (e.message?.includes('GitHub OAuth refresh failed')) {
        return NextResponse.json({ error: 'session_expired' }, { status: 401 });
      }
      return NextResponse.json(
        { error: 'manifest_fetch_failed', detail: publicErrorDetail(e, '/api/modules') },
        { status: 502 },
      );
    }
    if (!resolved.manifest) {
      return NextResponse.json(
        { error: 'manifest_invalid', detail: resolved.errors },
        { status: 422 },
      );
    }
    // A pasted manifest may not claim a first-party module's id: it would
    // overwrite the account's first-party install row.
    if (FIRST_PARTY_MODULES.some((m) => m.id === resolved.manifest!.id)) {
      return NextResponse.json({ error: 'module_id_reserved' }, { status: 422 });
    }
    manifest = resolved.manifest;
    firstParty = false;
    // Stored as pasted, trimmed (the schema trims it and caps it at
    // TEXT.moduleSourceUrl): the content route parses it again exactly as here,
    // so a folder named `tree` or `blob` in the path can't change its meaning.
    storedSourceUrl = source_url!;
  }

  // ── At most COUNT.moduleInstallsPerAccount installs per account ────────────
  // A reinstall (or an update) of a module already installed is always allowed.
  const installs = await getInstalls(user);
  if (
    !installs.some((m) => m.module_id === manifest.id) &&
    installs.length >= COUNT.moduleInstallsPerAccount
  ) {
    return NextResponse.json(
      { error: tooManyMessage('An account', COUNT.moduleInstallsPerAccount, 'modules') },
      { status: 400 },
    );
  }

  // ── Compute the persisted grant set (the data invariant) ───────────────────
  // Start empty. Walk ONLY the scopes the manifest declares. Persist a scope
  // when it is auto-grantable (non-sensitive first-party) OR the request
  // explicitly lists it. A manifest-undeclared scope is never reachable here
  // (T-18-10); a sensitive scope is never auto-grantable (T-18-09). Each scope
  // is granted once, however often the manifest lists it.
  const grantedScopes: ScopeString[] = [];
  const grantedSensitive: ScopeString[] = [];
  for (const declared of new Set(manifest.permissions)) {
    if (!isKnownScope(declared)) continue; // ignore unknown manifest scopes defensively
    const scope = declared;
    const grant = autoGrantable(scope, firstParty) || requestedScopes.has(scope);
    if (!grant) continue;
    grantedScopes.push(scope);
    if (isSensitive(scope)) grantedSensitive.push(scope);
  }

  // ── Persist + audit ────────────────────────────────────────────────────────
  await install({
    account: user,
    manifest,
    grantedScopes,
    sourceUrl: storedSourceUrl,
    firstParty,
  });

  const accountId = user._id as mongoose.Types.ObjectId;
  await recordAudit({
    account_id: accountId,
    action: 'module_installed',
    success: true,
    module_id: manifest.id,
  });
  for (const scope of grantedSensitive) {
    await recordAudit({
      account_id: accountId,
      action: 'module_scope_granted',
      success: true,
      module_id: manifest.id,
      module_scope: scope,
    });
  }

  return NextResponse.json(
    { module_id: manifest.id, granted_scopes: grantedScopes },
    { status: 200 },
  );
});
