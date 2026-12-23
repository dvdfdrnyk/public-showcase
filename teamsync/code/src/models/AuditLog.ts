import mongoose, { Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';
import { RANGE, TEXT } from '@/lib/limits';
import { GITHUB_LIMITS, wholeNumber } from './validators';

/**
 * Sentinel ObjectId used in AuditLog rows where the actor is the system
 * (e.g., OAuth sign-in failed before any Account could be created — see
 * D-NEW-2 not-in-org and D-NEW-4 no-verified-email rejection paths).
 *
 * `.populate('account_id')` will return null on these rows. CISO query writers
 * MUST explicitly filter on or include this sentinel value. See SETUP.md
 * "AuditLog query reference" section (added in Plan 10-05).
 *
 * Deferred to v2.1+: replace sentinel with a reserved system Account doc
 * (tracked at .planning/todos/pending/2026-05-21-v21-auditlog-system-actor-account.md).
 *
 * Decisions: D-NEW-2, D-NEW-4, D-NEW-8.
 */
export const SYSTEM_ACTOR_ID = '000000000000000000000000';

/**
 * Action enum (originally 10 values per D-09 + D-NEW-2 + D-NEW-4; widened to 14
 * by Phase 11 Plan 11-01 per CONTEXT D-17 + RESEARCH Q9).
 *
 * Phase 11 additions (append-only — existing 10 values untouched):
 *   - 'convention_deviation_observed' — emitted when a repo's structure deviates
 *     from the canonical profile preset (CONTEXT D-17 + D-19).
 *   - 'team_sync_yml_invalid' — emitted when `.team-sync.yml` fails parse / schema
 *     validation; render falls back to profile default + banner (D-10 + D-11).
 *   - 'team_sync_yml_unknown_key' — emitted when `.team-sync.yml` has a nested
 *     unknown key (WARN-severity; render proceeds with override applied, D-10).
 *   - 'github_rate_limit_reached' — emitted once-per-hour-bucket when the GitHub
 *     API returns 403 rate-limit or x-ratelimit-remaining < 100 (D-03 + RESEARCH Q8).
 *
 * **System-originated events:** For Phase 11 actions like `github_rate_limit_reached`
 * fired during a scheduled background fetch where no end-user session exists, the
 * caller passes a synthetic `account_id` (the host account's `_id`) — same approach
 * Phase 10 took for system-originated events. SYSTEM_ACTOR_ID stays reserved for
 * the OAuth pre-Account-creation rejection paths (D-NEW-2 / D-NEW-4).
 *
 * Phase 14 (Plan 14-01) may further extend this enum with bounce / complaint /
 * auto_suppressed / email_unsuppressed / anthropic_unavailable_fallback — that
 * is Phase 14's responsibility, not Phase 11's.
 */
export type AuditLogAction =
  | 'oauth_signin'
  | 'oauth_signin_failed_not_in_org' // D-NEW-2 — org-gate rejection
  | 'oauth_signin_failed_no_verified_email' // D-NEW-4 — missing primary verified email
  | 'oauth_token_refresh'
  | 'oauth_link' // D-NEW-1 — v1 claim flow completion
  | 'oauth_unlink'
  | 'git_commit'
  | 'git_push'
  | 'repo_link'
  | 'repo_unlink'
  // --- Phase 11 additions (Plan 11-01 per D-17 + RESEARCH Q9) ---
  | 'convention_deviation_observed'
  | 'team_sync_yml_invalid'
  | 'team_sync_yml_unknown_key'
  | 'github_rate_limit_reached'
  // --- Phase 12 additions (Plan 12-01 per D-22 + D-NEW-12-A) ---
  | 'git_commit_pushed' // commitAndPush success (D-22)
  | 'merge_resolved_via_autopull' // pullAndMerge clean three-way merge (D-22)
  | 'text_conflict_unresolved' // pullAndMerge produced standard markers (D-09 + D-22)
  | 'digest_committed' // digest-git wrote weekly digest commit (D-22)
  | 'digest_skipped_no_activity' // digest-git skipped emission, no activity (D-22)
  | 'digest_commit_failed' // digest-git push failed (D-22)
  | 'git_file_deleted' // deleteFile success (D-17 + D-22)
  | 'git_rename' // route-level rename audit covering delete-of-old + create-of-new (D-NEW-12-A)
  // --- Phase 14 additions (Plan 14-01 T01-4 per D-NEW-14-C) ---
  | 'bounce' // SES hard/transient bounce event (Lambda writer; D-12 + D-14)
  | 'complaint' // SES complaint event (zero-tolerance; D-14)
  | 'auto_suppressed' // Lambda set account.email_suppressed=true (D-14 + D-15)
  | 'email_unsuppressed' // Admin removed suppression via /api/admin/email-events/[id]/unsuppress (D-16)
  | 'anthropic_unavailable_fallback' // auto-detect emitted fallback synopsis (D-18)
  // --- Phase 15 additions (Plan 15-01 per D-11 + D-12 + D-13) ---
  | 'cron_fired_auto_detect' // scheduler.ts ran auto-detect (real or dry-run)
  | 'cron_fired_morning_digest' // scheduler.ts ran morning digest
  | 'cron_fired_reset_today' // scheduler.ts ran midnight reset (action name uses semantic "reset_today" per D-11 even though scheduler log says "midnight reset")
  | 'cron_fired_upload_sweep' // scheduler.ts ran the daily sweep of unattached uploads (jobs/upload-sweep.ts)
  | 'cron_manually_triggered' // /api/admin/cron-fire invocation (D-10)
  | 'bootstrap_failed' // server.ts caught bootstrap exception → persisted SystemConfig.bootstrap_failed (D-13)
  | 'bootstrap_recovered' // /api/admin/rebootstrap OR server.ts success after prior failure (D-13)
  | 'health_check_failed' // /api/health 503 path with debounced audit emission (D-12)
  // --- Phase 16 additions (Plan 16-01 per D-19) ---
  | 'project_imported' // /api/projects/import success — repo linked via import flow (Plan 16-02)
  | 'legacy_yml_profile_warning' // /structure consumed v1-schema yml + legacy `profile:` field (D-10a)
  // --- Phase 17 additions (Plan 17-01 per INBOX-01..09) ---
  | 'inbox_item_created' // Issue created via team-sync inbox UI (PC-03)
  | 'inbox_item_updated' // Issue body/labels/assignees mutated via team-sync
  | 'inbox_item_closed' // Issue transitioned to state=closed via team-sync
  | 'inbox_item_reopened' // Issue transitioned from state=closed back to open via team-sync
  | 'context_file_attached' // context_files frontmatter list gained a path entry
  | 'context_file_detached' // context_files frontmatter list lost a path entry
  // --- Phase 18 additions (Plan 18-01 per MODULE-01..12) ---
  | 'module_installed' // a module was installed for an account (paste-URL or first-party)
  | 'module_enabled' // an installed module was enabled (navbar entry surfaced)
  | 'module_disabled' // an installed module was disabled (navbar entry hidden)
  | 'module_scope_granted' // a permission scope was granted via the consent screen
  | 'module_content_fetched' // a content module fetched its canonical sub-folder
  | 'module_share_requested' // share-publicly created a PC-03 inbox item (C-28)
  | 'module_share_accepted' // host admin accepted a share-publicly request → canonical commit
  | 'module_share_denied' // host admin denied a share-publicly request
  // --- Phase 19 additions (Plan 19-01 per WIKI-04..08) ---
  | 'wikilink_index_built' // WikilinkIndex (re)built for a {repo, ref} (WIKI-04/05)
  | 'wikilink_index_oversized' // index exceeded the size guard; truncated best-effort (OPEN-4)
  | 'obsidian_gitignore_written' // .obsidian/ added to .gitignore per obsidian_commit_mode (WIKI-08)
  // --- Phase 21 additions (Plan 21-09, wiring the Plan 21-04 anomaly signal) ---
  | 'machine_rate_anomaly_detected' // machine-rate-limit.ts volume-anomaly flip (SR-13; durable leg of the confirmed AuditLog+CloudWatch anomaly channel, 03-Sign-Off-Review.md Appendix)
  // --- Spec step 4/5: Settings → Demo access (the host acting; target_path is
  // `demo-code/<internal id>`, never the code or its label) ---
  | 'demo_code_created'
  | 'demo_code_swapped'
  | 'demo_code_suspended'
  | 'demo_code_reactivated';

/**
 * AuditAction — alias re-export consumed by `code/src/lib/audit.ts` and other
 * call-site type guards. Kept in sync with AuditLogAction so widening this enum
 * automatically widens the audit lib's accepted-input type.
 */
export type AuditAction = AuditLogAction;

const AUDIT_LOG_ACTIONS: AuditLogAction[] = [
  'oauth_signin',
  'oauth_signin_failed_not_in_org',
  'oauth_signin_failed_no_verified_email',
  'oauth_token_refresh',
  'oauth_link',
  'oauth_unlink',
  'git_commit',
  'git_push',
  'repo_link',
  'repo_unlink',
  // Phase 11 additions (append-only)
  'convention_deviation_observed',
  'team_sync_yml_invalid',
  'team_sync_yml_unknown_key',
  'github_rate_limit_reached',
  // Phase 12 additions (Plan 12-01 per D-22 + D-NEW-12-A)
  'git_commit_pushed',
  'merge_resolved_via_autopull',
  'text_conflict_unresolved',
  'digest_committed',
  'digest_skipped_no_activity',
  'digest_commit_failed',
  'git_file_deleted',
  'git_rename',
  // Phase 14 additions (Plan 14-01 T01-4 per D-NEW-14-C)
  'bounce',
  'complaint',
  'auto_suppressed',
  'email_unsuppressed',
  'anthropic_unavailable_fallback',
  // Phase 15 additions (Plan 15-01 per D-11 + D-12 + D-13)
  'cron_fired_auto_detect',
  'cron_fired_morning_digest',
  'cron_fired_reset_today',
  'cron_fired_upload_sweep',
  'cron_manually_triggered',
  'bootstrap_failed',
  'bootstrap_recovered',
  'health_check_failed',
  // Phase 16 additions (Plan 16-01 per D-19)
  'project_imported',
  'legacy_yml_profile_warning',
  // --- Phase 17 additions (Plan 17-01 per INBOX-01..09) ---
  'inbox_item_created',
  'inbox_item_updated',
  'inbox_item_closed',
  'inbox_item_reopened',
  'context_file_attached',
  'context_file_detached',
  // --- Phase 18 additions (Plan 18-01 per MODULE-01..12) ---
  'module_installed',
  'module_enabled',
  'module_disabled',
  'module_scope_granted',
  'module_content_fetched',
  'module_share_requested',
  'module_share_accepted',
  'module_share_denied',
  // --- Phase 19 additions (Plan 19-01 per WIKI-04..08) ---
  'wikilink_index_built',
  'wikilink_index_oversized',
  'obsidian_gitignore_written',
  // --- Phase 21 additions (Plan 21-09) ---
  'machine_rate_anomaly_detected',
  // --- Spec step 4/5: Settings → Demo access ---
  'demo_code_created',
  'demo_code_swapped',
  'demo_code_suspended',
  'demo_code_reactivated',
];

/**
 * Deviation classifications for `convention_deviation_observed` rows
 * (CONTEXT D-17). Includes `tree_truncated` from RESEARCH Q6's defensive
 * handling of GitHub Trees API truncation responses.
 */
export type AuditLogDeviationType =
  | 'unexpected_file'
  | 'missing_required_file'
  | 'unknown_section_path'
  | 'frontmatter_missing'
  | 'frontmatter_invalid'
  | 'tree_truncated';

export interface AuditLogDocument {
  account_id: mongoose.Types.ObjectId;
  /** Who did it, when that isn't account_id (e.g. a host acting on a member's account). */
  actor_account_id?: mongoose.Types.ObjectId;
  action: AuditLogAction;
  repo?: { owner: string; name: string };
  target_path?: string;
  branch?: string;
  sha?: string;
  timestamp: Date;
  success: boolean;
  error_message?: string;
  http_status?: number;
  // --- Phase 11 optional fields (Plan 11-01 per D-17 + RESEARCH Q9) ---
  /** Classification for `convention_deviation_observed` rows (D-17). */
  deviation_type?: AuditLogDeviationType;
  /** What the profile/spec expected (e.g., 'contacts/ folder'). */
  expected?: string;
  /** What was actually observed (e.g., 'contact-list.md at repo root'). */
  actual?: string;
  /** When the GitHub rate-limit window resets (D-03; `github_rate_limit_reached` only). */
  rate_limit_resets_at?: Date;
  /** Specific YAML parse/validation error message (D-11; `team_sync_yml_invalid` only). */
  yml_error_message?: string;
  // --- Phase 12 optional fields (Plan 12-01 per D-22 + D-NEW-12-A + RESEARCH Q8) ---
  /** Bot merge-commit sha emitted by pullAndMerge clean-merge path (D-07). */
  merge_sha?: string;
  /** Number of `<<<<<<<` blocks in returned merged content. */
  conflict_count?: number;
  /** Commit message body recorded on commit-push / digest rows (D-02). */
  commit_message?: string;
  /** Project count included in digest-commit rows (D-22). */
  digest_project_count?: number;
  /** Why a digest emission was skipped. */
  digest_skip_reason?: 'zero_activity' | 'rate_limited' | 'permission_denied';
  /** Source path on rename rows (target_path carries the new path; D-NEW-12-A). */
  from_path?: string;
  // --- Phase 15 optional fields (Plan 15-01 per D-11 + D-12 + D-13) ---
  /** True when the cron was invoked in dry-run mode (D-09). */
  dry_run?: boolean;
  /** Which cron was manually triggered (D-10 cron_manually_triggered only). */
  cron_name?: 'auto-detect' | 'morning-digest' | 'reset-today';
  /** Bootstrap-failure detail captured on bootstrap_failed / bootstrap_recovered rows (D-13). */
  bootstrap_failed_detail?: { error_message?: string; at?: Date };
  /** Reason classification for health_check_failed rows (D-12). */
  health_check_reason?: 'db_disconnected' | 'db_connect_failed' | 'bootstrap_failed';
  // --- Phase 17 (PC-03) fields (inbox_item_* / context_file_* / module_share_* rows) ---
  /** Issue number the row is about. */
  inbox_issue_number?: number;
  /** The issue's public GitHub URL. */
  inbox_issue_url?: string;
  /** Repo-relative path of the context file attached or detached. */
  context_file_path?: string;
  // --- Phase 18 (PC-04) fields (module_* rows) ---
  /** The module's id (e.g. 'org.example.guides'). */
  module_id?: string;
  /** The scope a module_scope_granted row is about (e.g. 'read.repos'). */
  module_scope?: string;
}

/**
 * The longest each text field of a row may be (lib/limits.ts). recordAudit
 * (lib/audit.ts) cuts every value to these before it writes, so a row is
 * never lost to a validator; the schema below carries the same values.
 */
export const AUDIT_TEXT_LIMITS = {
  target_path: TEXT.repoPath,
  from_path: TEXT.repoPath,
  branch: GITHUB_LIMITS.ref,
  sha: TEXT.auditText,
  merge_sha: TEXT.auditText,
  error_message: TEXT.auditText,
  expected: TEXT.auditText,
  actual: TEXT.auditText,
  yml_error_message: TEXT.auditText,
  commit_message: TEXT.commitMessage,
  inbox_issue_url: TEXT.url,
  context_file_path: TEXT.contextPath,
  module_id: TEXT.moduleId,
  module_scope: TEXT.auditText,
} as const satisfies Partial<Record<keyof AuditLogDocument, number>>;

/** The same for the `repo` and `bootstrap_failed_detail` sub-objects. */
export const AUDIT_REPO_LIMITS = { owner: GITHUB_LIMITS.login, name: GITHUB_LIMITS.repoName } as const;
export const AUDIT_BOOTSTRAP_ERROR_LIMIT = TEXT.auditText;

const RepoSubSchema = new Schema<{ owner: string; name: string }>(
  {
    owner: { type: String, required: true, maxlength: AUDIT_REPO_LIMITS.owner },
    name: { type: String, required: true, maxlength: AUDIT_REPO_LIMITS.name },
  },
  { _id: false },
);

const AUDIT_LOG_DEVIATION_TYPES: AuditLogDeviationType[] = [
  'unexpected_file',
  'missing_required_file',
  'unknown_section_path',
  'frontmatter_missing',
  'frontmatter_invalid',
  'tree_truncated',
];

const AuditLogSchema = new Schema<AuditLogDocument>({
  account_id: { type: Schema.Types.ObjectId, ref: 'Account', required: true },
  actor_account_id: { type: Schema.Types.ObjectId, ref: 'Account', required: false },
  action: { type: String, enum: AUDIT_LOG_ACTIONS, required: true },
  repo: { type: RepoSubSchema, required: false },
  target_path: { type: String, required: false, maxlength: AUDIT_TEXT_LIMITS.target_path },
  branch: { type: String, required: false, maxlength: AUDIT_TEXT_LIMITS.branch },
  sha: { type: String, required: false, maxlength: AUDIT_TEXT_LIMITS.sha },
  timestamp: { type: Date, required: true },
  success: { type: Boolean, required: true },
  error_message: { type: String, required: false, maxlength: AUDIT_TEXT_LIMITS.error_message },
  http_status: { type: Number, required: false },
  // --- Phase 11 optional fields (Plan 11-01 per D-17 + RESEARCH Q9) ---
  deviation_type: { type: String, enum: AUDIT_LOG_DEVIATION_TYPES, required: false },
  expected: { type: String, required: false, maxlength: AUDIT_TEXT_LIMITS.expected },
  actual: { type: String, required: false, maxlength: AUDIT_TEXT_LIMITS.actual },
  rate_limit_resets_at: { type: Date, required: false },
  yml_error_message: { type: String, required: false, maxlength: AUDIT_TEXT_LIMITS.yml_error_message },
  // --- Phase 12 optional fields (Plan 12-01 per D-22 + D-NEW-12-A) ---
  merge_sha: { type: String, required: false, maxlength: AUDIT_TEXT_LIMITS.merge_sha },
  conflict_count: { type: Number, required: false },
  commit_message: { type: String, required: false, maxlength: AUDIT_TEXT_LIMITS.commit_message },
  digest_project_count: { type: Number, required: false },
  digest_skip_reason: {
    type: String,
    enum: ['zero_activity', 'rate_limited', 'permission_denied'],
    required: false,
  },
  from_path: { type: String, required: false, maxlength: AUDIT_TEXT_LIMITS.from_path },
  // --- Phase 15 optional fields (Plan 15-01 per D-11 + D-12 + D-13) ---
  dry_run: { type: Boolean, required: false },
  cron_name: {
    type: String,
    enum: ['auto-detect', 'morning-digest', 'reset-today'],
    required: false,
  },
  bootstrap_failed_detail: {
    error_message: { type: String, required: false, maxlength: AUDIT_BOOTSTRAP_ERROR_LIMIT },
    at: { type: Date, required: false },
  },
  health_check_reason: {
    type: String,
    enum: ['db_disconnected', 'db_connect_failed', 'bootstrap_failed'],
    required: false,
  },
  // --- Phase 17/18 fields recordAudit always passed but strict mode dropped ---
  inbox_issue_number: {
    type: Number,
    required: false,
    min: RANGE.issueNumber.min,
    max: RANGE.issueNumber.max,
    validate: wholeNumber,
  },
  inbox_issue_url: { type: String, required: false, maxlength: AUDIT_TEXT_LIMITS.inbox_issue_url },
  context_file_path: { type: String, required: false, maxlength: AUDIT_TEXT_LIMITS.context_file_path },
  module_id: { type: String, required: false, maxlength: AUDIT_TEXT_LIMITS.module_id },
  module_scope: { type: String, required: false, maxlength: AUDIT_TEXT_LIMITS.module_scope },
});

// D-09: query indexes for CISO review surface.
AuditLogSchema.index({ account_id: 1, timestamp: -1 });
AuditLogSchema.index({ 'repo.owner': 1, 'repo.name': 1, timestamp: -1 });
// D-09: 365-day TTL on timestamp — diverges from RequestLog's 90-day retention.
AuditLogSchema.index({ timestamp: 1 }, { expireAfterSeconds: 31536000 });

const AuditLog = scopedModel(
  mongoose.models.AuditLog ?? mongoose.model<AuditLogDocument>('AuditLog', AuditLogSchema),
);

export default AuditLog;
