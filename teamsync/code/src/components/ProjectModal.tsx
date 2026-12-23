'use client';

import { useState, useEffect, useId } from 'react';
import type { ProjectListItem, TodoItem } from '@/types/project';
import ProjectForm from './ProjectForm';
import ConfirmDialog from './ConfirmDialog';
import { DiscardConfirmDialog, DISCARD_CLOSE_MESSAGE } from './ConfirmDialog';
import Overlay from './ui/Overlay';

/** The panel's fade (as `Overlay` sets it) and the drag highlight's border, both 150 ms, snappy. */
const DRAG_HIGHLIGHT_TRANSITION =
  'opacity var(--motion-base) var(--motion-ease-snappy), border-color var(--motion-base) var(--motion-ease-snappy)';

interface ProjectModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  project?: ProjectListItem;
  availableTags: { slug: string; label: string }[];
  onSuccess: (project: ProjectListItem) => void;
  onClose: () => void;
  onTagCreated?: (tag: { slug: string; label: string }) => void;
  onTodosImported?: (todos: TodoItem[]) => void;
  /** False when the server has no TRACKED_PATHS_ROOT: the form hides Paths (lib/tracked-paths.ts). */
  trackedPathsEnabled?: boolean;
}

export default function ProjectModal({
  isOpen,
  mode,
  project,
  availableTags,
  onSuccess,
  onClose,
  onTagCreated,
  onTodosImported,
  trackedPathsEnabled = true,
}: ProjectModalProps) {
  const [showArchiveConfirm, setShowArchiveConfirm] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [isFormDirty, setIsFormDirty] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [droppedFile, setDroppedFile] = useState<File | null>(null);
  const titleId = useId();

  // Reset dirty state on open
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset dirty flag when the modal (re)opens (sync to the isOpen prop); genuine effect
    if (isOpen) setIsFormDirty(false);
  }, [isOpen]);

  function handleCloseAttempt() {
    if (isFormDirty) {
      setShowDiscardConfirm(true);
    } else {
      onClose();
    }
  }

  // Escape and a backdrop click go through the same close attempt (the
  // shared overlay sends Escape to the topmost overlay only, so an open
  // confirmation takes it first).

  async function handleArchiveConfirm() {
    if (!project) return;
    setIsArchiving(true);
    try {
      const res = await fetch(`/api/projects/${project._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'archived' }),
      });
      if (res.ok) {
        const data = await res.json();
        const updated: ProjectListItem = (data as { project: ProjectListItem }).project ?? data;
        setShowArchiveConfirm(false);
        onSuccess(updated);
        onClose();
      }
    } catch {
      // silent fail — dialog stays open
    } finally {
      setIsArchiving(false);
    }
  }

  const modalTitle = mode === 'create' ? 'New Project' : 'Edit Project';

  return (
    <>
      <Overlay
        open={isOpen}
        onClose={handleCloseAttempt}
        labelledBy={titleId}
        className={`bg-[#232323] border shadow-2xl w-full max-w-lg max-h-[90vh] ${
          dragActive ? 'border-[#EFECE7]/50 ring-2 ring-[#EFECE7]/20' : 'border-[#383838]'
        }`}
        // The drag highlight's border eases over 150 ms again (Tailwind's
        // transition-colors before v2.0.10), beside the overlay's own fade.
        style={{ transition: DRAG_HIGHLIGHT_TRANSITION }}
        panelProps={{
          onDragOver: (e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragActive(true);
          },
          onDragLeave: (e) => {
            e.preventDefault();
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setDragActive(false);
            }
          },
          onDrop: (e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragActive(false);
            const file = e.dataTransfer.files[0];
            if (file && file.name.endsWith('.md')) {
              setDroppedFile(file);
            }
          },
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#2E2E2E]">
          <h2 id={titleId} className="text-base font-semibold text-[#EFECE7] uppercase tracking-widest">
            {modalTitle}
          </h2>
          <button
            type="button"
            onClick={handleCloseAttempt}
            className="text-[#A39C8F] hover:text-[#EFECE7] transition-colors text-xl leading-none"
            aria-label="Close modal"
          >
            ×
          </button>
        </div>

        {/* Form */}
        <div className="px-6 py-4">
          <ProjectForm
            mode={mode}
            project={project}
            availableTags={availableTags}
            onSuccess={(updated) => {
              setIsFormDirty(false);
              setDroppedFile(null);
              onSuccess(updated);
              onClose();
            }}
            onCancel={handleCloseAttempt}
            onArchive={mode === 'edit' ? () => setShowArchiveConfirm(true) : undefined}
            onTagCreated={onTagCreated}
            onDirtyChange={setIsFormDirty}
            droppedFile={droppedFile}
            onDropHandled={() => setDroppedFile(null)}
            onTodosImported={onTodosImported}
            trackedPathsEnabled={trackedPathsEnabled}
          />
        </div>
      </Overlay>

      {/* Archive confirmation dialog — rendered outside the modal panel to avoid stacking issues */}
      <ConfirmDialog
        isOpen={showArchiveConfirm && !isArchiving}
        title="Archive project?"
        message="It will be hidden from the active list."
        confirmLabel="Archive"
        cancelLabel="Cancel"
        onConfirm={handleArchiveConfirm}
        onCancel={() => setShowArchiveConfirm(false)}
      />

      <DiscardConfirmDialog
        isOpen={showDiscardConfirm}
        message={DISCARD_CLOSE_MESSAGE}
        onConfirm={() => {
          setShowDiscardConfirm(false);
          setIsFormDirty(false);
          onClose();
        }}
        onCancel={() => setShowDiscardConfirm(false)}
      />
    </>
  );
}
