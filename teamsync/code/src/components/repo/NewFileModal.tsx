'use client';

/**
 * NewFileModal — modal for creating a new file under a repo section
 * (CONTEXT D-16). Only callable from sections where the operator can push
 * (parent must check `canPush` before mounting; this component does NOT
 * fetch /permissions itself — that hook is the editor's responsibility).
 *
 * D-16 validation rules (relaxed 2026-07-06 to allow nested subpaths):
 *   1. Subpaths ARE allowed — e.g. `api/tools/foo.md`. Nested folders are
 *      created implicitly by the git write (Contents API creates the path).
 *      Path-traversal is still rejected: no leading '/', no '..'/'.' segments,
 *      no empty segments.
 *   2. Auto-append '.md' when the FINAL path segment has no '.' extension.
 *   3. Block empty input.
 *   4. Block duplicates (case-sensitive match against `existingFilenames`).
 *   5. Block what the server's `isSafeRepoPath` refuses (backslash, control
 *      characters, a full path over TEXT.repoPath); the field stops at
 *      TEXT.repoPath characters and drops control characters as typed.
 *
 * On Create the modal passes `${sectionPathPrefix}${validatedFilename}` to
 * the parent's onCreate callback — the parent is responsible for the
 * downstream Create-file API call (POST /api/projects/[id]/repo/file/write).
 *
 * RenameFileModal.tsx shares the same validation flow plus a "no rename to
 * the current name" guard. See that file for the prefillSuffix flow used by
 * the RemoteDivergedModal's Save-as-new-file action.
 */

import { useEffect, useRef, useState } from 'react';
import Overlay from '@/components/ui/Overlay';
import { useDiscardGuard } from '@/components/useDiscardGuard';
import { TEXT, tooLongMessage } from '@/lib/limits';
import { isSafeRepoPath } from '@/lib/github/repo-name';
import { REPO_TEXT } from './repo-text';

/** C0 controls and DEL: what `isSafeRepoPath` refuses in a path. */
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;

/**
 * What a filename field keeps of what was typed or pasted: control
 * characters can't be part of a repo path, so they are dropped as they come
 * in (both modals' onChange). validateNewFilename refuses them too, for a
 * name that reaches it another way (a prefilled name).
 */
export function dropControlCharacters(text: string): string {
  return text.replace(CONTROL_CHARACTERS, '');
}

interface NewFileModalProps {
  isOpen: boolean;
  /** Auto-prefixed to user input before calling onCreate. e.g. 'docs/'. */
  sectionPathPrefix: string;
  /** Existing filenames in the section — used for duplicate validation.
   *  Just the filename portion (no path prefix); the modal compares
   *  case-sensitively. */
  existingFilenames: string[];
  /** Receives `${sectionPathPrefix}${finalizedFilename}` on Create. */
  onCreate: (fullPath: string) => void;
  onCancel: () => void;
}

/**
 * Apply D-16 validation rules. Returns either the finalized filename (with
 * .md auto-appended when needed) or an error string for inline display.
 *
 * `options.allowSubpaths` (default false) selects the path policy:
 *   - false (STRICT) — the original D-16 rule #1: no '/' at all. This is the
 *     mode RenameFileModal relies on (a rename stays within one folder).
 *   - true (SUBPATHS) — permit nested paths like `api/tools/foo.md`; the git
 *     write creates any missing intermediate folders. Path-traversal is still
 *     rejected: no leading '/', no '.'/'..' segments, no empty segments.
 *
 * In both modes '.md' is auto-appended when the FINAL segment has no
 * extension, and duplicates are blocked case-sensitively.
 *
 * Both modes also refuse what the server's `isSafeRepoPath` refuses, checked
 * on the full path (`sectionPathPrefix` + the finalized name): a `.` or `..`
 * name or segment (strict mode included: a rename to `..` would otherwise
 * produce `<prefix>..`), a backslash, a control character, and a full path
 * longer than TEXT.repoPath.
 *
 * Exported so RenameFileModal can compose this same logic without
 * duplicating it.
 */
export function validateNewFilename(
  raw: string,
  existingFilenames: string[],
  sectionPathPrefix: string,
  options?: { allowSubpaths?: boolean },
): { ok: true; filename: string } | { ok: false; error: string } {
  const allowSubpaths = options?.allowSubpaths ?? false;
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Filename is required' };
  }
  // A backslash is a path separator on Windows and never part of a repo path;
  // a control character can't be either (the fields drop them as typed, so
  // this catches a prefilled name).
  if (trimmed.includes('\\') || CONTROL_CHARACTER.test(trimmed)) {
    return { ok: false, error: 'Filename cannot contain path separators' };
  }
  if (!allowSubpaths) {
    // STRICT: no nested paths via this caller (rename + legacy default).
    if (trimmed.includes('/')) {
      return { ok: false, error: 'Filename cannot contain path separators' };
    }
    // `.` and `..` name the folder itself or its parent, never a file.
    if (trimmed === '.' || trimmed === '..') {
      return { ok: false, error: 'Path cannot contain "." or ".." segments' };
    }
  } else {
    // SUBPATHS: allow nesting but reject path-traversal. A leading '/' would
    // escape the section prefix; '.'/'..' segments could climb out of the
    // repo; empty segments (from '//' or a trailing '/') can't name a file.
    if (trimmed.startsWith('/')) {
      return { ok: false, error: 'Path cannot start with "/"' };
    }
    const segments = trimmed.split('/');
    if (segments.some((s) => s.trim().length === 0)) {
      return { ok: false, error: 'Path cannot contain empty segments' };
    }
    if (segments.some((s) => s === '.' || s === '..')) {
      return { ok: false, error: 'Path cannot contain "." or ".." segments' };
    }
  }
  // Auto-append .md when the FINAL segment has no extension. We treat ANY '.'
  // in the last segment as "user already specified an extension" — a '.' in an
  // intermediate folder (e.g. `api.v2/foo`) does not count.
  const lastSeg = trimmed.slice(trimmed.lastIndexOf('/') + 1);
  const filename = lastSeg.includes('.') ? trimmed : `${trimmed}.md`;
  // The path the server receives, checked as the server checks it.
  const fullPath = `${sectionPathPrefix}${filename}`;
  if (fullPath.length > TEXT.repoPath) {
    return { ok: false, error: tooLongMessage('Path', TEXT.repoPath) };
  }
  if (!isSafeRepoPath(fullPath)) {
    // Every per-name rule passed, so the section prefix itself is not a safe
    // path (it comes from the repo tree; not expected in practice).
    return { ok: false, error: 'Path cannot contain "." or ".." segments' };
  }
  if (existingFilenames.includes(filename)) {
    return {
      ok: false,
      // Rename and Save as new file (strict mode): the approved sentence
      // (David, 2026-12-21). The New file modal keeps its own wording.
      error: allowSubpaths
        ? `A file with this name already exists in ${sectionPathPrefix}`
        : REPO_TEXT.nameTaken,
    };
  }
  return { ok: true, filename };
}

export function NewFileModal({
  isOpen,
  sectionPathPrefix,
  existingFilenames,
  onCreate,
  onCancel,
}: NewFileModalProps) {
  const [raw, setRaw] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  // Reset state every time the modal re-opens.
  useEffect(() => {
    if (isOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the field + autofocus when the modal (re)opens (isOpen prop sync); genuine effect
      setRaw('');
      // Autofocus on open — defer one tick so the input is in the DOM.
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [isOpen]);

  // A1 (v2.0.11): with a name typed, Esc, a backdrop click and Cancel ask to
  // discard it first (useDiscardGuard); empty, they cancel at once.
  const { requestClose, discardDialog } = useDiscardGuard(raw.trim() !== '', onCancel);

  function handleSubmit(ev: React.FormEvent) {
    ev.preventDefault();
    const result = validateNewFilename(raw, existingFilenames, sectionPathPrefix, {
      allowSubpaths: true,
    });
    // The Create button is disabled while invalid; this also guards the Enter key.
    if (!result.ok) return;
    onCreate(`${sectionPathPrefix}${result.filename}`);
  }

  // LIVE validation as the user types (not just on submit): reuse the same
  // validateNewFilename that guards Create, so path-traversal ('..'), leading
  // '/', empty segments ('//'), and duplicates surface an inline error
  // IMMEDIATELY, the (misleading) "Will be created as" preview is suppressed for
  // invalid input, and Create is disabled until the path is valid.
  const trimmed = raw.trim();
  const validation =
    trimmed.length > 0
      ? validateNewFilename(raw, existingFilenames, sectionPathPrefix, { allowSubpaths: true })
      : null;
  const validationError = validation && !validation.ok ? validation.error : null;
  const previewFilename = validation && validation.ok ? validation.filename : null;
  // Show the preview whenever it clarifies the target: .md appended OR a nested path.
  const showPreview =
    !!previewFilename && (previewFilename !== trimmed || trimmed.includes('/'));

  return (
    <>
    <Overlay
      open={isOpen}
      onClose={requestClose}
      ariaLabel="New file"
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
        <h3 style={{ fontSize: 15, lineHeight: '22px', fontWeight: 600, marginBottom: 16, marginTop: 0 }}>
          New file in {sectionPathPrefix || 'repo root'}
        </h3>

        <label
          htmlFor="newfile-input"
          style={{ display: 'block', fontSize: 12, lineHeight: '16px', color: '#A39C8F', marginBottom: 4 }}
        >
          Filename
        </label>
        <input
          id="newfile-input"
          ref={inputRef}
          type="text"
          value={raw}
          onChange={(ev) => setRaw(dropControlCharacters(ev.target.value))}
          maxLength={TEXT.repoPath}
          placeholder="my-new-file.md  ·  or  api/tools/foo.md"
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

        {showPreview && (
          <p style={{ fontSize: 11, lineHeight: '16px', color: '#A39C8F', marginTop: 6, marginBottom: 0 }}>
            Will be created as: <code>{sectionPathPrefix}{previewFilename}</code>
          </p>
        )}

        {validationError && (
          <p
            role="alert"
            style={{ fontSize: 12, lineHeight: '16px', color: '#E08B7E', marginTop: 8, marginBottom: 0 }}
          >
            {validationError}
          </p>
        )}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 20 }}>
          <button
            type="button"
            onClick={requestClose}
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
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!validation || !validation.ok}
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
              cursor: !validation || !validation.ok ? 'not-allowed' : 'pointer',
              opacity: !validation || !validation.ok ? 0.5 : 1,
            }}
          >
            Create
          </button>
        </div>
      </form>
    </Overlay>
    {discardDialog}
    </>
  );
}

export default NewFileModal;
