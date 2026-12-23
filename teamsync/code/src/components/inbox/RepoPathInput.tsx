'use client';

/**
 * RepoPathInput — a single-line file-path field with repo-aware autocomplete +
 * an "add" button (v2.0.6). Shared by the Create Issue modal (builds the
 * context_files list) and the expanded-issue ContextFilesPanel (attaches one
 * path at a time). Mirrors the ReplyComposer @mention dropdown interaction and
 * the ContextFilesPanel +Attach chrome.
 *
 * As the user types, it suggests EXISTING repo paths (substring match, case-
 * insensitive) so paths autofill and typos are avoided. A path that is NOT in
 * the repo is still allowed — it surfaces a non-blocking warning ("not in the
 * repo — will attach anyway", e.g. a file to be created later) rather than
 * rejecting it. The parent owns the list of added paths + removal; this
 * component only produces the next path via `onAdd`.
 */

import { useMemo, useRef, useState } from 'react';
import { TEXT } from '@/lib/limits';
import Reveal from '@/components/ui/Reveal';

interface RepoPathInputProps {
  /** Repo file paths for suggestions (from useRepoPaths). */
  paths: string[];
  /** Called with the chosen/typed path on add (Enter / +Add / suggestion click). */
  onAdd: (path: string) => void;
  /** Paths already added — excluded from suggestions. */
  exclude?: string[];
  /** True while the repo path list is still loading. */
  loading?: boolean;
  /** Disable the field (e.g. an attach POST in flight). */
  disabled?: boolean;
  placeholder?: string;
  /** Add-button label. Defaults to "+Attach". */
  addLabel?: string;
  /** External message to surface under the field (a plain sentence, never a code). */
  error?: string | null;
  /** aria-label / id base for the field. */
  idBase?: string;
}

const MAX_SUGGESTIONS = 8;

export default function RepoPathInput({
  paths,
  onAdd,
  exclude = [],
  loading = false,
  disabled = false,
  placeholder = 'docs/notes.md',
  addLabel = '+Attach',
  error = null,
  idBase = 'repo-path',
}: RepoPathInputProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const fieldRowRef = useRef<HTMLDivElement>(null);

  const trimmed = query.trim();
  const excludeSet = useMemo(() => new Set(exclude), [exclude]);

  const suggestions = useMemo(() => {
    if (trimmed.length === 0) return [];
    const q = trimmed.toLowerCase();
    const out: string[] = [];
    for (const p of paths) {
      // A path longer than an issue can keep is never offered.
      if (excludeSet.has(p) || p.length > TEXT.contextPath) continue;
      if (p.toLowerCase().includes(q)) {
        out.push(p);
        if (out.length >= MAX_SUGGESTIONS) break;
      }
    }
    return out;
  }, [paths, excludeSet, trimmed]);

  // A typed path we have a repo list for, that matches nothing exactly → warn
  // (but still allow — it may be a file the user intends to create). No warning
  // when the list is empty/loading (non-git project or first paint).
  const pathExists = paths.includes(trimmed);
  const showUnknownWarning =
    trimmed.length > 0 && !loading && paths.length > 0 && !pathExists;

  const listboxId = `${idBase}-listbox`;

  function add(path: string) {
    const value = path.trim();
    if (value.length === 0 || disabled) return;
    onAdd(value);
    setQuery('');
    setOpen(false);
    setHighlight(0);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (open && suggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlight((i) => Math.min(i + 1, suggestions.length - 1));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlight((i) => Math.max(0, i - 1));
        return;
      }
      if (e.key === 'Escape') {
        setOpen(false);
        return;
      }
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      // Prefer the highlighted suggestion; otherwise add the raw typed path.
      const chosen =
        open && suggestions.length > 0 ? suggestions[highlight] : trimmed;
      add(chosen);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="relative">
        <div ref={fieldRowRef} className="flex items-center gap-2">
          <input
            type="text"
            role="combobox"
            aria-expanded={open && suggestions.length > 0}
            aria-controls={listboxId}
            aria-autocomplete="list"
            autoComplete="off"
            maxLength={TEXT.contextPath}
            aria-label="Context file path"
            placeholder={placeholder}
            disabled={disabled}
            className="flex-1 min-w-0 bg-[#121212] border border-[#2E2E2E] text-[#EFECE7] text-xs px-2 py-1 placeholder:text-[#5A5A5A] disabled:opacity-50"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
              setHighlight(0);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={handleKeyDown}
          />
          <button
            type="button"
            onClick={() => add(trimmed)}
            disabled={disabled || trimmed.length === 0}
            className="flex-shrink-0 btn-trim btn-pad-1 text-xs uppercase tracking-widest border border-[#2E2E2E] text-[#EFECE7] hover:bg-[#232323] disabled:opacity-50"
          >
            {addLabel}
          </button>
        </div>

        {/* 5b: the list fades and reveals downward, 100 ms. Q7: fixed under
            the field row, so Create Issue's scroller never cuts it off. */}
        <Reveal
          open={open && trimmed.length > 0 && (suggestions.length > 0 || loading)}
          anchor={fieldRowRef}
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-10 mt-1 max-h-48 overflow-y-auto bg-[#232323] border border-[#2E2E2E]"
        >
            {loading && suggestions.length === 0 ? (
              <p className="px-2 py-1.5 text-xs text-[#A39C8F]">Loading paths…</p>
            ) : (
              suggestions.map((p, i) => (
                <button
                  key={p}
                  type="button"
                  role="option"
                  aria-selected={i === highlight}
                  className="w-full flex items-center px-2 py-1.5 text-left text-xs text-[#EFECE7] font-mono truncate"
                  style={{
                    backgroundColor: i === highlight ? '#2E2E2E' : 'transparent',
                  }}
                  // preventDefault keeps focus so onBlur doesn't close the list
                  // before the click registers.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlight(i)}
                  onClick={() => add(p)}
                >
                  {p}
                </button>
              ))
            )}
        </Reveal>
      </div>

      {showUnknownWarning && (
        <span className="text-xs text-[#D0A770]">
          Not in the repo — will attach anyway (e.g. a file to be created).
        </span>
      )}
      {error && <span className="text-xs text-[#D08770]">{error}</span>}
    </div>
  );
}
