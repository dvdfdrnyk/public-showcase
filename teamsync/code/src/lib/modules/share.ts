/**
 * Phase 18 (PC-04) Plan 18-05 — the admin-controlled "share publicly" pipeline
 * (CONTEXT C-28 + C-29).
 *
 * Flow:
 *   1. A member REQUESTS that some content be published to the canonical module
 *      repo (`example-org/teamsync-modules`). `shareContentPublicly` reuses the
 *      Phase 17 PC-03 inbox lib-gate (`createIssue`) to open a host-assigned
 *      inbox item on the canonical repo, labeled `share-publicly` + the module
 *      slug. The PC-03 inbox is therefore confirmed as the cross-team-request
 *      primitive (C-28).
 *   2. A HOST admin ACCEPTS — `acceptShareRequest` commits the content into the
 *      canonical repo sub-folder via the App-identity write path (Phase 12
 *      `commitAndPush` + the installation Octokit from `getInstallationOctokit`,
 *      OD-5 bot-attributed) and closes the inbox item.
 *   3. A HOST admin DENIES — `denyShareRequest` closes the inbox item with a
 *      reason in the closing body and does NOT commit.
 *
 * **Reuse, not reinvention (LM4 — zero new packages):**
 *   - `createIssue` / `updateIssue` from `@/lib/inbox/issues` (Phase 17).
 *   - `commitAndPush` from `@/lib/github/write` (Phase 12).
 *   - `getInstallationOctokit` from `@/lib/github-app` (App identity, OD-5).
 *
 * **LM8 (no bare Octokit):** the only GitHub access here is via the Phase 17 /
 * Phase 12 lib-gates (which wrap `withFreshToken` / the installation token) plus
 * the App-identity Octokit handed straight to `commitAndPush`. No route or this
 * module ever constructs a bare `new Octokit(...)`.
 *
 * **Audit (T-18-18):** `module_share_*` audit rows are emitted at the ROUTE
 * layer (18-05 routes), matching the Phase 17 contract where the inbox lib-gate
 * owns its own `inbox_item_*` rows. This module does not re-emit those.
 */

import { createIssue, updateIssue } from '@/lib/inbox/issues';
import { commitAndPush } from '@/lib/github/write';
import { getInstallationOctokit } from '@/lib/github-app';
import { CANONICAL_MODULE_REPO } from '@/lib/modules/registry';
import Account from '@/models/Account';
import type { AccountDocument } from '@/models/Account';

// ─────────────────────────────────────────────────────────────────────────────
// Canonical repo owner/name (derived from CANONICAL_MODULE_REPO = "owner/name")
// ─────────────────────────────────────────────────────────────────────────────

const [CANONICAL_OWNER, CANONICAL_NAME] = CANONICAL_MODULE_REPO.split('/') as [
  string,
  string,
];

/** Sub-folders that may receive shared content (matches the first-party modules). */
export type ShareSubfolder = 'guides' | 'resources';

// ─────────────────────────────────────────────────────────────────────────────
// Error classes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Thrown when no host-role Account exists, so a share-publicly request cannot be
 * assigned to an admin (Pitfall 8). Routes map this to 412 `no_admin_configured`.
 */
export class NoAdminConfiguredError extends Error {
  constructor() {
    super('no_admin_configured: no host-role account exists to receive the share request');
    this.name = 'NoAdminConfiguredError';
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// resolveHostAssignees
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resolve the set of host-admin GitHub logins to assign a share-publicly inbox
 * item to (OD-4). Queries `Account.find({ role: 'host' })` and maps to logins.
 *
 * If `preferCreatedBy` is itself a host, its login is moved to the front of the
 * list so a project-context-aware caller can bias toward the project owner; it
 * is never duplicated. If zero hosts exist, throws `NoAdminConfiguredError`
 * (Pitfall 8).
 */
export async function resolveHostAssignees(opts?: {
  preferCreatedBy?: AccountDocument;
}): Promise<string[]> {
  const hosts = await Account.find({ role: 'host' }).lean<
    Array<{ github_login: string }>
  >();
  const logins = (hosts ?? [])
    .map((h) => h.github_login)
    .filter((l): l is string => typeof l === 'string' && l.length > 0);

  if (logins.length === 0) {
    throw new NoAdminConfiguredError();
  }

  const preferred = (
    opts?.preferCreatedBy as unknown as { role?: string; github_login?: string } | undefined
  );
  if (
    preferred &&
    preferred.role === 'host' &&
    typeof preferred.github_login === 'string' &&
    logins.includes(preferred.github_login)
  ) {
    return [
      preferred.github_login,
      ...logins.filter((l) => l !== preferred.github_login),
    ];
  }

  return logins;
}

// ─────────────────────────────────────────────────────────────────────────────
// shareContentPublicly
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Open a host-assigned PC-03 inbox item on the canonical module repo requesting
 * that `contentTitle` / `contentBody` be published under `targetSubfolder`
 * (C-28). Reuses the Phase 17 `createIssue` lib-gate.
 *
 * Returns `{ issue_number, html_url }` — the route surfaces the URL so the
 * requester can follow the request thread.
 */
export async function shareContentPublicly(args: {
  account: AccountDocument;
  moduleId: string;
  contentTitle: string;
  contentBody: string;
  targetSubfolder: ShareSubfolder;
  /** Optional project-owner bias for host-assignee resolution (OD-4). */
  preferCreatedBy?: AccountDocument;
}): Promise<{ issue_number: number; html_url: string }> {
  const assignees = await resolveHostAssignees({ preferCreatedBy: args.preferCreatedBy });

  const body = [
    `**Share-publicly request** for module \`${args.moduleId}\`.`,
    '',
    `**Target:** \`${args.targetSubfolder}/\` in \`${CANONICAL_MODULE_REPO}\`.`,
    '',
    '---',
    '',
    args.contentBody,
  ].join('\n');

  const result = await createIssue({
    owner: CANONICAL_OWNER,
    name: CANONICAL_NAME,
    account: args.account,
    title: `Share publicly: ${args.contentTitle}`,
    body,
    labels: ['share-publicly', args.moduleId],
    assignees,
  });

  return { issue_number: result.issue_number, html_url: result.html_url };
}

// ─────────────────────────────────────────────────────────────────────────────
// acceptShareRequest
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Host admin accepts a share-publicly request: commit the content into the
 * canonical repo sub-folder via the App-identity write path (OD-5), then close
 * the inbox item.
 *
 * `targetPath` MUST live under the module's sub-folder (`guides/` or
 * `resources/`) — the route validates the `target_subfolder` enum + path prefix
 * (T-18-17). The commit uses the installation Octokit (`getInstallationOctokit`)
 * so the canonical commit is bot-attributed; `commitAndPush` accepts that
 * Octokit instance directly.
 */
export async function acceptShareRequest(args: {
  adminAccount: AccountDocument;
  inboxNumber: number;
  targetPath: string;
  content: string;
  commitMessage: string;
}): Promise<{ commit_sha: string; content_sha: string }> {
  // App-identity Octokit for the canonical commit (OD-5).
  const installation = await getInstallationOctokit();

  const commit = await commitAndPush({
    owner: CANONICAL_OWNER,
    name: CANONICAL_NAME,
    path: args.targetPath,
    content: args.content,
    message: args.commitMessage,
    octokit: installation,
    account: args.adminAccount,
  });

  // Close the inbox item via the admin's user path (Phase 17 lib-gate).
  await updateIssue({
    owner: CANONICAL_OWNER,
    name: CANONICAL_NAME,
    account: args.adminAccount,
    issueNumber: args.inboxNumber,
    state: 'closed',
  });

  return commit;
}

// ─────────────────────────────────────────────────────────────────────────────
// denyShareRequest
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Host admin denies a share-publicly request: close the inbox item with the
 * reason recorded in the closing body. Performs NO commit (T-18-17 — denial
 * never writes to the canonical repo).
 */
export async function denyShareRequest(args: {
  adminAccount: AccountDocument;
  inboxNumber: number;
  reason: string;
}): Promise<void> {
  await updateIssue({
    owner: CANONICAL_OWNER,
    name: CANONICAL_NAME,
    account: args.adminAccount,
    issueNumber: args.inboxNumber,
    state: 'closed',
    body: `**Share request denied.**\n\nReason: ${args.reason}`,
  });
}
