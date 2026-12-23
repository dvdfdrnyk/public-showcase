import mongoose, { Document, Schema } from 'mongoose';
import { scopedModel } from '@/lib/demo-db';
import { COUNT, RANGE, TEXT } from '@/lib/limits';
import { GITHUB_LIMITS, maxItems, wholeNumber } from './validators';

/** The preload cap the settings route clamps to (lib/limits.ts has no value for it). */
const PRELOAD_MAX_PROJECTS = RANGE.preloadProjects;
/** The notification channels the settings page offers (the preferences route's list). */
const NOTIFICATION_CHANNELS = ['email', 'slack', 'in_app'] as const;

/**
 * v2 OAuth-only fields (D-NEW-5 + D-NEW-3 + D-NEW-1):
 *
 * `github_id`, `github_login`, `github_oauth_token_enc`, and
 * `github_oauth_refresh_token_enc` are typed as non-nullable on this interface
 * because every Account created under the OAuth-only direction (Plan 10-03
 * callback) populates them. They are declared `default: null` at the schema
 * level so existing v1 documents (predating the migration) continue to load
 * without a backfill migration — the runtime invariant is enforced by the
 * Plan 10-03 callback route, not the schema.
 *
 * Indexing notes:
 *   - `github_id` carries a sparse-unique index. It is left UNSET (absent —
 *     NOT defaulted to null) when there is no GitHub identity, so the sparse
 *     index excludes those docs and any number of them coexist; a numeric
 *     github_id is unique — the immutable v2 identity (D-NEW-5). (A `null`
 *     default would defeat the sparse index: present-null IS indexed, so 2+
 *     null docs would collide. See the schema field below.)
 *   - `github_login` carries a sparse (non-unique) index — usernames can
 *     change on GitHub, so uniqueness is unsafe.
 *
 * `password_hash` remains nullable (v1 baseline). `password_retired_at` is
 * stamped when the v1 claim flow (D-NEW-1) clears `password_hash` on first
 * OAuth callback matching an existing email.
 *
 * Secret fields (ACCOUNT_SECRET_FIELDS below) are `select: false`: no query
 * returns them unless it asks for them by name with `+field`, and only
 * src/lib/github-tokens.ts does that (for GitHub API calls and token refresh).
 * They are typed on AccountSecrets, not on AccountDocument, so code that reads
 * them off an ordinary account fails to compile.
 */

/**
 * Account fields that never leave the server, not even to the account's owner
 * or a host: the retired password hash, the two encrypted GitHub OAuth tokens,
 * and the old pre-JWT session `token`. Every one is `select: false` below.
 */
export const ACCOUNT_SECRET_FIELDS = [
  'password_hash',
  'github_oauth_token_enc',
  'github_oauth_refresh_token_enc',
  'token',
] as const;

export type AccountSecretField = (typeof ACCOUNT_SECRET_FIELDS)[number];

/** The secret fields, for the few server paths that load them explicitly. */
export interface AccountSecrets {
  password_hash: string | null;
  github_oauth_token_enc: string | null;
  github_oauth_refresh_token_enc: string | null;
  token?: string | null;
}

export interface AccountDocument extends Document {
  name: string;
  email: string;
  status: 'pending' | 'active' | 'suspended' | 'denied';
  // 'system' is reserved for the single seeded placeholder Account (see
  // lib/system-account.ts) that backs the AuditLog SYSTEM_ACTOR_ID sentinel.
  // It is always status:'suspended' and unreachable (resolveUserFromToken
  // rejects non-active accounts), and MUST be excluded from user-facing Account
  // lists via role:{$ne:'system'} (see getAllAccounts).
  role: 'host' | 'member' | 'system';
  tag_color: string;
  avatar_url: string | null;
  github_id: number;
  github_login: string;
  github_avatar_url: string | null;
  password_retired_at: Date | null;
  active_projects: mongoose.Types.ObjectId[];
  working_on_today: mongoose.Types.ObjectId[];
  pinned_projects: mongoose.Types.ObjectId[];
  // E-02: DB-persisted projects-list view preference (grid/table/list), so the
  // choice survives cross-device + the client Router Cache on nav-away-and-back.
  // Optional here because .lean() reads (getAllAccounts / getAuthedUser) skip
  // schema defaults, so pre-existing docs read back undefined → treated as 'grid'
  // at the point of use. Hydrated docs get the schema default below.
  view_preference?: 'grid' | 'table' | 'list';
  // E-06 Phase 2: per-user project-preload (cache-warming) preferences.
  // Optional here for the same reason as view_preference — .lean() reads skip
  // schema defaults, so pre-Phase-2 docs read back `undefined`. The warmer
  // (lib/warm/project-warmer.ts) resolves missing fields to the Phase-1
  // defaults at the point of use, so no backfill migration is needed. Defaults
  // below reproduce the exact Phase-1 hardcoded behavior (follows + contributor,
  // active-only, cap 6).
  preload_prefs?: {
    enabled: boolean;
    contributor: boolean;
    following: boolean;
    active_only: boolean;
    max_projects: number;
  };
  // Phase 21 SR-10: per-account opt-in gating whether THIS account's `email`
  // and `github_login` may be returned to a machine credential (an automated
  // caller acting on behalf of some OTHER team member). Default false;
  // settable only by the account holder (code/src/lib/actions, a later plan).
  // Optional here for the same reason as view_preference/preload_prefs above —
  // .lean() reads skip schema defaults, so every existing document reads back
  // `undefined`, which the machine-projection gate (plan 21-03 Task 2) treats
  // identically to `false`. This is deliberate: SR-10/G-10 forbid defaulting
  // the opt-in ON or backfilling it to true, and "absent reads as false" makes
  // that hold by construction — no backfill migration is needed or wanted.
  machine_access_opt_in?: boolean;
  notification_preferences: {
    daily_digest: boolean;
    digest_time: string;
    channels: string[];
    in_app_enabled: boolean;
    muted_projects: mongoose.Types.ObjectId[];
    notify_on: {
      thread_reply: boolean;
      thread_mention: boolean;
      auto_thread_created: boolean;
      project_added: boolean;
      project_removed: boolean;
      digest: boolean;
      account_pending: boolean;
    };
  };
  unread_count: number;
  email_suppressed: boolean;
  followed_projects: Array<{
    project_id: mongoose.Types.ObjectId;
    notify_on: {
      thread_reply: boolean;
      thread_mention: boolean;
      auto_thread_created: boolean;
      manual_thread_created: boolean;
      project_added: boolean;
      project_removed: boolean;
      digest: boolean;
    };
  }>;
  created_at: Date;
  updated_at: Date;
}

// The stored shape: an account plus its secret fields (select: false).
export type StoredAccount = AccountDocument & AccountSecrets;

const AccountSchema = new Schema<StoredAccount>(
  {
    // Limits (lib/limits.ts): the same as the routes'. Update validators run on
    // every update (lib/db.ts), so a `$set` of one of these is checked too.
    name: { type: String, required: true, trim: true, maxlength: TEXT.displayName },
    // No `lowercase`/`trim` setter: setters also rewrite query filters, and
    // sign-in looks an account up by the email GitHub answers with.
    email: { type: String, required: true, maxlength: TEXT.email },
    status: { type: String, enum: ['pending', 'active', 'suspended', 'denied'], required: true },
    // 'system' backs the reserved SYSTEM_ACTOR_ID placeholder Account only
    // (seeded by lib/system-account.ts → ensureSystemAccount). Real users are
    // only ever 'host' or 'member'; 'member' remains the default.
    role: { type: String, enum: ['host', 'member', 'system'], default: 'member' },
    // Secret: never selected by default (see ACCOUNT_SECRET_FIELDS). Password
    // sign-in is retired, so nothing reads it any more.
    password_hash: { type: String, default: null, select: false },
    // Secret: the old pre-JWT session token. Bootstrap and migrate-auth unset
    // it; declared only so a straggler is never selected by default.
    token: { type: String, select: false },
    tag_color: { type: String, default: '#3B82F6', match: /^#[0-9a-fA-F]{6}$/ },
    avatar_url: { type: String, default: null, maxlength: TEXT.avatarUrl },
    // NO `default: null` here. A sparse index skips ABSENT fields, not
    // present-but-null ones — defaulting to null would put every account
    // lacking a GitHub identity into the sparse-unique github_id index and
    // collide 2+ of them on { github_id: null } (index github_id_1). Leaving
    // it unset = absent = correctly excluded; real OAuth accounts always set
    // it (Plan 10-03 callback). Do not re-add a null default.
    github_id: { type: Number },
    github_login: { type: String, default: null, maxlength: GITHUB_LIMITS.login },
    // Secrets: AES-256-GCM ciphertext (lib/encryption.ts), never selected by
    // default. Loaded only by lib/github-tokens.ts.
    github_oauth_token_enc: { type: String, default: null, select: false },
    github_oauth_refresh_token_enc: { type: String, default: null, select: false },
    github_avatar_url: { type: String, default: null, maxlength: TEXT.url },
    password_retired_at: { type: Date, default: null },
    active_projects: [{ type: Schema.Types.ObjectId, ref: 'Project' }],
    working_on_today: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Project' }],
      validate: maxItems(COUNT.todayProjects),
    },
    // A `$addToSet` is checked per item only: the pin route caps the count in its filter.
    pinned_projects: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Project' }],
      validate: maxItems(COUNT.pinnedProjects),
    },
    // E-02: projects-list view preference. Default 'grid' matches the historical
    // cookie/localStorage fallback; additive with a default so existing docs need
    // no backfill (mirrors the inbox_permission_mode precedent).
    view_preference: {
      type: String,
      enum: ['grid', 'table', 'list'],
      default: 'grid',
    },
    // E-06 Phase 2: preload prefs. Additive, all fields defaulted to the
    // Phase-1 behavior so existing docs need no backfill (mirrors
    // view_preference / the notification_preferences precedent above).
    preload_prefs: {
      enabled: { type: Boolean, default: true },
      contributor: { type: Boolean, default: true },
      following: { type: Boolean, default: true },
      active_only: { type: Boolean, default: true },
      max_projects: {
        type: Number,
        default: 6,
        min: PRELOAD_MAX_PROJECTS.min,
        max: PRELOAD_MAX_PROJECTS.max,
        validate: wholeNumber,
      },
    },
    // Phase 21 SR-10/G-10: default OFF, never backfilled to true. Additive
    // with a default so existing docs need no migration (mirrors
    // view_preference above) — `.lean()` reads skip this default, so existing
    // documents read back `undefined`, which every machine-projection read
    // (code/src/lib/machine-projection.ts) treats identically to `false`.
    // Do NOT write a positive backfill for this field.
    machine_access_opt_in: { type: Boolean, default: false },
    notification_preferences: {
      daily_digest: { type: Boolean, default: true },
      digest_time: { type: String, default: '09:00', match: /^([01]\d|2[0-3]):[0-5]\d$/ },
      channels: {
        type: [{ type: String, enum: NOTIFICATION_CHANNELS }],
        default: ['email'],
        validate: maxItems(NOTIFICATION_CHANNELS.length),
      },
      in_app_enabled: { type: Boolean, default: true },
      muted_projects: [{ type: Schema.Types.ObjectId, ref: 'Project' }],
      notify_on: {
        thread_reply: { type: Boolean, default: true },
        thread_mention: { type: Boolean, default: true },
        auto_thread_created: { type: Boolean, default: true },
        project_added: { type: Boolean, default: true },
        project_removed: { type: Boolean, default: true },
        digest: { type: Boolean, default: true },
        account_pending: { type: Boolean, default: true },
      },
    },
    // No `min: 0`: counts could drift below zero before 2026-12-17 (lib/notifications.ts),
    // and a stored negative count must not make a whole-document save fail.
    // The decrements are guarded (`unread_count: { $gt: 0 }`) instead.
    unread_count: { type: Number, default: 0 },
    email_suppressed: { type: Boolean, default: false },
    // A `$push` is checked per item only: the preferences route caps the count in its filter.
    followed_projects: {
      validate: maxItems(COUNT.followedProjects),
      type: [
        {
          project_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
          notify_on: {
            thread_reply: { type: Boolean, default: true },
            thread_mention: { type: Boolean, default: true },
            auto_thread_created: { type: Boolean, default: true },
            manual_thread_created: { type: Boolean, default: true },
            project_added: { type: Boolean, default: true },
            project_removed: { type: Boolean, default: true },
            digest: { type: Boolean, default: true },
          },
        },
      ],
      default: [],
    },
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    // A document that holds a secret in memory (one just created, or one
    // loaded with `+field`) still never serializes it.
    toJSON: {
      transform(_doc, ret) {
        const out = ret as Record<string, unknown>;
        for (const field of ACCOUNT_SECRET_FIELDS) delete out[field];
        return out;
      },
    },
  },
);

// Aggregations skip `select: false`, so every aggregation on accounts drops the
// secret fields before its first real stage. Nothing needs them in a pipeline.
const FIRST_STAGE_ONLY = new Set([
  '$geoNear',
  '$search',
  '$searchMeta',
  '$vectorSearch',
  '$collStats',
  '$indexStats',
  '$listSessions',
  '$listSearchIndexes',
  '$changeStream',
  '$documents',
  '$currentOp',
  '$planCacheStats',
]);
AccountSchema.pre('aggregate', function stripAccountSecrets() {
  const pipeline = this.pipeline();
  const first = pipeline[0] ? Object.keys(pipeline[0])[0] : undefined;
  const at = first && FIRST_STAGE_ONLY.has(first) ? 1 : 0;
  pipeline.splice(at, 0, { $unset: [...ACCOUNT_SECRET_FIELDS] });
});

AccountSchema.index({ email: 1 }, { unique: true });
// D-NEW-5: github_id is the immutable identity for v2 OAuth-only accounts.
// Sparse so v1 docs (github_id=null) coexist; unique enforces one-Account-per-GitHub-identity for v2 docs.
AccountSchema.index({ github_id: 1 }, { unique: true, sparse: true });
// D-NEW-5: github_login is indexed for lookup but NOT unique — GitHub usernames can change,
// and the same login can theoretically appear across legacy data.
AccountSchema.index({ github_login: 1 }, { sparse: true });

const Account = scopedModel(
  mongoose.models.Account ?? mongoose.model<StoredAccount>('Account', AccountSchema),
);

export default Account;
