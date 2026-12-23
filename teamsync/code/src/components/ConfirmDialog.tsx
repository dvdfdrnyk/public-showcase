'use client';

import { useId, useRef } from 'react';
import { DestructiveButton } from './ProjectActionButtons';
import Overlay from './ui/Overlay';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * A confirmation on the shared overlay (`ui/Overlay.tsx`): portaled to
 * `<body>`, so it covers the whole page, the nav and the banner even when
 * opened from inside the drawer or another modal; it fades in and out over
 * 150 ms, on top of whatever opened it, with its own backdrop. Escape and a
 * click on the backdrop cancel; Cancel has focus when it opens.
 */
export default function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  return (
    <Overlay
      open={isOpen}
      onClose={onCancel}
      labelledBy={titleId}
      initialFocus={cancelRef}
      className="bg-[#232323] border border-[#383838] shadow-2xl max-w-sm w-full"
      bodyClassName="p-6"
    >
      <h2 id={titleId} className="text-base font-semibold text-[#EFECE7] mb-2 uppercase tracking-widest">
        {title}
      </h2>
      <p className="text-sm text-[#A39C8F] mb-6">{message}</p>

      <div className="flex items-center justify-end gap-3">
        <button
          ref={cancelRef}
          type="button"
          onClick={onCancel}
          className="btn-trim btn-pad-2 text-xs font-medium text-[#A39C8F] border border-[#2E2E2E] bg-transparent uppercase tracking-widest hover:border-[#EFECE7] hover:text-[#EFECE7] transition-colors"
        >
          {cancelLabel}
        </button>
        {destructive ? (
          <DestructiveButton onClick={onConfirm} label={confirmLabel} className="btn-trim btn-pad-2 text-xs" />
        ) : (
          <button
            type="button"
            onClick={onConfirm}
            className="btn-trim btn-pad-2 text-xs font-medium uppercase tracking-widest transition-colors border text-[#121212] bg-[#EFECE7] border-[#EFECE7] hover:bg-transparent hover:text-[#EFECE7]"
          >
            {confirmLabel}
          </button>
        )}
      </div>
    </Overlay>
  );
}

// ─── Preset wrappers ──────────────────────────────────────────────────────

interface DeleteConfirmDialogProps {
  isOpen: boolean;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function DeleteConfirmDialog({
  isOpen,
  message,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
}: DeleteConfirmDialogProps) {
  return (
    <ConfirmDialog
      isOpen={isOpen}
      title="Confirm Delete"
      message={message}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      destructive
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

/** The Discard confirmation's text when closing a form would lose its input (ProjectModal, useDiscardGuard). */
export const DISCARD_CLOSE_MESSAGE = 'You have unsaved changes. Discard them and close?';

interface DiscardConfirmDialogProps {
  isOpen: boolean;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function DiscardConfirmDialog({
  isOpen,
  message,
  onConfirm,
  onCancel,
}: DiscardConfirmDialogProps) {
  return (
    <ConfirmDialog
      isOpen={isOpen}
      title="Discard Changes"
      message={message}
      confirmLabel="Discard"
      cancelLabel="Keep Editing"
      destructive
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
