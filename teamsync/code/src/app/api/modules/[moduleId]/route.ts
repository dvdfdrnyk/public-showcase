/**
 * PATCH /api/modules/[moduleId] — lifecycle for ONE installed module.
 *
 * Account-scoped (`withAuth`), lib-gate only (no Octokit — the only GitHub
 * surface for modules lives in the content route / registry, and even there it
 * goes through the lib-gate). Two independent operations, either or both may be
 * present in the body:
 *
 *   - `enabled` (boolean) — toggle the navbar entry on/off WITHOUT discarding
 *     granted scopes (`setEnabled`); emits `module_enabled` / `module_disabled`.
 *   - `granted_scopes` (string[]) — replace the granted scope set after a
 *     re-consent (`updateGrants`); emits `module_scope_granted`. Every scope is
 *     validated against the registry first — an unknown scope is rejected 422
 *     so the client cannot persist a scope the platform does not recognize
 *     (mirrors the install-route data invariant, T-18-10).
 *
 * The install must exist for the calling account (404 `module_not_found`).
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth } from '@/lib/auth';
import { getInstalls, setEnabled, updateGrants } from '@/lib/modules/install';
import { SCOPE_REGISTRY, type ScopeString } from '@/lib/modules/scopes';
import { recordAudit } from '@/lib/audit';
import { FIRST_PARTY_MODULES } from '@/lib/modules/registry';
import { MODULE_ID_PATTERN } from '@/lib/modules/manifest';
import { TEXT } from '@/lib/limits';
import type mongoose from 'mongoose';

const KNOWN_SCOPES = Object.keys(SCOPE_REGISTRY) as ScopeString[];
function isKnownScope(s: string): s is ScopeString {
  return (KNOWN_SCOPES as string[]).includes(s);
}

/** Longer than any scope name (the longest, `notifications.send`, is 18). */
const SCOPE_NAME_MAX = 64;

// At most one of each known scope: a longer list is refused before it is read
// (an unknown name is still answered 422 below, by name).
const PatchBodySchema = z
  .object({
    enabled: z.boolean().optional(),
    granted_scopes: z.array(z.string().max(SCOPE_NAME_MAX)).max(KNOWN_SCOPES.length).optional(),
  })
  .refine((b) => b.enabled !== undefined || b.granted_scopes !== undefined, {
    error: 'enabled_or_granted_scopes_required',
  });

export const PATCH = withAuth(async (req, ctx, user) => {
  const { moduleId } = await ctx.params;
  if (!moduleId) {
    return NextResponse.json({ error: 'module_id_required' }, { status: 400 });
  }
  // A module id is a namespaced slug; anything else names no install.
  if (moduleId.length > TEXT.moduleId || !MODULE_ID_PATTERN.test(moduleId)) {
    return NextResponse.json({ error: 'module_not_found' }, { status: 404 });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  const parsed = PatchBodySchema.safeParse(raw);
  if (!parsed.success) {
    const missing = parsed.error.issues.some(
      (i) => i.message === 'enabled_or_granted_scopes_required',
    );
    return NextResponse.json(
      {
        error: missing ? 'enabled_or_granted_scopes_required' : 'invalid_body',
        detail: parsed.error.message,
      },
      { status: 400 },
    );
  }

  // The install must exist for THIS account (account-scoped via getInstalls).
  const installs = await getInstalls(user);
  const target = installs.find((m) => m.module_id === moduleId);
  if (!target) {
    return NextResponse.json({ error: 'module_not_found' }, { status: 404 });
  }

  const accountId = user._id as mongoose.Types.ObjectId;
  const { enabled, granted_scopes } = parsed.data;

  // ── enable / disable ────────────────────────────────────────────────────────
  if (enabled !== undefined) {
    await setEnabled(user, moduleId, enabled);
    await recordAudit({
      account_id: accountId,
      action: enabled ? 'module_enabled' : 'module_disabled',
      success: true,
      module_id: moduleId,
    });
  }

  // ── update grants (with unknown-scope rejection) ─────────────────────────────
  if (granted_scopes !== undefined) {
    const unknown = granted_scopes.filter((s) => !isKnownScope(s));
    if (unknown.length > 0) {
      return NextResponse.json(
        { error: 'unknown_scope', detail: unknown },
        { status: 422 },
      );
    }
    // Grants stay within what the module declared (the install-time
    // invariant, T-18-10): a first-party module may be granted only its
    // registry manifest's scopes; a third-party module's grants can only
    // shrink here (a new scope comes from reinstalling, which reads its manifest).
    const firstPartyManifest = target.first_party
      ? FIRST_PARTY_MODULES.find((m) => m.id === moduleId)?.manifest
      : undefined;
    const allowed = new Set<string>(
      firstPartyManifest ? firstPartyManifest.permissions : (target.granted_scopes ?? []),
    );
    const undeclared = granted_scopes.filter((s) => !allowed.has(s));
    if (undeclared.length > 0) {
      return NextResponse.json({ error: 'undeclared_scope', detail: undeclared }, { status: 422 });
    }
    // Each scope once, as the install route stores them.
    const scopes = [...new Set(granted_scopes)] as ScopeString[];
    await updateGrants(user, moduleId, scopes);
    await recordAudit({
      account_id: accountId,
      action: 'module_scope_granted',
      success: true,
      module_id: moduleId,
    });
  }

  return NextResponse.json({ ok: true, module_id: moduleId }, { status: 200 });
});
