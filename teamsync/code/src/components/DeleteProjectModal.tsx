'use client';

import { useState, useEffect, useId } from 'react';
import { isDemoRefusal } from '@/lib/demo';
import { useLinger } from '@/hooks/usePresence';
import Overlay, { OVERLAY_EXIT_MS } from './ui/Overlay';
import { TEXT } from '@/lib/limits';
import { responseErrorText } from './error-text';
import type { ProjectListItem, AccountListItem } from '@/types/project';

/**
 * Two-mode destructive confirm:
 *  - mode="archive" — PATCH {status:'archived'}. Reversible: the project
 *    leaves the default list but keeps threads/tasks/history and can be
 *    restored (re-import the repo or the archived filter).
 *  - mode="delete" (default) — DELETE /api/projects/[id]. Irreversible hard
 *    delete: removes the project and cascades its threads/history. Gated by
 *    type-to-confirm: the red button stays disabled until the typed value
 *    exactly matches the project title (case-sensitive, surrounding
 *    whitespace trimmed). Archive mode has no typing friction.
 */
interface DeleteProjectModalProps {
  isOpen: boolean;
  mode?: 'archive' | 'delete';
  project: ProjectListItem | undefined;
  accounts: AccountListItem[];
  onSuccess: (projectId: string) => void;
  onClose: () => void;
}

export default function DeleteProjectModal({
  isOpen,
  mode = 'delete',
  project: projectProp,
  accounts,
  onSuccess,
  onClose,
}: DeleteProjectModalProps) {
  // The project stays on screen while the modal fades out, even when the
  // caller clears it as it closes.
  const project = useLinger(isOpen ? projectProp : null, OVERLAY_EXIT_MS).value;
  const titleId = useId();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Type-to-confirm friction — hard delete ONLY. Archive has no gate.
  const [confirmText, setConfirmText] = useState('');

  const isArchive = mode === 'archive';
  // Exact, case-sensitive title match; surrounding whitespace is forgiven.
  const deleteLocked = !isArchive && confirmText.trim() !== (project?.title ?? '');

  // Reset error + typed confirmation when modal opens
  useEffect(() => {
    if (isOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset modal state when it (re)opens (sync to the isOpen prop); genuine effect
      setError(null);
      setConfirmText('');
    }
  }, [isOpen]);

  if (!project) return null;

  const contributors = accounts.filter((a) =>
    project.contributors.includes(a._id)
  );

  async function handleConfirm() {
    if (!project) return;
    if (deleteLocked) return; // belt-and-suspenders behind the disabled button
    setIsBusy(true);
    setError(null);
    try {
      const res = isArchive
        ? await fetch(`/api/projects/${project._id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'archived' }),
          })
        : await fetch(`/api/projects/${project._id}`, {
            method: 'DELETE',
          });
      if (!res.ok) {
        // The demo copy's refusal (a sample project's delete): its toast says why.
        if (isDemoRefusal(res)) {
          setIsBusy(false);
          onClose();
          return;
        }
        // A plain sentence from the server or the modal's own; never a code or
        // developer text such as "status must be active, paused or archived".
        setError(
          await responseErrorText(
            res,
            `Failed to ${isArchive ? 'archive' : 'delete'} project. Please try again.`,
            isArchive ? 'project archive' : 'project delete',
          ),
        );
        setIsBusy(false);
        return;
      }
      onSuccess(project._id);
      onClose();
    } catch {
      setError('Network error. Please try again.');
      setIsBusy(false);
    }
  }

  return (
    <Overlay
      open={isOpen && !!projectProp}
      onClose={onClose}
      labelledBy={titleId}
      className={`w-full max-w-md border bg-[#232323] ${isArchive ? 'border-[#383838]' : 'border-red-900'}`}
      header={
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#383838]">
          <h2 id={titleId} className="text-sm font-semibold text-[#EFECE7] uppercase tracking-widest">
            {isArchive ? 'Archive Project' : 'Delete Project'}
          </h2>
          <button
            onClick={onClose}
            className="text-[#A39C8F] hover:text-[#EFECE7] transition-colors text-lg leading-none"
            aria-label="Close"
          >
            &times;
          </button>
        </div>
      }
      footer={
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#383838]">
          <button
            onClick={onClose}
            disabled={isBusy}
            className="text-xs text-[#A39C8F] hover:text-[#EFECE7] transition-colors uppercase tracking-widest disabled:opacity-50"
          >
            Cancel
          </button>
          {isArchive ? (
            <button
              onClick={handleConfirm}
              disabled={isBusy}
              className="border border-[#EFECE7] bg-[#232323] text-[#EFECE7] btn-trim btn-pad-2 text-xs uppercase tracking-widest hover:bg-[#EFECE7] hover:text-[#121212] transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isBusy ? 'Archiving...' : 'Archive Project'}
            </button>
          ) : (
            <button
              onClick={handleConfirm}
              disabled={isBusy || deleteLocked}
              className="border border-red-700 bg-red-900 text-[#EFECE7] btn-trim btn-pad-2 text-xs uppercase tracking-widest hover:bg-red-800 transition-colors font-medium disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isBusy ? 'Deleting...' : 'Delete Forever'}
            </button>
          )}
        </div>
      }
    >
      <div className="px-6 py-5 flex flex-col gap-4">
        {/* Project name */}
        <p className="text-[#EFECE7] text-base font-semibold break-words">{project.title}</p>

        {/* Consequence copy — archive is reversible, delete is not */}
        {isArchive ? (
          <p className="text-xs text-[#A39C8F] leading-relaxed">
            Archiving removes this project from your project list but keeps all
            threads, tasks, and history. Restore it any time by re-importing the
            repo or via the archived filter.
          </p>
        ) : (
          <p className="text-xs text-[#EF4444] leading-relaxed">
            Permanently delete — this removes the project <strong>and</strong>{' '}
            all of its threads and history. This cannot be undone. If you want
            the project out of the way but recoverable, archive it instead.
          </p>
        )}

        {/* Type-to-confirm gate — hard delete only */}
        {!isArchive && (
          <div>
            <label
              htmlFor="delete-confirm-title"
              className="text-xs text-[#A39C8F] uppercase tracking-widest mb-2 block"
            >
              Type the project name (
              <span className="normal-case tracking-normal text-[#EFECE7]">{project.title}</span>
              ) to confirm
            </label>
            <input
              id="delete-confirm-title"
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={project.title}
              autoComplete="off"
              spellCheck={false}
              // The title limit, or the title itself if it was saved under an older, longer one.
              maxLength={Math.max(TEXT.projectTitle, project.title.length)}
              className="w-full bg-[#121212] border border-[#383838] px-3 py-2 text-sm text-[#EFECE7] placeholder:text-[#A39C8F]/40 focus:outline-none focus:border-red-700"
            />
          </div>
        )}

        {/* Contributors list */}
        <div>
          <p className="text-xs text-[#A39C8F] uppercase tracking-widest mb-2">Contributors</p>
          {contributors.length === 0 ? (
            <p className="text-xs text-[#A39C8F]">No contributors yet</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {contributors.map((c) => (
                <li key={c._id} className="text-sm text-[#EFECE7]">
                  {c.name}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Inline error */}
        {error && (
          <p className="text-xs text-red-400" role="alert">{error}</p>
        )}
      </div>

    </Overlay>
  );
}
