'use client';

/**
 * /memory — the E-10 memory picker ("VanillaTweaks-style").
 *
 * Browse the shared Claude-memory registry and compose a pack:
 *   - GLOBAL memories are customizable — tick the ones you want.
 *   - The chosen PROJECT PRESET is mandatory — its memories render locked
 *     (checked + disabled, the `ScopeConsentRow` pattern via `MemoryConsentRow`)
 *     and cannot be deselected. An empty/new project → globals only.
 * Filter by free text (name/description) and by shared sub-tag CATEGORIES —
 * category chips show the manifest label but filter by the underlying stable ID,
 * so labels can be renamed in the registry without touching any memory.
 * Output = a selection → the runnable `/teamsync:import-memory` command + a
 * pack-version stamp. Installation itself is the CLI's job (no zip, no new dep).
 *
 * Reads the catalog from `GET /api/memory/registry` (registry-over-GitHub). The
 * registry repo is configurable; when the app's GitHub client can't reach it the
 * page shows the access-prerequisite state instead of failing silently.
 *
 * Demo copy: the same route serves a sample library from demo_base
 * (lib/memory-registry/demo.ts), so browsing and composing work as in the real
 * copy; the page adds a short note on what the library is for.
 */

import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useIsDemo } from '@/components/demo/demo-client';
import type { ProjectListItem } from '@/types/project';
import type {
  MemoryCatalog,
  MemoryCatalogItem,
  MemoryFrontmatter,
  SubtagManifest,
} from '@/lib/memory-registry/registry';
import {
  buildSubtagLabelMap,
  composeImportCommand,
  computePackStamp,
  filterMemories,
  orderSubtagsForDisplay,
} from '@/lib/memory-registry/select';
import MemoryConsentRow from '@/components/memory/MemoryConsentRow';
import MemoryLibraryAbout from '@/components/memory/MemoryLibraryAbout';
import SkeletonSwap from '@/components/skeleton/SkeletonSwap';
import { MemorySkeleton } from '@/components/skeleton/PageSkeletons';
import { TEXT } from '@/lib/limits';
import Overlay, { OVERLAY_EXIT_MS } from '@/components/ui/Overlay';
import { useLinger } from '@/hooks/usePresence';
import { useLayoutTransition } from '@/hooks/useLayoutTransition';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import Listbox from '@/components/ui/Listbox';
import Collapse from '@/components/ui/Collapse';
import { TOO_MANY_ATTEMPTS, errorText, logRefusal } from '@/components/error-text';

/** Approved by David (2026-12-21): one memory's preview could not be read. */
const MEMORY_NOT_LOADED = 'Could not load this memory. Try again.';

const PRESET_NONE = 'none';

interface CatalogError {
  error: string;
  location?: { owner: string; name: string; ref: string };
  detail?: string;
}

/** Normalize a name for preset↔repo matching (strip case + non-alphanumerics: `team-sync` ≈ `teamsync`). */
function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Find the registry preset key that matches a project's repo name / slug / title, else 'none'. */
function matchPresetKey(project: ProjectListItem | undefined, presetKeys: string[]): string {
  if (!project) return PRESET_NONE;
  const candidates = [project.github_repos?.[0]?.name, project.slug, project.title]
    .filter((c): c is string => !!c)
    .map(norm);
  for (const key of presetKeys) {
    if (candidates.includes(norm(key))) return key;
  }
  return PRESET_NONE;
}

export default function MemoryPickerPage() {
  const demo = useIsDemo();
  const [catalog, setCatalog] = useState<MemoryCatalog | null>(null);
  const [subtagManifest, setSubtagManifest] = useState<SubtagManifest | null>(null);
  const [catalogState, setCatalogState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [catalogError, setCatalogError] = useState<CatalogError | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [projects, setProjects] = useState<ProjectListItem[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [presetKey, setPresetKey] = useState(PRESET_NONE);
  const [presetTouched, setPresetTouched] = useState(false);

  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [filterText, setFilterText] = useState('');
  const [selectedSubtags, setSelectedSubtags] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);

  const projectLabelId = useId();
  const presetLabelId = useId();
  const categoriesId = useId();
  // 5e: rows a filter removes slide out left and fade while their space
  // closes; rows that come back reverse it. 200 ms, gentle in-out.
  const rowTransition = useLayoutTransition();
  const reducedMotion = usePrefersReducedMotion();

  const [preview, setPreview] = useState<{ item: MemoryCatalogItem; data: MemoryFrontmatter | null; loading: boolean; error?: string } | null>(null);
  // The preview stays on screen while its modal fades out (v2.0.10 overlays).
  const shownPreview = useLinger(preview, OVERLAY_EXIT_MS).value;

  // ── Load catalog + projects ────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setCatalogState('loading');
      setCatalogError(null);
      try {
        const res = await fetch('/api/memory/registry');
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as CatalogError;
          if (!cancelled) {
            // A 429 reads "Too many attempts. Try again later."; any other code
            // only picks one of the page's sentences, never shows itself.
            logRefusal('memory registry', res.status, body.error);
            setCatalogError({
              error: res.status === 429 ? 'rate_limited' : body.error ?? `http_${res.status}`,
              location: body.location,
              detail: body.detail,
            });
            setCatalogState('error');
          }
          return;
        }
        const data = (await res.json()) as MemoryCatalog & { subtagManifest?: SubtagManifest };
        if (!cancelled) {
          setCatalog(data);
          setSubtagManifest(data.subtagManifest ?? null);
          setCatalogState('ready');
        }
      } catch {
        if (!cancelled) {
          setCatalogError({ error: 'network_error' });
          setCatalogState('error');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  useEffect(() => {
    fetch('/api/projects')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => Array.isArray(d?.projects) && setProjects(d.projects as ProjectListItem[]))
      .catch(() => {});
  }, []);

  const presetKeys = useMemo(() => catalog?.presets.map((p) => p.key) ?? [], [catalog]);
  const selectedProject = useMemo(
    () => projects.find((p) => p._id === selectedProjectId),
    [projects, selectedProjectId],
  );

  // Auto-derive the preset from the selected project until the user overrides it.
  const selectProject = useCallback(
    (id: string) => {
      setSelectedProjectId(id);
      if (!presetTouched) {
        const proj = projects.find((p) => p._id === id);
        setPresetKey(matchPresetKey(proj, presetKeys));
      }
    },
    [presetTouched, projects, presetKeys],
  );

  const presetMemories = useMemo(
    () => (presetKey === PRESET_NONE ? [] : catalog?.presets.find((p) => p.key === presetKey)?.memories ?? []),
    [catalog, presetKey],
  );
  const globals = useMemo(() => catalog?.global ?? [], [catalog]);
  const allGlobalIds = useMemo(() => globals.map((g) => g.id), [globals]);
  const subtagLabelMap = useMemo(() => buildSubtagLabelMap(subtagManifest), [subtagManifest]);
  const resolveSubtag = useCallback((id: string) => subtagLabelMap.get(id) ?? id, [subtagLabelMap]);
  const availableSubtags = useMemo(
    () => orderSubtagsForDisplay(globals, subtagManifest),
    [globals, subtagManifest],
  );
  const filteredGlobals = useMemo(
    () => filterMemories(globals, { text: filterText, subtags: selectedSubtags }),
    [globals, filterText, selectedSubtags],
  );

  const selectedGlobalItems = useMemo(() => globals.filter((g) => checked.has(g.id)), [globals, checked]);
  const command = useMemo(
    () => composeImportCommand({ preset: presetKey, globalIds: [...checked], allGlobalIds }),
    [presetKey, checked, allGlobalIds],
  );
  const stamp = useMemo(
    () => computePackStamp(presetKey, [...presetMemories, ...selectedGlobalItems]),
    [presetKey, presetMemories, selectedGlobalItems],
  );

  const toggleGlobal = useCallback((id: string, on: boolean) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const toggleSubtag = useCallback((id: string) => {
    setSelectedSubtags((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));
  }, []);

  const selectAllFiltered = useCallback(() => {
    setChecked((prev) => {
      const next = new Set(prev);
      for (const g of filteredGlobals) next.add(g.id);
      return next;
    });
  }, [filteredGlobals]);

  const clearGlobals = useCallback(() => setChecked(new Set()), []);

  const copyCommand = useCallback(async () => {
    if (command.empty) return;
    try {
      await navigator.clipboard?.writeText(command.command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable — the command is still visible for manual copy */
    }
  }, [command]);

  const openPreview = useCallback(
    async (source: MemoryCatalogItem[], id: string) => {
      const item = source.find((m) => m.id === id);
      if (!item) return;
      setPreview({ item, data: null, loading: true });
      try {
        const res = await fetch(`/api/memory/registry?file=${encodeURIComponent(`${item.dir}/${item.file}`)}`);
        if (!res.ok) {
          // Never the status (David, 2026-12-20): the page's own sentence, or the
          // approved one for a 429.
          logRefusal('memory preview', res.status);
          setPreview({ item, data: null, loading: false, error: errorText(null, MEMORY_NOT_LOADED, res.status) });
          return;
        }
        const body = (await res.json()) as { frontmatter: MemoryFrontmatter };
        setPreview({ item, data: body.frontmatter, loading: false });
      } catch {
        logRefusal('memory preview', 'network');
        setPreview({ item, data: null, loading: false, error: MEMORY_NOT_LOADED });
      }
    },
    [],
  );

  const globalRow = (m: MemoryCatalogItem) => (
    <MemoryConsentRow
      id={m.id}
      name={m.name}
      description={m.description}
      version={m.version}
      tags={m.tags}
      subtags={m.subtags}
      resolveSubtag={resolveSubtag}
      checked={checked.has(m.id)}
      onToggle={toggleGlobal}
      onPreview={(id) => openPreview(globals, id)}
    />
  );

  const heading = 'text-xs uppercase tracking-widest font-semibold text-[#EFECE7]';
  const sub = 'text-xs uppercase tracking-widest text-[#A39C8F]';

  return (
    <div className="px-6 py-8 max-w-3xl mx-auto">
      <h1 className="text-sm uppercase tracking-widest font-semibold mb-2 text-[#EFECE7]">Memory</h1>
      {demo ? <MemoryLibraryAbout /> : null}
      <p className="text-[13px]/[18px] text-[#A39C8F] mb-8 max-w-prose">
        Browse the shared Claude-memory library and compose a pack. Globals are
        yours to customize; a project preset&apos;s memories are mandatory. Your selection produces a{' '}
        <code className="text-[#DEDEDE]">/teamsync:import-memory</code> command to run in the target repo.
      </p>

      {catalogState === 'error' ? (
        <RegistryErrorCard error={catalogError} demo={demo} onRetry={() => setReloadKey((k) => k + 1)} />
      ) : (
        // Row 10 (v2.0.10): the catalog's skeleton while it loads, crossfading
        // to it in 120 ms.
        <SkeletonSwap loading={!catalog} skeleton={<MemorySkeleton />}>
        {catalog && (
        <>
          {/* ── Project & preset ── */}
          <section className="mb-8">
            <h2 className={heading}>Project &amp; preset</h2>
            <p className="text-[12px]/[16px] text-[#A39C8F] mt-1 mb-3">
              Pick a project to auto-select its preset, or choose a preset directly. New projects have no preset —
              that&apos;s fine, you&apos;ll get globals only.
            </p>
            {/* 5d and C3: TeamSync-styled lists in place of the native
                selects, with a native select's keys (components/ui/Listbox).
                data-skel pairs the block with the Memory skeleton's. */}
            <div className="flex flex-col sm:flex-row gap-3" data-skel="memory-pickers">
              <div className="flex-1 min-w-0">
                <span id={projectLabelId} className="block text-[11px]/[16px] uppercase tracking-widest text-[#A39C8F] mb-1">
                  Project
                </span>
                <Listbox
                  labelledBy={projectLabelId}
                  testId="memory-project-select"
                  value={selectedProjectId}
                  onChange={selectProject}
                  options={[
                    { value: '', label: '— none selected —' },
                    ...projects.map((p) => ({ value: p._id, label: p.title })),
                  ]}
                />
              </div>
              <div className="flex-1 min-w-0">
                <span id={presetLabelId} className="block text-[11px]/[16px] uppercase tracking-widest text-[#A39C8F] mb-1">
                  Preset
                </span>
                <Listbox
                  labelledBy={presetLabelId}
                  testId="memory-preset-select"
                  value={presetKey}
                  onChange={(key) => {
                    setPresetKey(key);
                    setPresetTouched(true);
                  }}
                  options={[
                    { value: PRESET_NONE, label: 'None (globals only)' },
                    ...presetKeys.map((k) => ({ value: k, label: k })),
                  ]}
                />
              </div>
            </div>
            {selectedProject?.github_repos?.[0] ? (
              <p className="text-[11px]/[16px] text-[#6B6560] mt-2">
                Repo: {selectedProject.github_repos[0].owner}/{selectedProject.github_repos[0].name}
                {presetKey === PRESET_NONE ? ' · no matching preset (globals only)' : ` · preset “${presetKey}”`}
              </p>
            ) : null}
          </section>

          {/* ── Mandatory preset memories ── */}
          <section className="mb-8">
            <h2 className={heading}>
              Project preset{presetKey !== PRESET_NONE ? ` — ${presetKey}` : ''}{' '}
              <span className="text-[#6B6560]">(mandatory)</span>
            </h2>
            <div className="mt-3 space-y-2">
              {presetMemories.length === 0 ? (
                <p className="text-[12px]/[16px] text-[#A39C8F]">
                  No preset selected — your pack is globals only.
                </p>
              ) : (
                presetMemories.map((m) => (
                  <MemoryConsentRow
                    key={`${m.source}:${m.id}`}
                    id={m.id}
                    name={m.name}
                    description={m.description}
                    version={m.version}
                    tags={m.tags}
                    subtags={m.subtags}
                    resolveSubtag={resolveSubtag}
                    locked
                    checked
                    onPreview={(id) => openPreview(presetMemories, id)}
                  />
                ))
              )}
            </div>
          </section>

          {/* ── Global catalog ── */}
          <section className="mb-8">
            <div className="flex items-center justify-between">
              <h2 className={heading}>
                Global memories <span className="text-[#6B6560]">(customizable)</span>
              </h2>
              <div className="flex gap-3 items-center">
                {/* The demo's library is a fixed sample: nothing new to pull. */}
                {!demo && (
                  <>
                    <button
                      type="button"
                      onClick={() => setReloadKey((k) => k + 1)}
                      disabled={catalogState === 'loading'}
                      title="Pull new additions from the registry"
                      className="text-[11px]/[16px] uppercase tracking-widest text-[#A39C8F] hover:text-[#EFECE7] transition-colors disabled:opacity-40"
                    >
                      {catalogState === 'loading' ? 'Refreshing…' : 'Refresh'}
                    </button>
                    <span className="text-[#2E2E2E]" aria-hidden="true">
                      |
                    </span>
                  </>
                )}
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  disabled={filteredGlobals.length === 0}
                  className="text-[11px]/[16px] uppercase tracking-widest text-[#A39C8F] hover:text-[#EFECE7] transition-colors disabled:opacity-40"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={clearGlobals}
                  disabled={checked.size === 0}
                  className="text-[11px]/[16px] uppercase tracking-widest text-[#A39C8F] hover:text-[#EFECE7] transition-colors disabled:opacity-40"
                >
                  Clear
                </button>
              </div>
            </div>

            {/* Filter bar */}
            <div className="mt-3 mb-3">
              <input
                type="text"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                maxLength={TEXT.search}
                placeholder="Filter by name or description…"
                className="w-full border bg-[#121212] px-3 py-2 text-sm text-[#EFECE7] border-[#2E2E2E] focus:outline-none focus:border-[#EFECE7]"
              />
              {availableSubtags.length > 0 ? (
                <div data-testid="memory-chips" className="flex flex-wrap gap-1.5 mt-2">
                  {availableSubtags.map((id) => {
                    const active = selectedSubtags.includes(id);
                    const label = resolveSubtag(id);
                    const unmapped = !subtagLabelMap.has(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => toggleSubtag(id)}
                        title={unmapped ? 'Category label not published yet — showing raw ID' : label}
                        className="text-[10px]/[14px] uppercase tracking-widest btn-trim btn-pad-1 transition-colors"
                        style={{
                          border: `1px solid ${active ? '#EFECE7' : '#2E2E2E'}`,
                          color: active ? '#121212' : '#A39C8F',
                          backgroundColor: active ? '#EFECE7' : '#232323',
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {subtagManifest && subtagManifest.subtags.length > 0 ? (
                // Row 9: a button and a Collapse in place of <details> (a
                // native <details> can't animate its height).
                <div className="mt-3 border border-[#2E2E2E] bg-[#161616]">
                  <button
                    type="button"
                    aria-expanded={categoriesOpen}
                    aria-controls={categoriesId}
                    onClick={() => setCategoriesOpen((o) => !o)}
                    className="w-full flex items-center gap-2 text-left cursor-pointer select-none px-3 py-2 text-[11px]/[16px] uppercase tracking-widest text-[#A39C8F] hover:text-[#EFECE7] transition-colors"
                  >
                    <svg
                      width="8"
                      height="8"
                      viewBox="0 0 12 12"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                      className={`flex-shrink-0 ${categoriesOpen ? 'rotate-90' : ''}`}
                    >
                      <path d="M4 2l4 4-4 4" />
                    </svg>
                    What do these categories mean?
                  </button>
                  <Collapse open={categoriesOpen} id={categoriesId}>
                    <dl className="px-3 pb-3 pt-1 space-y-2.5">
                      {subtagManifest.subtags.map((s) => (
                        <div key={s.id}>
                          <dt className="text-[11px]/[16px] uppercase tracking-widest text-[#EFECE7]">{s.label}</dt>
                          <dd className="text-[12px]/[20px] text-[#A39C8F] mt-0.5">{s.definition}</dd>
                        </div>
                      ))}
                    </dl>
                  </Collapse>
                </div>
              ) : null}
            </div>

            <p className={`${sub} mb-2`}>
              {checked.size} selected · {filteredGlobals.length} of {globals.length} shown
            </p>

            {/* 5e: flex gap (not space-y margins), so a leaving row's space
                closes in one motion. Under reduced motion the rows are plain
                and a filtered-out row is gone at once. */}
            <div className="relative flex flex-col gap-2" data-testid="memory-rows">
              {reducedMotion ? (
                filteredGlobals.length === 0 ? (
                  <p className="text-[12px]/[16px] text-[#A39C8F]">No memories match your filter.</p>
                ) : (
                  filteredGlobals.map((m) => (
                    <div key={`${m.source}:${m.id}`}>{globalRow(m)}</div>
                  ))
                )
              ) : (
                <AnimatePresence mode="popLayout" initial={false}>
                  {filteredGlobals.length === 0 ? (
                    <motion.p
                      key="no-match"
                      layout
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={rowTransition}
                      className="text-[12px]/[16px] text-[#A39C8F]"
                    >
                      No memories match your filter.
                    </motion.p>
                  ) : null}
                  {filteredGlobals.map((m) => (
                    <motion.div
                      key={`${m.source}:${m.id}`}
                      layout
                      initial={{ opacity: 0, x: -24 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -24, pointerEvents: 'none' }}
                      transition={rowTransition}
                    >
                      {globalRow(m)}
                    </motion.div>
                  ))}
                </AnimatePresence>
              )}
            </div>
          </section>

          {/* ── Your pack ── */}
          <section className="mb-8 border-t border-[#2E2E2E] pt-6">
            <h2 className={heading}>Your pack</h2>
            <p className="text-[11px]/[16px] text-[#6B6560] mt-1 mb-3">{stamp.summary}</p>

            {command.empty ? (
              <p className="text-[12px]/[16px] text-[#E08B7E]">
                Nothing selected yet — choose a preset or tick at least one global memory.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                <div
                  className="font-mono text-[12px]/[16px] px-3 py-2.5 border border-[#2E2E2E] bg-[#121212] text-[#DEDEDE] break-all"
                  style={{ overflowX: 'auto' }}
                >
                  {command.command}
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={copyCommand}
                    className="text-xs uppercase tracking-widest btn-trim btn-pad-2 border border-[#EFECE7] bg-[#EFECE7] text-[#121212] hover:bg-transparent hover:text-[#EFECE7] transition-colors"
                  >
                    {copied ? 'Copied' : 'Copy command'}
                  </button>
                  <span className="text-[11px]/[16px] text-[#6B6560]">Run it at the target repo root.</span>
                </div>
              </div>
            )}
          </section>
        </>
        )}
        </SkeletonSwap>
      )}

      {shownPreview ? (
        <MemoryPreviewModal open={preview !== null} preview={shownPreview} onClose={() => setPreview(null)} />
      ) : null}
    </div>
  );
}

// ── Registry-unreachable / error card (access prerequisite surface) ──────────
// Demo copy: the library is a sample served from demo_base, not GitHub, so the
// card shows only what went wrong: no GitHub prerequisite, no registry repo and
// no Retry (nothing a visitor could change would make a retry succeed).
function RegistryErrorCard({
  error,
  demo,
  onRetry,
}: {
  error: CatalogError | null;
  demo: boolean;
  onRetry: () => void;
}) {
  const loc = demo ? undefined : error?.location;
  const message: Record<string, string> = {
    registry_unreachable: 'The memory registry could not be read.',
    no_registry_access: 'Your GitHub account cannot access the registry repository.',
    no_github_token: 'Connect GitHub to read the registry.',
    session_expired: 'Your GitHub session expired — reconnect GitHub and retry.',
    network_error: 'Network error reaching the registry.',
    rate_limited: TOO_MANY_ATTEMPTS,
  };
  return (
    <div className="border border-[#3A3A3A] bg-[#1C1C1C] p-5">
      <p className="text-sm text-[#EFECE7] mb-1">{message[error?.error ?? ''] ?? 'Could not load the registry.'}</p>
      {loc ? (
        <p className="text-[12px]/[16px] text-[#A39C8F] mb-2">
          Registry: <code className="text-[#DEDEDE]">{loc.owner}/{loc.name}@{loc.ref}</code>
        </p>
      ) : null}
      {/* The operator prerequisite explains an unreadable registry, not an
          account with no GitHub connection or an expired GitHub session. */}
      {!demo && error?.error !== 'no_github_token' && error?.error !== 'session_expired' && (
      <p className="text-[12px]/[16px] text-[#A39C8F] mb-3">
        TeamSync needs read access to the claude-memory-registry repository on GitHub. A team admin can point it
        at another repository.
      </p>
      )}
      {demo ? null : (
        <button
          type="button"
          onClick={onRetry}
          className="text-xs uppercase tracking-widest btn-trim btn-pad-1.5 border border-[#2E2E2E] text-[#EFECE7] hover:border-[#EFECE7] transition-colors"
        >
          Retry
        </button>
      )}
    </div>
  );
}

// ── Lazy `.md` preview modal ─────────────────────────────────────────────────
function MemoryPreviewModal({
  open,
  preview,
  onClose,
}: {
  open: boolean;
  preview: { item: MemoryCatalogItem; data: MemoryFrontmatter | null; loading: boolean; error?: string };
  onClose: () => void;
}) {
  const { item, data, loading, error } = preview;
  const body = data?.body ?? '';
  const truncated = body.length > 4000;
  // On the shared overlay (v2.0.10): fades in and out; Escape (new, Q5) and
  // a backdrop click close it.
  return (
    <Overlay
      open={open}
      onClose={onClose}
      ariaLabel={`Preview ${item.name}`}
      style={{
        backgroundColor: '#1C1C1C',
        border: '1px solid #3A3A3A',
        borderRadius: 4,
        width: 560,
        maxWidth: '92vw',
        maxHeight: '85vh',
        color: '#EFECE7',
        boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
      }}
      bodyClassName="p-6"
    >
        <div className="flex items-start justify-between gap-3 mb-2">
          <h3 style={{ fontSize: 15, lineHeight: '22px', fontWeight: 600, margin: 0 }}>{item.name}</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-[11px]/[16px] uppercase tracking-widest text-[#A39C8F] hover:text-[#EFECE7] transition-colors"
          >
            Close
          </button>
        </div>
        {loading ? (
          <p className="text-[12px]/[16px] text-[#A39C8F]">Loading…</p>
        ) : error ? (
          <p className="text-[12px]/[16px] text-[#E08B7E]">{error}</p>
        ) : (
          <>
            {data?.description ? (
              <p className="text-[12px]/[16px] text-[#A39C8F] mb-3">{data.description}</p>
            ) : null}
            <pre
              className="text-[12px]/[16px] text-[#DEDEDE] whitespace-pre-wrap"
              style={{ fontFamily: 'ui-monospace, monospace', margin: 0 }}
            >
              {body.slice(0, 4000)}
              {truncated ? '\n\n… (truncated)' : ''}
            </pre>
          </>
        )}
    </Overlay>
  );
}
