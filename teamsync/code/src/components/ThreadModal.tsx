'use client';

import { useState, useEffect, useId } from 'react';
import Overlay from './ui/Overlay';
import { useDiscardGuard } from './useDiscardGuard';
import { makeMarkdownKeyHandler } from '@/lib/markdownKeyboard';
import { TEXT } from '@/lib/limits';
import { withinLimit } from './text-limits';
import { SYNOPSIS_FORBIDDEN_CHARACTERS, responseErrorText, synopsisHasForbiddenCharacters } from './error-text';
import { expectNotification, checkNotifErrors } from '@/hooks/useNotifications';

interface ThreadModalProps {
  isOpen: boolean;
  projectId: string;
  onSuccess: (thread: Record<string, unknown>) => void;
  onClose: () => void;
  onShowToast?: (message: string) => void;
}

export default function ThreadModal({
  isOpen,
  projectId,
  onSuccess,
  onClose,
  onShowToast,
}: ThreadModalProps) {
  const [synopsis, setSynopsis] = useState('');
  const [body, setBody] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  // A markdown shortcut sets the body from code: held to the same limit as typing.
  const handleBodyKeyDown = makeMarkdownKeyHandler(
    () => body,
    (next) => setBody((prev) => withinLimit(next, prev, TEXT.threadBody)),
  );
  const [error, setError] = useState<string | null>(null);

  // Reset form on open
  useEffect(() => {
    if (isOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset form fields when the modal (re)opens (sync to the isOpen prop); genuine effect
      setSynopsis('');
      setBody('');
      setError(null);
    }
  }, [isOpen]);

  // A1 (v2.0.11): with a draft typed in, Escape, a backdrop click and Cancel
  // ask to discard it first (useDiscardGuard); empty, they close at once.
  const hasDraft = synopsis.trim() !== '' || body.trim() !== '';
  const { requestClose, discardDialog } = useDiscardGuard(hasDraft, onClose);
  const titleId = useId();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!synopsis.trim()) {
      setError('Synopsis is required.');
      return;
    }
    // The server's own rule (line breaks and tabs allowed), checked before sending.
    if (synopsisHasForbiddenCharacters(synopsis)) {
      setError(SYNOPSIS_FORBIDDEN_CHARACTERS);
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch(`/api/projects/${projectId}/updates`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ synopsis: synopsis.trim(), body: body.trim() }),
      });

      if (!res.ok) {
        // A plain sentence from the server (a limit template) or the form's own
        // fallback; never a code such as `invalid_body` (David, 2026-12-20).
        setError(await responseErrorText(res, 'Something went wrong. Please try again.', 'thread create'));
        return;
      }

      const data = await res.json();
      checkNotifErrors(data, 'thread created');
      expectNotification();
      onSuccess(data.thread);
      onShowToast?.('Thread created');
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
    <Overlay
      open={isOpen}
      onClose={requestClose}
      // No closing while the thread is created (Cancel is disabled then too).
      dismissible={!isSubmitting}
      labelledBy={titleId}
      className="bg-[#232323] border border-[#383838] shadow-2xl w-full max-w-lg"
    >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#2E2E2E]">
          <h2 id={titleId} className="text-sm font-semibold uppercase tracking-widest text-[#EFECE7]">
            New Thread
          </h2>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit}>
          <div className="px-6 py-5 space-y-4">
            {/* Synopsis field */}
            <div>
              <label className="block text-xs uppercase tracking-widest text-[#A39C8F] mb-1.5">
                Synopsis <span className="text-[#EFECE7]">*</span>
                <span className="text-[#A39C8F] normal-case tracking-normal">
                  {' '}— one-line summary of this update
                </span>
              </label>
              <input
                type="text"
                value={synopsis}
                onChange={(e) => setSynopsis(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Tab' && !synopsis) {
                    e.preventDefault();
                    const now = new Date();
                    const mm = String(now.getMonth() + 1).padStart(2, '0');
                    const dd = String(now.getDate()).padStart(2, '0');
                    const yy = String(now.getFullYear()).slice(-2);
                    setSynopsis(`${mm}/${dd}/${yy} : `);
                  }
                }}
                placeholder="Press Tab to autofill today's date"
                className="w-full bg-[#121212] border border-[#2E2E2E] text-[#EFECE7] text-sm px-3 py-2 focus:outline-none focus:border-[#EFECE7] placeholder:text-[#A39C8F]"
                autoFocus
                maxLength={TEXT.synopsis}
              />
            </div>

            {/* Body field */}
            <div>
              <label className="block text-xs uppercase tracking-widest text-[#A39C8F] mb-1.5">
                Body{' '}
                <span className="text-[#A39C8F] normal-case tracking-normal">
                  — optional, supports markdown
                </span>
              </label>
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onKeyDown={handleBodyKeyDown}
                maxLength={TEXT.threadBody}
                placeholder="Additional detail, context, or notes..."
                rows={6}
                className="w-full bg-[#121212] border border-[#2E2E2E] text-[#EFECE7] text-sm px-3 py-2 focus:outline-none focus:border-[#EFECE7] placeholder:text-[#A39C8F] resize-y"
              />
            </div>

            {/* General error */}
            {error && (
              <p className="text-xs text-red-500">{error}</p>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-[#383838] flex justify-end gap-2">
            <button
              type="button"
              onClick={requestClose}
              disabled={isSubmitting}
              className="text-[#A39C8F] border border-[#2E2E2E] hover:border-[#EFECE7] hover:text-[#EFECE7] text-xs uppercase tracking-widest btn-trim btn-pad-2 transition-colors disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !synopsis.trim()}
              className="bg-[#EFECE7] text-[#121212] border border-[#EFECE7] hover:bg-transparent hover:text-[#EFECE7] text-xs uppercase tracking-widest btn-trim btn-pad-2 transition-colors disabled:opacity-40"
            >
              {isSubmitting ? (
                <span className="flex items-center gap-2">
                  <span className="inline-block w-3 h-3 border-2 border-[#121212] border-t-transparent rounded-full animate-spin" />
                  Creating...
                </span>
              ) : (
                'Create Thread'
              )}
            </button>
          </div>
        </form>
    </Overlay>
    {discardDialog}
    </>
  );
}
