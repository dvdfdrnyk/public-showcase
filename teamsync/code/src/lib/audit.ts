import mongoose from 'mongoose';
import { connectDB } from './db';
import { RANGE } from './limits';
import AuditLog, {
  AUDIT_BOOTSTRAP_ERROR_LIMIT,
  AUDIT_REPO_LIMITS,
  AUDIT_TEXT_LIMITS,
  AuditLogAction,
  AuditLogDeviationType,
} from '@/models/AuditLog';
import { clipText } from '@/models/validators';

/**
 * AuditAction — re-exported from `@/models/AuditLog` so the schema-level enum
 * (Phase 10 baseline + Phase 11 widening per D-17 / RESEARCH Q9) is the single
 * source of truth. Plan 11-01 widened the model-side enum to 14 actions
 * (added: `convention_deviation_observed`, `team_sync_yml_invalid`,
 * `team_sync_yml_unknown_key`, `github_rate_limit_reached`). This module
 * mirrors that union via the re-export so call sites get TypeScript-level
 * validation matching the runtime Mongoose enum.
 *
 * Phase 14 may further extend the enum via Plan 14-01 — that responsibility
 * lives in `@/models/AuditLog`, not here.
 */
export type AuditAction = AuditLogAction;

/**
 * Input to recordAudit().
 *
 * `account_id` accepts a string for the SYSTEM_ACTOR_ID sentinel literal pattern (D-NEW-8):
 * callers that have no Account doc (e.g., D-NEW-2 org-gate rejection before any v1/v2
 * lookup, or D-NEW-4 no-verified-email rejection) pass `SYSTEM_ACTOR_ID` from
 * `@/models/AuditLog`. recordAudit() coerces the string into an ObjectId before insert.
 *
 * **Phase 11 fields (Plan 11-01 / 11-02 per D-17 + D-11 + D-03 + RESEARCH Q9):**
 *   - `deviation_type` / `expected` / `actual` — for `convention_deviation_observed`
 *     rows (D-17 + D-19; emitter throttles per (repo, type, actual, hour-bucket)).
 *   - `rate_limit_resets_at` — for `github_rate_limit_reached` rows (D-03 + RESEARCH Q8).
 *   - `yml_error_message` — for `team_sync_yml_invalid` rows (D-11; carries the
 *     human-readable error rendered in the InvalidYmlBanner).
 * All Phase 11 fields are optional — existing Phase 10 call sites are unaffected.
 */
export interface RecordAuditInput {
  account_id: mongoose.Types.ObjectId | string;
  action: AuditAction;
  repo?: { owner: string; name: string };
  target_path?: string;
  branch?: string;
  sha?: string;
  success: boolean;
  error_message?: string;
  http_status?: number;
  // --- Phase 11 optional fields (Plan 11-01 schema + Plan 11-02 emitters) ---
  /** Deviation classification for `convention_deviation_observed` rows (D-17). */
  deviation_type?: AuditLogDeviationType;
  /** What the profile/spec expected (e.g., 'contacts/ folder'). */
  expected?: string;
  /** What was actually observed (e.g., 'contact-list.md at repo root'). */
  actual?: string;
  /** When the GitHub rate-limit window resets (D-03; `github_rate_limit_reached` only). */
  rate_limit_resets_at?: Date;
  /** Specific YAML parse/validation error message (D-11; `team_sync_yml_invalid` only). */
  yml_error_message?: string;
  // --- Phase 12 optional fields (Plan 12-01 per D-22 + D-NEW-12-A) ---
  /** Bot merge-commit sha for `merge_resolved_via_autopull` rows (D-07). */
  merge_sha?: string;
  /** Number of unresolved `<<<<<<<` blocks for `text_conflict_unresolved` rows (D-09). */
  conflict_count?: number;
  /** Commit message body for `git_commit_pushed` / `digest_committed` rows (D-02). */
  commit_message?: string;
  /** Project count included in a `digest_committed` row (D-22). */
  digest_project_count?: number;
  /** Skip reason for `digest_skipped_no_activity` rows (D-22). */
  digest_skip_reason?: 'zero_activity' | 'rate_limited' | 'permission_denied';
  /** Source path for `git_rename` rows; `target_path` carries the new path (D-NEW-12-A). */
  from_path?: string;
  // --- Phase 15 optional fields (Plan 15-01 per D-11 + D-12 + D-13) ---
  /** True when a cron firing was invoked in dry-run mode (D-09). */
  dry_run?: boolean;
  /** Which cron was manually triggered (used by cron_manually_triggered rows, D-10). */
  cron_name?: 'auto-detect' | 'morning-digest' | 'reset-today';
  /** Bootstrap-failure detail captured on bootstrap_failed / bootstrap_recovered rows (D-13). */
  bootstrap_failed_detail?: { error_message?: string; at?: Date };
  /** Reason classification for health_check_failed rows (D-12). */
  health_check_reason?: 'db_disconnected' | 'db_connect_failed' | 'bootstrap_failed';
  // --- Phase 17 (PC-03) optional fields ---
  /** Issue number for inbox_item_* / context_file_* rows. */
  inbox_issue_number?: number;
  /** Public GitHub Issue URL (e.g., https://github.com/owner/name/issues/N). */
  inbox_issue_url?: string;
  /** Repo-relative path of the context file attached/detached. */
  context_file_path?: string;
  // --- Phase 18 (PC-04) optional fields ---
  /** Module slug for module lifecycle rows (e.g. 'org.example.guides'). */
  module_id?: string;
  /** Scope string involved in a module consent/grant row (e.g. 'read.repos'). */
  module_scope?: string;
}

/**
 * `input` made to fit the AuditLog schema, so a row is never lost to a
 * validator: every text value cut to its column's limit (AUDIT_TEXT_LIMITS,
 * from lib/limits.ts; paths, commit messages and third-party text can be
 * longer), and an issue number that is not a whole number in RANGE.issueNumber
 * left out. Everything else is passed through as is.
 */
export function boundAuditInput(input: RecordAuditInput): RecordAuditInput {
  const out: RecordAuditInput = { ...input };
  const fields = out as unknown as Record<string, unknown>;
  for (const [field, max] of Object.entries(AUDIT_TEXT_LIMITS)) {
    const value = fields[field];
    if (typeof value === 'string') fields[field] = clipText(value, max);
  }
  if (out.repo) {
    const { owner, name } = out.repo;
    out.repo = {
      owner: typeof owner === 'string' ? clipText(owner, AUDIT_REPO_LIMITS.owner) : owner,
      name: typeof name === 'string' ? clipText(name, AUDIT_REPO_LIMITS.name) : name,
    };
  }
  if (typeof out.bootstrap_failed_detail?.error_message === 'string') {
    out.bootstrap_failed_detail = {
      ...out.bootstrap_failed_detail,
      error_message: clipText(out.bootstrap_failed_detail.error_message, AUDIT_BOOTSTRAP_ERROR_LIMIT),
    };
  }
  if (out.inbox_issue_number !== undefined) {
    const n = out.inbox_issue_number;
    if (!Number.isSafeInteger(n) || n < RANGE.issueNumber.min || n > RANGE.issueNumber.max) {
      delete out.inbox_issue_number;
    }
  }
  return out;
}

/**
 * Records an audit event via dual-write: MongoDB AuditLog + structured console.log.
 *
 * **NEVER THROWS** (per D-NEW-7, resolves HIGH-4): On DB write failure, emits a
 * console.log line with `dual_write_failed: true` flag so CloudWatch metric filters
 * (Phase 15) can alarm on lost rows. Sign-in, write paths, and OAuth flows are
 * therefore robust to transient MongoDB blips.
 *
 * Rationale: Under the OAuth-only direction (post-plan-check revision), sign-in is the
 * SOLE auth path. A MongoDB blip during recordAudit MUST NOT lock the entire team out.
 * CloudWatch logs ARE the audit record; MongoDB is the queryable index. SOC2/CISO
 * evidence preserved via the dual-write design — a flag in the structured log
 * identifies dropped rows.
 *
 * For no-Account failure cases (e.g., `oauth_signin_failed_not_in_org` per D-NEW-2,
 * `oauth_signin_failed_no_verified_email` per D-NEW-4), callers pass `SYSTEM_ACTOR_ID`
 * as `account_id`. See SETUP.md "AuditLog query reference" section
 * (added by Plan 10-05 SETUP.md addendum per D-NEW-8).
 *
 * **Centralization rule (per `lib/notifications.ts` pattern):** This module is the SOLE
 * caller of `AuditLog.create()`. Routes/jobs MUST NOT call `AuditLog.create(...)`
 * directly — always go through `recordAudit()` so both the DB write AND the structured
 * console.log emission happen atomically.
 *
 * **Caller contract:** Callers no longer need to wrap `recordAudit()` in try/catch;
 * the function swallows all errors internally. Pre-revision Plan 10-03 had a wrapping
 * try/catch around `recordAudit`; under D-NEW-7 that wrapper is redundant and SHOULD
 * be removed during Plan 10-03 implementation.
 */
export async function recordAudit(input: RecordAuditInput): Promise<void> {
  let bounded = input;
  try {
    bounded = boundAuditInput(input);
  } catch {
    // Never throws (D-NEW-7): the row goes as given and the schema decides.
  }
  const auditDoc = {
    ...bounded,
    account_id:
      typeof input.account_id === 'string'
        ? new mongoose.Types.ObjectId(input.account_id)
        : input.account_id,
    timestamp: new Date(),
  };

  try {
    await connectDB();
    const doc = await AuditLog.create(auditDoc);
    // Success path: DB row written. Emit structured log for CloudWatch metric filters.
    try {
      console.log(JSON.stringify({ tag: 'audit', ...doc.toObject() }));
    } catch {
      // console.log failure cannot block; swallow.
    }
  } catch (err) {
    // DB write failed. Emit `dual_write_failed: true` flag so CloudWatch alarms catch it.
    // DO NOT THROW — caller (sign-in callback, write path) must continue (D-NEW-7).
    try {
      console.log(
        JSON.stringify({
          tag: 'audit',
          ...auditDoc,
          dual_write_failed: true,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    } catch {
      // Even console.log failed — last-resort silent drop. Caller proceeds.
    }
  }
}
