'use client';

/**
 * ObsidianModeToggle — Phase 19 (PC-06 WIKI-08), Plan 19-05 Task 3.
 *
 * Project-settings control for `.obsidian/` handling:
 *   - a toggle between `gitignored` and `committed` (PATCHes
 *     /api/projects/[id]/obsidian-mode → Project.obsidian_commit_mode).
 *   - a SEPARATE explicit "Write `.obsidian/` to .gitignore" button that POSTs
 *     `{ action: 'write_gitignore' }`. This is the ONLY path that mutates the
 *     repo (OPEN-5: lazy + opt-in; no auto-commit on import or mode flip). The
 *     `{ written | reason }` result is surfaced as a small status line.
 *
 * Self-contained — mount it into a project-settings surface (the host-wiring is
 * a follow-up). Dark palette per 19-PATTERNS S10.
 */

import { useState } from 'react';
import { bodyErrorText, logRefusal } from '@/components/error-text';

/** Approved by David (2026-12-21): writing .obsidian/ to .gitignore failed. */
export const GITIGNORE_NOT_UPDATED = 'Could not update .gitignore. Try again.';

type ObsidianMode = 'gitignored' | 'committed';

interface ObsidianModeToggleProps {
  project_id: string;
  mode: ObsidianMode;
  onChange?: (mode: ObsidianMode) => void;
}

export default function ObsidianModeToggle({
  project_id,
  mode,
  onChange,
}: ObsidianModeToggleProps) {
  const [current, setCurrent] = useState<ObsidianMode>(mode);
  const [busy, setBusy] = useState(false);
  const [writeStatus, setWriteStatus] = useState<string | null>(null);

  async function setMode(next: ObsidianMode) {
    if (busy || next === current) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/projects/${project_id}/obsidian-mode`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: next }),
      });
      if (res.ok) {
        setCurrent(next);
        onChange?.(next);
      }
    } finally {
      setBusy(false);
    }
  }

  async function writeGitignore() {
    if (busy) return;
    setBusy(true);
    setWriteStatus(null);
    try {
      const res = await fetch(`/api/projects/${project_id}/obsidian-mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'write_gitignore' }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        written?: boolean;
        reason?: string;
        error?: string;
        conflict?: boolean;
      };
      if (!res.ok) {
        setWriteStatus(
          data.conflict
            ? 'Repo changed — pull and retry'
            : // Never `Failed: <code>` or the status (David, 2026-12-20).
              bodyErrorText(data, res.status, GITIGNORE_NOT_UPDATED, 'obsidian gitignore'),
        );
      } else if (data.written) {
        setWriteStatus('Added .obsidian/ to .gitignore');
      } else {
        setWriteStatus(
          data.reason === 'already_present'
            ? '.obsidian/ already ignored'
            : 'No change',
        );
      }
    } catch {
      logRefusal('obsidian gitignore', 'network');
      setWriteStatus(GITIGNORE_NOT_UPDATED);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs uppercase tracking-widest text-[#A39C8F] mb-1 block">
        .obsidian/ handling
      </span>

      <div className="flex gap-2" role="group" aria-label="Obsidian commit mode">
        {(['gitignored', 'committed'] as const).map((m) => (
          <button
            key={m}
            type="button"
            disabled={busy}
            onClick={() => setMode(m)}
            className="text-xs uppercase tracking-widest pb-0.5 disabled:opacity-50"
            style={{
              color: current === m ? '#EFECE7' : '#A39C8F',
              borderBottom:
                current === m ? '2px solid #EFECE7' : '2px solid transparent',
            }}
          >
            {m}
          </button>
        ))}
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={writeGitignore}
        className="self-start btn-trim btn-pad-1.5 text-xs uppercase tracking-widest border border-[#2E2E2E] text-[#EFECE7] hover:bg-[#232323] disabled:opacity-50"
      >
        Write .obsidian/ to .gitignore
      </button>

      {writeStatus && (
        <span className="text-xs text-[#A39C8F]" role="status">
          {writeStatus}
        </span>
      )}
    </div>
  );
}
