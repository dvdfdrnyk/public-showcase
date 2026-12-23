/**
 * Memory-registry read-over-GitHub lib (E-10 Phase 1).
 *
 * Reads the shared Claude-memory registry — `registry.json` + per-scope
 * manifests + (lazily) memory `.md` files — from its own GitHub repo using the
 * app's existing octokit infra (`withFreshToken` + `makeGitHubClient`, the same
 * GitHub-bus pattern as `lib/modules/registry.ts`). No new registry backend, no
 * new dependency.
 *
 * ── Design: pure core + injected I/O ────────────────────────────────────────
 * The catalog assembly (`buildCatalog`) takes an injected `readFile(path)`
 * function, so ALL parsing/assembly logic is unit-testable with an in-memory
 * fixture map — no HTTP mocking, no live registry. `withRegistryReader` binds a
 * real `readFile` to octokit for production. This is why the access to the real
 * `claude-memory-registry` repo is a PREREQUISITE to verify live, not a blocker
 * for building/testing this lib (see registry.test.ts).
 *
 * ── Schema (memory-sync SPEC §4/§5) ─────────────────────────────────────────
 *   registry.json:  { next_id, manifests: { "<scope>": "<rel/path/to/manifest.json>" } }
 *                   scope "global" = customizable catalog; every other key = a
 *                   project preset (mandatory memories for that repo).
 *   manifest.json:  { memories: [ { id, name, version, last_modified, hash,
 *                                   file, type?, description?, tags?[] } ] }
 *   memory .md:     frontmatter carries `description` (catalog subtitle + recall
 *                   driver) and — forward-compatible, once the deferred backfill
 *                   lands — `tags`. `description`/`tags` may live on the manifest
 *                   entry OR only in the `.md` frontmatter; `hydrate` fills the
 *                   gap by lazily reading the `.md`.
 */

import { encryptToken } from '@/lib/encryption';
import { withFreshToken } from '@/lib/github-app';
import { makeGitHubClient } from '@/lib/github/client';
import type { AccountDocument } from '@/models/Account';
import type { RegistryLocation } from './config';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

/** Injected file reader: resolves a repo-relative path to UTF-8 text, or null when absent (404). */
export type RegistryReadFile = (path: string) => Promise<string | null>;

/** A manifest entry as it may appear on disk (fields beyond id/name/version are optional). */
export interface RawManifestEntry {
  id: string | number;
  name?: string;
  description?: string;
  version?: string | number;
  last_modified?: string;
  hash?: string;
  file?: string;
  type?: string;
  tags?: string[];
  /** Stable sub-tag IDs (resolved to labels via the sub-tag manifest). Separate from `tags`. */
  subtags?: string[];
}

/** A normalized catalog item the picker renders. */
export interface MemoryCatalogItem {
  id: string;
  name: string;
  description: string;
  version: string;
  tags: string[];
  /**
   * Stable sub-tag IDs categorizing this memory by function/nature. Resolved to
   * human labels via the sub-tag manifest (see `fetchSubtagManifest`). A NEW field
   * kept separate from `tags` so it can never collide with existing/planned tag use.
   */
  subtags: string[];
  /** Filename within the scope folder (e.g. `12-windows-path.md`). */
  file: string;
  /** Repo-relative folder holding this scope's files (e.g. `global`, `projects/teamsync`). */
  dir: string;
  scope: 'global' | 'project';
  /** Registry scope key: 'global' or the preset name. */
  source: string;
}

export interface MemoryPreset {
  /** Registry scope key (== the preset name passed to `--preset`). */
  key: string;
  memories: MemoryCatalogItem[];
}

export interface MemoryCatalog {
  location: RegistryLocation;
  global: MemoryCatalogItem[];
  presets: MemoryPreset[];
}

/** Parsed memory `.md` frontmatter (lazy-read path). */
export interface MemoryFrontmatter {
  name: string;
  description: string;
  tags: string[];
  /** Stable sub-tag IDs from the `subtags:` frontmatter field (separate from `tags`). */
  subtags: string[];
  version: string;
  body: string;
}

/** One sub-tag category from the registry-root manifest (`subtags.json`). */
export interface SubtagManifestEntry {
  /** Stable ID carried by memories in their `subtags` frontmatter (e.g. `plat`). */
  id: string;
  /** Human-readable label shown on chips/rows (renameable without touching memories). */
  label: string;
  /** Long-form explanation shown in the on-page category explainer. */
  definition: string;
}

/** The resolved sub-tag manifest: single source of truth for ID → { label, definition }. */
export interface SubtagManifest {
  version: number;
  subtags: SubtagManifestEntry[];
}

/** Empty manifest used as the graceful fallback when `subtags.json` is absent/unparseable. */
export const EMPTY_SUBTAG_MANIFEST: SubtagManifest = { version: 0, subtags: [] };

/** Thrown when `registry.json` itself cannot be read — the registry is unreachable/misconfigured. */
export class RegistryUnreachableError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'RegistryUnreachableError';
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Pure parsers (fully unit-testable)
// ─────────────────────────────────────────────────────────────────────────────

/** Parse `registry.json`. Tolerates a missing `manifests` map (→ empty). */
export function parseRegistryJson(raw: string): { next_id?: number; manifests: Record<string, string> } {
  const obj = JSON.parse(raw) as { next_id?: number; manifests?: Record<string, string> };
  const manifests = obj && typeof obj.manifests === 'object' && obj.manifests ? obj.manifests : {};
  return { next_id: obj?.next_id, manifests };
}

/** Parse a per-scope manifest into its raw entry list. Tolerates `{ memories: [...] }` or a bare array. */
export function parseManifest(raw: string): RawManifestEntry[] {
  const obj = JSON.parse(raw) as { memories?: RawManifestEntry[] } | RawManifestEntry[];
  const list = Array.isArray(obj) ? obj : Array.isArray(obj?.memories) ? obj.memories : [];
  return list.filter((e): e is RawManifestEntry => !!e && (typeof e.id === 'string' || typeof e.id === 'number'));
}

const FM_RE = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

function fmField(fm: string, key: string): string {
  // Horizontal whitespace only ([ \t], not \s) so the value never spills across a
  // newline — otherwise a block-sequence `tags:` would mis-read its first `- item`
  // as an inline value.
  const re = new RegExp('^[ \\t]*' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ':[ \\t]*(.*)$', 'm');
  const m = fm.match(re);
  return m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
}

/**
 * Parse a list-shaped frontmatter field (`key`) in any of the common YAML shapes:
 *   inline flow  →  `key: [a, b, c]`
 *   inline CSV   →  `key: a, b, c`
 *   block seq    →  `key:\n  - a\n  - b`
 * Returns a de-duped, trimmed, lower-cased slug list (empty when absent).
 */
export function parseListField(fm: string, key: string): string[] {
  const inline = fmField(fm, key);
  const out: string[] = [];
  if (inline) {
    const flow = inline.replace(/^\[|\]$/g, '');
    for (const part of flow.split(',')) {
      const t = part.trim().replace(/^["']|["']$/g, '');
      if (t) out.push(t);
    }
  } else {
    // Block-sequence form: capture `  - <item>` lines directly under `key:`.
    const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = fm.match(new RegExp('^[ \\t]*' + esc + ':[ \\t]*\\n((?:[ \\t]*-[ \\t]*.+\\n?)+)', 'm'));
    if (m) {
      for (const line of m[1].split('\n')) {
        const lm = line.match(/^\s*-\s*(.+?)\s*$/);
        if (lm) out.push(lm[1].replace(/^["']|["']$/g, ''));
      }
    }
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const t of out) {
    const slug = t.trim().toLowerCase();
    if (slug && !seen.has(slug)) {
      seen.add(slug);
      result.push(slug);
    }
  }
  return result;
}

/** Parse the `tags` frontmatter field (see `parseListField`). */
export function parseTags(fm: string): string[] {
  return parseListField(fm, 'tags');
}

/**
 * Parse the `subtags` frontmatter field — the stable sub-tag IDs a memory carries.
 * Same YAML shapes / normalization as `parseTags`, but a SEPARATE field so it can
 * never collide with `tags`.
 */
export function parseSubtags(fm: string): string[] {
  return parseListField(fm, 'subtags');
}

/** Parse memory `.md` frontmatter (name / description / tags / subtags / version) + body. */
export function parseMemoryFrontmatter(raw: string): MemoryFrontmatter {
  const m = String(raw).match(FM_RE);
  if (!m) return { name: '', description: '', tags: [], subtags: [], version: '', body: String(raw) };
  const fm = m[1];
  return {
    name: fmField(fm, 'name'),
    description: fmField(fm, 'description'),
    tags: parseTags(fm),
    subtags: parseSubtags(fm),
    version: fmField(fm, 'version'),
    body: m[2] ?? '',
  };
}

/** Repo-relative folder containing a manifest's memory files (dirname of the manifest path). */
export function scopeFolder(manifestRelPath: string): string {
  const idx = manifestRelPath.lastIndexOf('/');
  return idx === -1 ? '' : manifestRelPath.slice(0, idx);
}

/** Default filename for an entry when the manifest omits `file` (defensive). */
function entryFile(entry: RawManifestEntry): string {
  if (entry.file) return entry.file;
  const slug = (entry.name || String(entry.id)).replace(/[^a-z0-9._-]+/gi, '-');
  return `${slug}.md`;
}

function normalizeEntry(
  entry: RawManifestEntry,
  scopeKey: string,
  dir: string,
): MemoryCatalogItem {
  return {
    id: String(entry.id),
    name: entry.name || String(entry.id),
    description: typeof entry.description === 'string' ? entry.description : '',
    version: entry.version != null ? String(entry.version) : '',
    tags: Array.isArray(entry.tags) ? entry.tags.map((t) => String(t).toLowerCase()) : [],
    subtags: Array.isArray(entry.subtags) ? entry.subtags.map((t) => String(t).toLowerCase()) : [],
    file: entryFile(entry),
    dir,
    scope: scopeKey === 'global' ? 'global' : 'project',
    source: scopeKey,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Catalog assembly (pure given an injected readFile)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build the full picker catalog from the registry, using an injected `readFile`.
 *
 * Reads `registry.json` (throws `RegistryUnreachableError` if absent) + every
 * manifest it references. When `hydrate` is set, any entry missing a description
 * OR tags OR subtags has its `.md` frontmatter lazily read to fill those fields —
 * this is how the picker shows descriptions/tags/subtags BEFORE the deferred
 * manifest-schema backfill lands. Missing `.md` files are skipped gracefully.
 */
export async function buildCatalog(opts: {
  readFile: RegistryReadFile;
  location: RegistryLocation;
  hydrate?: boolean;
}): Promise<MemoryCatalog> {
  const { readFile, location, hydrate = false } = opts;

  let regRaw: string | null;
  try {
    regRaw = await readFile('registry.json');
  } catch (err) {
    // A repo-level 404 (the whole registry repo/ref is missing, or the App has
    // no access) can surface as a THROWN 404 rather than a null return — the
    // production readFile maps a 404 to null only via `isStatus`, and octokit
    // shapes some 404s under `err.response.status`. Treat any 404-shaped throw
    // here the same as an absent registry.json so the route returns the designed
    // 502 `registry_unreachable` instead of leaking a raw 500 (v2.0.5 E-10 fix).
    // Non-404 errors (e.g. 403 forbidden, 500) still propagate for the route to
    // classify.
    if (isStatus(err, 404)) {
      throw new RegistryUnreachableError(
        `registry repo unreadable (404) at ${location.owner}/${location.name}@${location.ref}`,
      );
    }
    throw err;
  }
  if (regRaw == null) {
    throw new RegistryUnreachableError(
      `registry.json not found at ${location.owner}/${location.name}@${location.ref}`,
    );
  }
  const reg = parseRegistryJson(regRaw);

  const global: MemoryCatalogItem[] = [];
  const presets: MemoryPreset[] = [];

  for (const [scopeKey, rel] of Object.entries(reg.manifests)) {
    const manRaw = await readFile(rel);
    if (manRaw == null) continue; // manifest referenced but missing — skip that scope
    let entries: RawManifestEntry[];
    try {
      entries = parseManifest(manRaw);
    } catch {
      continue; // malformed manifest — skip rather than fail the whole catalog
    }
    const dir = scopeFolder(rel);
    const items = entries.map((e) => normalizeEntry(e, scopeKey, dir));
    if (scopeKey === 'global') global.push(...items);
    else presets.push({ key: scopeKey, memories: items });
  }

  if (hydrate) {
    const all = [...global, ...presets.flatMap((p) => p.memories)];
    const needy = all.filter((it) => !it.description || it.tags.length === 0 || it.subtags.length === 0);
    await mapWithConcurrency(needy, 6, async (it) => {
      const raw = await readFile(`${it.dir}/${it.file}`);
      if (raw == null) return;
      const fm = parseMemoryFrontmatter(raw);
      if (!it.description && fm.description) it.description = fm.description;
      if (it.tags.length === 0 && fm.tags.length > 0) it.tags = fm.tags;
      if (it.subtags.length === 0 && fm.subtags.length > 0) it.subtags = fm.subtags;
    });
  }

  // Stable display order: by numeric id when possible, else name.
  const byId = (a: MemoryCatalogItem, b: MemoryCatalogItem) => {
    const na = Number(a.id);
    const nb = Number(b.id);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return a.name.localeCompare(b.name);
  };
  global.sort(byId);
  for (const p of presets) p.memories.sort(byId);
  presets.sort((a, b) => a.key.localeCompare(b.key));

  return { location, global, presets };
}

/** Read + parse a single memory's `.md` (lazy preview path). Returns null when absent. */
export async function readMemory(
  readFile: RegistryReadFile,
  item: Pick<MemoryCatalogItem, 'dir' | 'file'>,
): Promise<MemoryFrontmatter | null> {
  const raw = await readFile(`${item.dir}/${item.file}`);
  if (raw == null) return null;
  return parseMemoryFrontmatter(raw);
}

/**
 * Parse `subtags.json` (the sub-tag manifest). Tolerant: a missing/invalid
 * `version` → 0; a missing/invalid `subtags` array → []; entries lacking a
 * usable `id` are dropped; IDs are trimmed + lower-cased + de-duped (first wins).
 * Throws only on invalid JSON (caught by `fetchSubtagManifest`).
 */
export function parseSubtagManifest(raw: string): SubtagManifest {
  const obj = JSON.parse(raw) as { version?: unknown; subtags?: unknown };
  const version = typeof obj?.version === 'number' ? obj.version : 0;
  const list = Array.isArray(obj?.subtags) ? obj.subtags : [];
  const subtags: SubtagManifestEntry[] = [];
  const seen = new Set<string>();
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const entry = e as { id?: unknown; label?: unknown; definition?: unknown };
    const id = typeof entry.id === 'string' ? entry.id.trim().toLowerCase() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    subtags.push({
      id,
      label: typeof entry.label === 'string' && entry.label ? entry.label : id,
      definition: typeof entry.definition === 'string' ? entry.definition : '',
    });
  }
  return { version, subtags };
}

/**
 * Fetch + parse the sub-tag manifest from the registry root (`subtags.json`) over
 * the same injected `readFile` the catalog uses. GRACEFUL by contract: any
 * absence (404 → null), read error, or parse failure resolves to
 * `EMPTY_SUBTAG_MANIFEST` rather than throwing — the picker must never fall into
 * the error state just because the manifest hasn't been published yet.
 */
export async function fetchSubtagManifest(readFile: RegistryReadFile): Promise<SubtagManifest> {
  let raw: string | null;
  try {
    raw = await readFile('subtags.json');
  } catch {
    return EMPTY_SUBTAG_MANIFEST;
  }
  if (raw == null) return EMPTY_SUBTAG_MANIFEST;
  try {
    return parseSubtagManifest(raw);
  } catch {
    return EMPTY_SUBTAG_MANIFEST;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Production I/O binding (octokit over the user's OAuth token)
// ─────────────────────────────────────────────────────────────────────────────

function isStatus(err: unknown, status: number): boolean {
  if (!err || typeof err !== 'object') return false;
  // Octokit's RequestError carries the HTTP status on `err.status`, but some
  // 404 shapes (notably a repo-level not-found / no-access response) surface it
  // under `err.response.status` instead. Match BOTH so a repo-not-found 404 is
  // treated the same as a file-level 404 (→ readFile null → RegistryUnreachableError
  // → the route's designed 502) rather than leaking a raw 500 (v2.0.5 E-10 fix).
  const e = err as { status?: unknown; response?: { status?: unknown } | null };
  return e.status === status || e.response?.status === status;
}

/**
 * Provides a real `readFile` bound to a single per-request octokit client
 * (authed with the caller's fresh OAuth token) and runs `op`. The whole `op`
 * is wrapped in `withFreshToken`, so a mid-read 401 refreshes the token and
 * retries the (idempotent) read pass. 404 on any path → the reader returns null;
 * other errors (403 forbidden, etc.) propagate for the route to classify.
 */
export async function withRegistryReader<T>(
  account: AccountDocument,
  location: RegistryLocation,
  op: (readFile: RegistryReadFile) => Promise<T>,
): Promise<T> {
  return withFreshToken(account, async (accessToken) => {
    const octokit = makeGitHubClient(encryptToken(accessToken));
    const readFile: RegistryReadFile = async (path) => {
      try {
        const res = await octokit.request('GET /repos/{owner}/{repo}/contents/{path}', {
          owner: location.owner,
          repo: location.name,
          path,
          ref: location.ref,
        });
        const data = res.data as unknown;
        if (Array.isArray(data) || !data || typeof data !== 'object') return null;
        const file = data as { content?: string; encoding?: string; type?: string };
        if (file.type !== 'file' || typeof file.content !== 'string') return null;
        return Buffer.from(file.content, (file.encoding as BufferEncoding) ?? 'base64').toString('utf8');
      } catch (err) {
        if (isStatus(err, 404)) return null;
        throw err;
      }
    };
    return op(readFile);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Run `fn` over `items` with a bounded number of concurrent in-flight calls. */
async function mapWithConcurrency<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await fn(items[idx]);
    }
  });
  await Promise.all(workers);
}
