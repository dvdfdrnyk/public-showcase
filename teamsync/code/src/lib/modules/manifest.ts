/**
 * Phase 18 (PC-04) module manifest parser.
 *
 * Parses + validates a `module.yml` string into a typed `ModuleManifest`.
 * Reuses the Phase 17 / Phase 11 YAML substrate (the `yaml` package, v2.9,
 * already in `code/package.json` — LM4 forbids new deps; no alternative
 * frontmatter/YAML helper libraries) via `YAML.parseDocument` → `doc.errors[]`
 * → `doc.toJSON()`, mirroring `code/src/lib/inbox/frontmatter.ts` and
 * `code/src/lib/github/team-sync-yml.ts`.
 *
 * Shape validation is done with `zod` (already in the repo). The path fields
 * (`entry_point`, `icon`) are guarded against path traversal (RESEARCH
 * Pitfall 6 / T-18-02): a value containing `..` or a leading `/` is rejected
 * so a paste-URL (untrusted third-party) manifest cannot escape its
 * `content_source.path`.
 *
 * v2.1.2 accepts `module_type: content` ONLY — `code` is reserved for v2.2.X
 * and rejected here so no code-execution path exists yet (T-18-03).
 */

import YAML from 'yaml';
import { z } from 'zod';
import { parseOwnerRepo, isSafeRepoPath } from '@/lib/github/repo-name';
import { SCOPE_REGISTRY } from '@/lib/modules/scopes';
import { TEXT, tooLongMessage, tooManyMessage } from '@/lib/limits';

/**
 * Reject path fields that could escape the module's content_source.path:
 * any `..` segment OR a leading `/` (absolute path). Used as a zod `.refine`.
 */
function isSafeRelPath(p: string): boolean {
  return !p.includes('..') && !p.startsWith('/');
}

const SAFE_PATH_MESSAGE = "must be a relative path without '..' or a leading '/'";

/**
 * A pasted repo's manifest is written by whoever installs it, and its id and
 * version are stored (ModuleInstall, AuditLog), so every field is bounded.
 * The id and version limits are the app's (lib/limits.ts); the display fields'
 * limits are this file's own.
 */
const MANIFEST_NAME_MAX = 80;
const MANIFEST_DESCRIPTION_MAX = 500;
const MANIFEST_NAVBAR_LABEL_MAX = 40;
const MANIFEST_NAVBAR_GROUP_MAX = 40;
/** `icon`, `entry_point` and `navbar.icon`: relative paths inside the module. */
const MANIFEST_PATH_FIELD_MAX = 256;
/** Every scope at most once fits in far fewer; this leaves room for new scopes. */
const MANIFEST_PERMISSIONS_MAX = 16;

/** A module id: a namespaced slug (`org.example.name`), the share route's rule. */
export const MODULE_ID_PATTERN = /^[a-z0-9]+(\.[a-z0-9-]+)+$/;

/** `s` cut to `max` characters, never splitting a surrogate pair. */
function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const last = s.charCodeAt(max - 1);
  return s.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

function isKnownScope(s: string): boolean {
  return Object.prototype.hasOwnProperty.call(SCOPE_REGISTRY, s);
}

/**
 * The manifest schema. Matches 18-CONTEXT Area #1 (C-26) field set + RESEARCH
 * Common Operation 1.
 */
const ManifestSchema = z.object({
  // Namespaced slug, e.g. 'org.example.guides' — at least one dot.
  id: z
    .string()
    .max(TEXT.moduleId, tooLongMessage('id', TEXT.moduleId))
    .regex(MODULE_ID_PATTERN, 'id must be a namespaced slug (e.g. org.example.name)'),
  // Strict semver MAJOR.MINOR.PATCH, each part at most 5 digits.
  version: z
    .string()
    .max(TEXT.moduleVersion, tooLongMessage('version', TEXT.moduleVersion))
    .regex(/^\d{1,5}\.\d{1,5}\.\d{1,5}$/, 'version must be semver (MAJOR.MINOR.PATCH)'),
  // Display text is cut to its limit rather than refused: an installed
  // module's manifest is parsed again on every content load, and one written
  // before these limits must keep loading.
  name: z.string().min(1).transform((s) => clip(s, MANIFEST_NAME_MAX)),
  description: z.string().transform((s) => clip(s, MANIFEST_DESCRIPTION_MAX)).optional(),
  icon: z
    .string()
    .max(MANIFEST_PATH_FIELD_MAX, tooLongMessage('icon', MANIFEST_PATH_FIELD_MAX))
    .refine(isSafeRelPath, SAFE_PATH_MESSAGE)
    .optional(),
  // v2.1.2: 'content' only. 'code' reserved for v2.2.X (T-18-03).
  module_type: z.enum(['content']),
  // owner/name and a relative in-repo path: both go into GitHub REST paths, so
  // `.`/`..` segments are refused (lib/github/repo-name.ts).
  content_source: z.object({
    repo: z.string().refine((r) => parseOwnerRepo(r) !== null, 'content_source.repo must be owner/name'),
    path: z.string().refine(isSafeRepoPath, 'content_source.path must be a relative path without . or .. segments'),
  }),
  entry_point: z
    .string()
    .max(MANIFEST_PATH_FIELD_MAX, tooLongMessage('entry_point', MANIFEST_PATH_FIELD_MAX))
    .refine(isSafeRelPath, SAFE_PATH_MESSAGE),
  // Known scopes only (lib/modules/scopes.ts), each once. A scope this app
  // doesn't know is dropped, not refused, as the install route always did.
  permissions: z
    .array(z.string())
    .max(MANIFEST_PERMISSIONS_MAX, tooManyMessage('A manifest', MANIFEST_PERMISSIONS_MAX, 'permissions'))
    .transform((scopes) => [...new Set(scopes.filter(isKnownScope))])
    .default([]),
  update_channel: z.enum(['stable', 'beta', 'manual']).default('stable'),
  // Reserved for signature verification (deferred); accept null/absent only.
  signature: z.null().optional(),
  navbar: z.object({
    label: z.string().transform((s) => clip(s, MANIFEST_NAVBAR_LABEL_MAX)),
    icon: z.string().max(MANIFEST_PATH_FIELD_MAX, tooLongMessage('navbar.icon', MANIFEST_PATH_FIELD_MAX)).optional(),
    position: z.enum(['top', 'bottom']).default('top'),
    group: z.string().transform((s) => clip(s, MANIFEST_NAVBAR_GROUP_MAX)).optional(),
  }),
});

/** The typed manifest, inferred from the zod schema. */
export type ModuleManifest = z.infer<typeof ManifestSchema>;

/**
 * Parse + validate a `module.yml` string.
 *
 * Contract (mirrors the Phase 17 parse-result shape):
 *   - Malformed YAML → `{ manifest: null, errors: [<yaml error messages>] }`.
 *   - YAML OK but schema violation → `{ manifest: null, errors: [<zod issue messages>] }`.
 *   - Valid → `{ manifest: <typed object>, errors: [] }`.
 *
 * Never throws on bad input — errors are returned in the `errors` array so the
 * install flow can surface them to the user.
 */
export function parseManifest(raw: string): { manifest: ModuleManifest | null; errors: string[] } {
  const doc = YAML.parseDocument(raw);
  if (doc.errors.length > 0) {
    return { manifest: null, errors: doc.errors.map((e) => e.message) };
  }
  const result = ManifestSchema.safeParse(doc.toJSON());
  if (!result.success) {
    return { manifest: null, errors: result.error.issues.map((i) => i.message) };
  }
  return { manifest: result.data, errors: [] };
}
