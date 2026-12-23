'use client';

/**
 * NotesList — outreach profile Notes section renderer
 * (CONTEXT D-06; PATTERNS §13).
 *
 * Compact list of `.md` files in `notes/`. Clicking a row expands inline to
 * show the file body via MarkdownRenderer. Lazy-load only: first expand
 * triggers the fetch; subsequent toggles reuse cached state.
 *
 * Animation pattern (chevron rotate + `grid-template-rows: 0fr → 1fr`) is
 * copied from MarkdownRenderer.tsx's `CollapsibleSubSection` (PATTERNS §13).
 */

import { useId, useState } from 'react';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import Collapse from '@/components/ui/Collapse';

interface NotesListProps {
  project_id: string;
  note_paths: string[];
}

interface NoteRowState {
  expanded: boolean;
  content: string | null;
  loading: boolean;
  error: boolean;
}

function stripFolderPrefix(path: string): string {
  const lastSlash = path.lastIndexOf('/');
  return lastSlash === -1 ? path : path.slice(lastSlash + 1);
}

export function NotesList({ project_id, note_paths }: NotesListProps) {
  if (note_paths.length === 0) {
    return (
      <p className="text-[#A39C8F] text-sm">
        No notes yet. Add markdown files to the notes/ folder.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {note_paths.map((path) => (
        <NoteRow key={path} project_id={project_id} path={path} />
      ))}
    </div>
  );
}

function NoteRow({ project_id, path }: { project_id: string; path: string }) {
  const contentId = useId();
  const [state, setState] = useState<NoteRowState>({
    expanded: false,
    content: null,
    loading: false,
    error: false,
  });

  async function handleToggle() {
    // Collapse: just flip the flag — keep cached content for next expand.
    if (state.expanded) {
      setState((prev) => ({ ...prev, expanded: false }));
      return;
    }
    // Expand: if we already have content, just flip the flag (cache hit).
    if (state.content !== null) {
      setState((prev) => ({ ...prev, expanded: true }));
      return;
    }
    // First expand: lazy-fetch the file.
    setState((prev) => ({ ...prev, expanded: true, loading: true, error: false }));
    try {
      const res = await fetch(
        `/api/projects/${project_id}/repo/file?path=${encodeURIComponent(path)}`,
      );
      if (!res.ok) {
        setState({ expanded: true, content: null, loading: false, error: true });
        return;
      }
      const data = (await res.json()) as { content?: string };
      setState({
        expanded: true,
        content: typeof data.content === 'string' ? data.content : '',
        loading: false,
        error: false,
      });
    } catch {
      setState({ expanded: true, content: null, loading: false, error: true });
    }
  }

  return (
    <div className="border border-[#2E2E2E] bg-[#1C1C1C] hover:border-[#383838] transition-colors">
      <button
        type="button"
        className="w-full px-3 py-2 cursor-pointer select-none flex items-center gap-2 text-left"
        onClick={handleToggle}
        aria-expanded={state.expanded}
        aria-controls={contentId}
      >
        <span className="flex-1 text-sm text-[#EFECE7] leading-tight min-w-0 truncate">
          {stripFolderPrefix(path)}
        </span>
        <svg
          width="10"
          height="10"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`text-[#A39C8F] transition-transform duration-250 flex-shrink-0 ${state.expanded ? 'rotate-180' : ''}`}
        >
          <path d="M2 4l4 4 4-4" />
        </svg>
      </button>
      {/* B3, row 9: the height, then the fade (closing: the fade, then the height), 200 ms. */}
      <Collapse open={state.expanded} id={contentId}>
          <div className="border-t border-[#2E2E2E] px-3 py-3">
            {state.loading && (
              <p className="text-[#A39C8F] text-xs">Loading...</p>
            )}
            {state.error && (
              <p className="text-[#A39C8F] text-xs">
                Could not load this note.
              </p>
            )}
            {!state.loading && !state.error && state.content !== null && (
              <MarkdownRenderer body={state.content} />
            )}
          </div>
      </Collapse>
    </div>
  );
}
