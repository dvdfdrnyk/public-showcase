'use client';

/**
 * DisambiguationPicker — Phase 19 (PC-06 WIKI-03), Plan 19-04 Task 2.
 *
 * Modal/popover surfaced when an ambiguous `[[wikilink]]` (a target whose
 * basename matches >1 `.md` file) is clicked. Lists the candidate paths; the
 * selected path is passed back via `onSelect` (the caller navigates directly —
 * NO re-resolve loop; Pitfall 3). ESC or backdrop click closes.
 *
 * Dark palette per 19-PATTERNS S10 (analog: the inbox picker chrome). Pure
 * presentational component — no data fetching, no resolution; the candidate
 * list is handed in by the renderer (it lives inline on the anchor's
 * `data-paths`).
 */

import Overlay, { OVERLAY_EXIT_MS } from '@/components/ui/Overlay';
import { useLinger } from '@/hooks/usePresence';

interface DisambiguationPickerProps {
  open: boolean;
  /** The wikilink target that was ambiguous, e.g. "Foo". */
  target: string;
  /** Candidate repo paths the target could resolve to. */
  paths: string[];
  /** Called with the chosen path; caller navigates directly (no re-resolve). */
  onSelect: (path: string) => void;
  /** Called on ESC / backdrop click / after a selection. */
  onClose: () => void;
}

export default function DisambiguationPicker({
  open,
  target,
  paths,
  onSelect,
  onClose,
}: DisambiguationPickerProps) {
  // ESC or a backdrop click closes it (the shared overlay, with the full
  // backdrop). The target and paths stay while it fades out, even though the
  // callers clear them as it closes (compared as text, so a new array with
  // the same paths changes nothing).
  const shownTarget = useLinger(open ? target : null, OVERLAY_EXIT_MS).value ?? '';
  const shownPaths = useLinger(open ? paths.join('\n') : null, OVERLAY_EXIT_MS).value;
  const listed = shownPaths ? shownPaths.split('\n') : [];

  function handleSelect(path: string) {
    onSelect(path);
    onClose();
  }

  return (
    <Overlay
      open={open}
      onClose={onClose}
      ariaLabel={`Multiple notes named ${shownTarget}`}
      className="w-full max-w-md border border-[#2E2E2E] bg-[#1C1C1C] shadow-xl"
      panelProps={{ onClick: (e) => e.stopPropagation() }}
    >
        <div className="px-4 py-3 border-b border-[#2E2E2E] flex items-center gap-3">
          <span className="flex-1 text-sm font-semibold text-[#EFECE7] leading-tight min-w-0">
            Multiple notes named &ldquo;{shownTarget}&rdquo;
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-[#A39C8F] hover:text-[#EFECE7] text-xs uppercase tracking-widest transition-colors"
          >
            Close
          </button>
        </div>
        <ul className="max-h-80 overflow-y-auto">
          {listed.map((path) => (
            <li key={path}>
              <button
                type="button"
                onClick={() => handleSelect(path)}
                className="w-full text-left px-4 py-2.5 text-sm font-mono text-[#EFECE7] border-b border-[#232323] last:border-b-0 hover:bg-[#232323] transition-colors"
              >
                {path}
              </button>
            </li>
          ))}
        </ul>
    </Overlay>
  );
}
