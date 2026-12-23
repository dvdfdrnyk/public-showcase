/**
 * Memory-picker selection helpers (E-10 Phase 2/3) — pure + isomorphic (no deps,
 * no Node/DOM APIs) so the `/memory` page and the unit tests share one source of
 * truth for command composition, filtering, and pack-version stamping.
 */

import type { MemoryCatalogItem, SubtagManifest } from './registry';

export interface SelectionInput {
  /** Chosen preset scope key, or 'none' for globals-only (empty/new project). */
  preset: string;
  /** Ids of the ticked global memories. */
  globalIds: string[];
  /** All available global ids (used to collapse a full selection to `all`). */
  allGlobalIds: string[];
}

export interface ComposedCommand {
  /** The `--preset` value. */
  presetToken: string;
  /** The `--globals` value (`all` | `none` | `id,id,...`). */
  globalsToken: string;
  /** The full runnable slash command. */
  command: string;
  /** True when nothing at all is selected (empty preset + zero globals) — not runnable. */
  empty: boolean;
}

/**
 * Compose the `/teamsync:import-memory` command for a selection.
 *
 * Uses the SPACE-separated flag form (`--preset none --globals all`) — that is
 * exactly what `.claude/memory-sync/import.cjs`'s arg parser accepts; the
 * `--flag=value` form would fail its `unknown arg` guard. `--globals` collapses
 * to `all` when every global is ticked, `none` when zero are (numeric registry
 * ids never collide with the literal `none`), else a comma id list.
 */
export function composeImportCommand(sel: SelectionInput): ComposedCommand {
  const presetToken = sel.preset && sel.preset !== 'none' ? sel.preset : 'none';

  const chosen = new Set(sel.globalIds);
  const all = sel.allGlobalIds;
  let globalsToken: string;
  if (chosen.size === 0) {
    globalsToken = 'none';
  } else if (all.length > 0 && all.every((id) => chosen.has(id))) {
    globalsToken = 'all';
  } else {
    globalsToken = [...chosen].sort(idComparator).join(',');
  }

  const empty = presetToken === 'none' && chosen.size === 0;
  const command = `/teamsync:import-memory --preset ${presetToken} --globals ${globalsToken}`;
  return { presetToken, globalsToken, command, empty };
}

export interface MemoryFilter {
  /** Free-text query matched against name / description / id (case-insensitive). */
  text?: string;
  /** Selected tag slugs; OR semantics (item matches if it has ANY) — mirrors the app's `$in` tag filter. */
  tags?: string[];
  /** Selected sub-tag IDs; OR semantics (item matches if it has ANY) — mirrors the `$in` tag filter. */
  subtags?: string[];
}

/** Filter catalog items by free text, tags, and/or sub-tag IDs. Empty filter returns the input order unchanged. */
export function filterMemories(items: MemoryCatalogItem[], filter: MemoryFilter): MemoryCatalogItem[] {
  const q = (filter.text ?? '').trim().toLowerCase();
  const wantTags = (filter.tags ?? []).map((t) => t.toLowerCase()).filter(Boolean);
  const wantSubtags = (filter.subtags ?? []).map((t) => t.toLowerCase()).filter(Boolean);
  if (!q && wantTags.length === 0 && wantSubtags.length === 0) return items;
  return items.filter((it) => {
    if (q) {
      const hay = `${it.name}\n${it.description}\n${it.id}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (wantTags.length > 0) {
      const has = new Set(it.tags.map((t) => t.toLowerCase()));
      if (!wantTags.some((t) => has.has(t))) return false;
    }
    if (wantSubtags.length > 0) {
      const has = new Set(it.subtags.map((t) => t.toLowerCase()));
      if (!wantSubtags.some((t) => has.has(t))) return false;
    }
    return true;
  });
}

/** Collect the sorted, de-duped set of tag slugs present across a set of items (drives the tag filter). */
export function collectTags(items: MemoryCatalogItem[]): string[] {
  const set = new Set<string>();
  for (const it of items) for (const t of it.tags) set.add(t.toLowerCase());
  return [...set].sort();
}

/** Collect the sorted, de-duped set of sub-tag IDs present across a set of items (drives the category chips). */
export function collectSubtags(items: MemoryCatalogItem[]): string[] {
  const set = new Set<string>();
  for (const it of items) for (const s of it.subtags) set.add(s.toLowerCase());
  return [...set].sort();
}

/** Build an ID → label lookup from the sub-tag manifest (the single source of truth for labels). */
export function buildSubtagLabelMap(manifest: SubtagManifest | null | undefined): Map<string, string> {
  const map = new Map<string, string>();
  for (const e of manifest?.subtags ?? []) map.set(e.id, e.label);
  return map;
}

/** Resolve a sub-tag ID to its human label, falling back to the raw ID when unmapped/unpublished. */
export function resolveSubtagLabel(map: Map<string, string>, id: string): string {
  return map.get(id) ?? id;
}

/**
 * Order the sub-tag IDs present in `items` for display: manifest order first
 * (only IDs actually present), then any present-but-unmapped IDs appended in
 * sorted order. Graceful when the manifest is empty → sorted present IDs.
 */
export function orderSubtagsForDisplay(
  items: MemoryCatalogItem[],
  manifest: SubtagManifest | null | undefined,
): string[] {
  const present = new Set(collectSubtags(items));
  const ordered: string[] = [];
  for (const e of manifest?.subtags ?? []) {
    if (present.has(e.id)) {
      ordered.push(e.id);
      present.delete(e.id);
    }
  }
  for (const id of [...present].sort()) ordered.push(id);
  return ordered;
}

export interface PackStamp {
  /** Short content digest over the selected `id@version` set — a repo can compare "which pack". */
  digest: string;
  /** Human-readable one-liner for display. */
  summary: string;
}

/**
 * Compute a pack-version stamp for a selection (memory-sync SPEC §10). Since the
 * picker's output is a COMMAND (not a zip), the stamp is display-only: a stable
 * FNV-1a digest of the sorted `id@version` list plus counts, so a user can tell
 * at a glance which pack a command composes and whether it changed.
 */
export function computePackStamp(preset: string, selected: MemoryCatalogItem[]): PackStamp {
  const parts = selected
    .map((it) => `${it.id}@${it.version || '?'}`)
    .sort();
  const digest = fnv1a(`${preset}|${parts.join(',')}`);
  const presetCount = selected.filter((it) => it.scope === 'project').length;
  const globalCount = selected.filter((it) => it.scope === 'global').length;
  const summary =
    `pack ${digest} · preset ${preset === 'none' ? '(none)' : preset}` +
    (presetCount ? ` (${presetCount} mandatory)` : '') +
    ` · ${globalCount} global${globalCount === 1 ? '' : 's'}`;
  return { digest, summary };
}

// ── helpers ──────────────────────────────────────────────────────────────────

/** Numeric-aware id sort (registry ids are numeric strings), falling back to lexical. */
function idComparator(a: string, b: string): number {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return a.localeCompare(b);
}

/** FNV-1a 32-bit hash → 8-char hex. Dependency-free, stable, non-cryptographic. */
function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
