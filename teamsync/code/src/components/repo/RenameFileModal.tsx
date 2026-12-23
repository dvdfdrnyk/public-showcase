'use client';

/**
 * RenameFileModal — modal for renaming an existing file (CONTEXT D-17) AND
 * for the Save-as-new-file flow triggered by RemoteDivergedModal (RESEARCH
 * Q17 — pre-fills with the `-copy` suffix).
 *
 * Validation:
 *   - All D-16 rules from NewFileModal (no '/', auto-append '.md', no
 *     empty, no duplicate, no `.`/`..`, backslash or control character, the
 *     full path at most TEXT.repoPath); reused via `validateNewFilename`.
 *   - PLUS: blocks renaming to the CURRENT filename (no-op rename — D-17
 *     wants the operator to either change the name or cancel).
 *
 * `prefillSuffix` flow (RESEARCH Q17): when the RemoteDivergedModal's
 * "Save as new file..." action opens this modal, it passes
 * `prefillSuffix='-copy'`. The initial input becomes
 * `${basename}-copy.${ext}` (e.g. `architecture.md` → `architecture-copy.md`).
 * The operator can then edit before confirming.
 *
 * Submits via `onConfirm(newFullPath)` where newFullPath is
 * `${sectionPathPrefix}${validatedFilename}`. Parent runs the actual
 * rename API call (PATCH /api/projects/[id]/repo/file/write) or the
 * create-new-file call when used in Save-as-new-file mode.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import Overlay from '@/components/ui/Overlay';
import { useDiscardGuard } from '@/components/useDiscardGuard';
import { TEXT } from '@/lib/limits';
import { dropControlCharacters, validateNewFilename } from './NewFileModal';

interface RenameFileModalProps {
  isOpen: boolean;
  /** Full path of the file being renamed, e.g. 'docs/architecture.md'. */
  currentFullPath: string;
  /** Section root, auto-prepended to user input. e.g. 'docs/'. */
  sectionPathPrefix: string;
  /** Existing filenames in the section EXCLUDING the current file. */
  existingFilenames: string[];
  /** Optional suffix appended between basename and extension on initial
   *  input (RESEARCH Q17 Save-as-new-file → '-copy'). */
  prefillSuffix?: string;
  /** True while the parent's rename PATCH is in flight — disables the buttons
   *  and shows a pending label so the confirm can't be double-submitted. */
  submitting?: boolean;
  onConfirm: (newFullPath: string) => void;
  onCancel: () => void;
}

/**
 * Split a filename into `{ basename, ext }` where ext does NOT include the
 * leading '.'. Files with no '.' return `{ basename: full, ext: '' }`. The
 * LAST '.' wins (`archive.tar.gz` → `{ basename: 'archive.tar', ext: 'gz' }`)
 * to match operator intuition.
 */
function splitFilename(filename: string): { basename: string; ext: string } {
  const lastDot = filename.lastIndexOf('.');
  if (lastDot <= 0) return { basename: filename, ext: '' };
  return {
    basename: filename.slice(0, lastDot),
    ext: filename.slice(lastDot + 1),
  };
}

/**
 * Strip the section prefix from a full path to recover the local filename.
 */
function filenameFromFullPath(fullPath: string, sectionPathPrefix: string): string {
  if (sectionPathPrefix && fullPath.startsWith(sectionPathPrefix)) {
    return fullPath.slice(sectionPathPrefix.length);
  }
  // Fallback: take everything after the last '/'.
  const lastSlash = fullPath.lastIndexOf('/');
  return lastSlash >= 0 ? fullPath.slice(lastSlash + 1) : fullPath;
}

export function RenameFileModal({
  isOpen,
  currentFullPath,
  sectionPathPrefix,
  existingFilenames,
  prefillSuffix,
  submitting,
  onConfirm,
  onCancel,
}: RenameFileModalProps) {
  const currentFilename = useMemo(
    () => filenameFromFullPath(currentFullPath, sectionPathPrefix),
    [currentFullPath, sectionPathPrefix],
  );

  // Compute the initial input value (applies prefillSuffix between basename
  // and extension when supplied).
  const initialValue = useMemo(() => {
    if (!prefillSuffix) return currentFilename;
    const { basename, ext } = splitFilename(currentFilename);
    return ext ? `${basename}${prefillSuffix}.${ext}` : `${basename}${prefillSuffix}`;
  }, [currentFilename, prefillSuffix]);

  const [raw, setRaw] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Reset on open + recompute initial value if the underlying file changes.
  useEffect(() => {
    if (isOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset field to the current filename + autofocus when the modal (re)opens (isOpen/initialValue prop sync); genuine effect
      setRaw(initialValue);
      setError(null);
      setTimeout(() => {
        inputRef.current?.focus();
        // Select the basename portion so the operator can immediately
        // overtype it.
        const { ext } = splitFilename(initialValue);
        if (ext && inputRef.current) {
          inputRef.current.setSelectionRange(0, initialValue.length - ext.length - 1);
        } else if (inputRef.current) {
          inputRef.current.select();
        }
      }, 0);
    }
  }, [isOpen, initialValue]);

  // Esc and a backdrop click cancel (the shared overlay), not while the
  // rename saves (Cancel is disabled then too). A1 (v2.0.11): once the name
  // is changed from the prefill, Esc, the backdrop and Cancel ask to discard
  // it first (useDiscardGuard); unchanged, they cancel at once.
  const { requestClose, discardDialog } = useDiscardGuard(raw !== initialValue, onCancel);

  function handleSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    if (submitting) return; // guard double-submit while the rename PATCH is in flight
    const result = validateNewFilename(raw, existingFilenames, sectionPathPrefix);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    // Additional D-17 guard: block no-op rename.
    if (result.filename === currentFilename) {
      setError('New name must differ from the current filename');
      return;
    }
    onConfirm(`${sectionPathPrefix}${result.filename}`);
  }

  const trimmedPreview = raw.trim();
  const previewFilename =
    trimmedPreview.length > 0 && !trimmedPreview.includes('/') && !trimmedPreview.includes('.')
      ? `${trimmedPreview}.md`
      : trimmedPreview;

  return (
    <>
    <Overlay
      open={isOpen}
      onClose={requestClose}
      dismissible={!submitting}
      ariaLabel="Rename file"
      style={{
        backgroundColor: '#1C1C1C',
        border: '1px solid #3A3A3A',
        borderRadius: 4,
        width: 420,
        maxWidth: '90vw',
        color: '#EFECE7',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.5)',
      }}
    >
      <form onSubmit={handleSubmit} style={{ padding: 24 }}>
        <h3 style={{ fontSize: 15, lineHeight: '22px', fontWeight: 600, marginBottom: 4, marginTop: 0 }}>
          {prefillSuffix ? 'Save as new file' : 'Rename file'}
        </h3>
        <p style={{ fontSize: 12, lineHeight: '16px', color: '#A39C8F', marginTop: 0, marginBottom: 16 }}>
          Current: <code>{currentFullPath}</code>
        </p>

        <label
          htmlFor="renamefile-input"
          style={{ display: 'block', fontSize: 12, lineHeight: '16px', color: '#A39C8F', marginBottom: 4 }}
        >
          New filename
        </label>
        <input
          id="renamefile-input"
          ref={inputRef}
          type="text"
          value={raw}
          onChange={(ev) => {
            setRaw(dropControlCharacters(ev.target.value));
            if (error) setError(null);
          }}
          maxLength={TEXT.repoPath}
          style={{
            display: 'block',
            width: '100%',
            padding: '8px 10px',
            fontSize: 13, lineHeight: '18px',
            backgroundColor: '#121212',
            color: '#EFECE7',
            border: '1px solid #3A3A3A',
            borderRadius: 3,
            fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace',
          }}
        />

        {previewFilename && previewFilename !== raw.trim() && !error && (
          <p style={{ fontSize: 11, lineHeight: '16px', color: '#A39C8F', marginTop: 6, marginBottom: 0 }}>
            Will be saved as: <code>{sectionPathPrefix}{previewFilename}</code>
          </p>
        )}

        {error && (
          <p
            role="alert"
            style={{ fontSize: 12, lineHeight: '16px', color: '#E08B7E', marginTop: 8, marginBottom: 0 }}
          >
            {error}
          </p>
        )}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <button
            type="button"
            onClick={requestClose}
            disabled={submitting}
            style={{
              padding: '6px 14px',
              fontSize: 12, lineHeight: '16px',
              fontWeight: 600,
              letterSpacing: 0.5,
              textTransform: 'uppercase',
              color: '#EFECE7',
              backgroundColor: 'transparent',
              border: '1px solid #3A3A3A',
              borderRadius: 3,
              cursor: submitting ? 'default' : 'pointer',
              opacity: submitting ? 0.5 : 1,
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            style={{
              padding: '6px 14px',
              fontSize: 12, lineHeight: '16px',
              fontWeight: 600,
              letterSpacing: 0.5,
              textTransform: 'uppercase',
              color: '#121212',
              backgroundColor: '#EFECE7',
              border: 'none',
              borderRadius: 3,
              cursor: submitting ? 'default' : 'pointer',
              opacity: submitting ? 0.6 : 1,
            }}
          >
            {submitting
              ? prefillSuffix
                ? 'Saving…'
                : 'Renaming…'
              : prefillSuffix
                ? 'Save copy'
                : 'Rename'}
          </button>
        </div>
      </form>
    </Overlay>
    {discardDialog}
    </>
  );
}

export default RenameFileModal;
