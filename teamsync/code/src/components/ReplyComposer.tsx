'use client';

import { useState, useRef, useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import Reveal from '@/components/ui/Reveal';
import { MAX_IMAGES_PER_REPLY, MAX_IMAGE_SIZE_BYTES } from '@/lib/upload-constants';
import { ALLOWED_IMAGE_TYPES, isAllowedImageType } from '@/lib/image-type';
import { IMAGE_TOO_LARGE, UNSUPPORTED_IMAGE, UPLOAD_FAILED, uploadErrorMessage } from '@/lib/upload-error';
import { makeMarkdownKeyHandler } from '@/lib/markdownKeyboard';
import { TEXT } from '@/lib/limits';
import { withinLimit } from './text-limits';
import { errorText, responseErrorText } from './error-text';
import { expectNotification, checkNotifErrors } from '@/hooks/useNotifications';
import { useIsDemo } from '@/components/demo/demo-client';

interface PendingImage {
  id: string;
  file: File;
  previewUrl: string;
}

interface AccountSuggestion {
  _id: string;
  name: string;
  tag_color?: string;
}

interface ReplyComposerProps {
  threadId: string;
  onSuccess: (reply: Record<string, unknown>) => void;
  onToastError: (message: string) => void;
}

function subscribeNothing(): () => void {
  return () => {};
}

export default function ReplyComposer({
  threadId,
  onSuccess,
  onToastError,
}: ReplyComposerProps) {
  const [body, setBody] = useState('');
  // The demo copy: uploads are off (no image button, pasted images ignored).
  const demo = useIsDemo();
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // @mention autocomplete state
  const [accounts, setAccounts] = useState<AccountSuggestion[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStart, setMentionStart] = useState<number>(-1);
  const [mentionSelectedIndex, setMentionSelectedIndex] = useState(0);
  // The @mention list is portaled to <body> (no ancestor's overflow can cut
  // it off), pinned under the textarea by Reveal's anchor (it follows scrolls
  // and resizes), and stays mounted through its 100 ms exit (5b).
  const isClient = useSyncExternalStore(subscribeNothing, () => true, () => false);

  // Fetch accounts once on mount
  useEffect(() => {
    fetch('/api/accounts')
      .then((r) => r.json())
      .then((data) => {
        const arr = Array.isArray(data)
          ? data
          : Array.isArray(data.accounts)
            ? data.accounts
            : [];
        setAccounts(arr);
      })
      .catch(() => {});
  }, []);

  const mentionSuggestions = mentionQuery !== null
    ? accounts
        .filter((a) => a.name.toLowerCase().startsWith(mentionQuery.toLowerCase()))
        .slice(0, 8)
    : [];

  const selectMention = (account: AccountSuggestion) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const value = textarea.value;
    const before = value.slice(0, mentionStart);
    const after = value.slice(textarea.selectionStart ?? value.length);
    const newValue = `${before}@${account.name} ${after}`;
    setMentionQuery(null);
    // The picked name is set from code: like a keystroke, it goes in only if it fits.
    if (withinLimit(newValue, value, TEXT.replyBody) !== newValue) return;
    setBody(newValue);
    requestAnimationFrame(() => {
      textarea.focus();
      const newCursor = before.length + account.name.length + 2;
      textarea.setSelectionRange(newCursor, newCursor);
    });
  };

  function handleTextChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setBody(e.target.value);
    const value = e.target.value;
    const cursor = e.target.selectionStart ?? value.length;
    const textBeforeCursor = value.slice(0, cursor);
    const mentionMatch = textBeforeCursor.match(/@([^\s@]*)$/);
    if (mentionMatch) {
      setMentionQuery(mentionMatch[1]);
      setMentionStart(cursor - mentionMatch[0].length);
      setMentionSelectedIndex(0);
    } else {
      setMentionQuery(null);
    }
  }

  // A markdown shortcut sets the body from code: held to the same limit as typing.
  const markdownKeyHandler = makeMarkdownKeyHandler(
    () => body,
    (next) => setBody((prev) => withinLimit(next, prev, TEXT.replyBody)),
  );

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // Handle mention dropdown keys first
    if (mentionQuery !== null && mentionSuggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionSelectedIndex((i) => Math.min(i + 1, mentionSuggestions.length - 1));
        return;
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionSelectedIndex((i) => Math.max(0, i - 1));
        return;
      } else if (e.key === 'Tab') {
        e.preventDefault();
        if (mentionSuggestions.length === 1) {
          selectMention(mentionSuggestions[0]);
        }
        return;
      } else if (e.key === 'Enter') {
        e.preventDefault();
        selectMention(mentionSuggestions[mentionSelectedIndex]);
        return;
      } else if (e.key === 'Escape') {
        setMentionQuery(null);
        return;
      }
    }
    // Fall through to markdown shortcuts
    markdownKeyHandler(e);
  }

  function handleImageFile(file: File) {
    if (pendingImages.length >= MAX_IMAGES_PER_REPLY) {
      onToastError(`Max ${MAX_IMAGES_PER_REPLY} images per reply`);
      return;
    }
    // The server checks the bytes and refuses anything else (/api/files); say
    // so now rather than after the reply is written. A file with no declared
    // type is left to the server's check.
    if (file.type && !isAllowedImageType(file.type)) {
      onToastError(UNSUPPORTED_IMAGE);
      return;
    }
    // The same for the size: the upload route's own sentence.
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      onToastError(IMAGE_TOO_LARGE);
      return;
    }

    const id = `pending-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const previewUrl = URL.createObjectURL(file);

    // Insert attachment placeholder at cursor
    const textarea = textareaRef.current;
    if (textarea) {
      const start = textarea.selectionStart ?? body.length;
      const end = textarea.selectionEnd ?? body.length;
      const tag = `![](attachment:${id})`;
      const newBody = body.slice(0, start) + tag + body.slice(end);
      setBody(newBody);
    } else {
      setBody((prev) => prev + `![](attachment:${id})`);
    }

    setPendingImages((prev) => [...prev, { id, file, previewUrl }]);
  }

  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(e.clipboardData.items);
    const imageItem = items.find((item) => item.type.startsWith('image/'));
    if (!imageItem || demo) return; // let default paste run for text
    e.preventDefault();
    const file = imageItem.getAsFile();
    if (file) handleImageFile(file);
  }

  function handleFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) handleImageFile(file);
    e.target.value = ''; // reset so same file can be selected again
  }

  function removePendingImage(id: string) {
    // Remove thumbnail and placeholder from body
    setPendingImages((prev) => prev.filter((img) => img.id !== id));
    setBody((prev) => prev.replace(`![](attachment:${id})`, '').replace(/\n{3,}/g, '\n\n').trim());
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim() && pendingImages.length === 0) {
      setError('Reply cannot be empty.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      // Upload all pending images
      const uploadedAttachments: Record<string, unknown>[] = [];
      let finalBody = body;

      for (const pending of pendingImages) {
        const formData = new FormData();
        formData.append('file', pending.file);
        const uploadRes = await fetch('/api/files', {
          method: 'POST',
          body: formData,
        });
        if (!uploadRes.ok) {
          // uploadErrorMessage passes on any route text that is not a bare
          // code; only a plain sentence is shown.
          setError(errorText(await uploadErrorMessage(uploadRes), UPLOAD_FAILED));
          setIsSubmitting(false);
          return;
        }
        const uploadData = await uploadRes.json();
        // Replace local placeholder with real file_id
        finalBody = finalBody.replace(`![](attachment:${pending.id})`, `![](attachment:${uploadData.file_id})`);
        uploadedAttachments.push(uploadData);
      }

      // Post the reply
      const res = await fetch(`/api/updates/${threadId}/replies`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ body: finalBody.trim(), attachments: uploadedAttachments }),
      });

      if (!res.ok) {
        // A plain sentence from the server (a limit template) or the form's own
        // fallback; never a code such as `invalid_body` (David, 2026-12-20).
        setError(await responseErrorText(res, 'Something went wrong. Please try again.', 'reply post'));
        return;
      }

      const data = await res.json();

      // Revoke object URLs to free memory
      pendingImages.forEach((img) => URL.revokeObjectURL(img.previewUrl));

      setBody('');
      setPendingImages([]);
      checkNotifErrors(data, 'reply posted');
      expectNotification();
      onSuccess(data.reply);
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="border-t border-[#2E2E2E] pt-4">
      <form onSubmit={handleSubmit}>
        <div className="relative">
          <textarea
            ref={textareaRef}
            value={body}
            onChange={handleTextChange}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            maxLength={TEXT.replyBody}
            placeholder="Write a reply... (markdown supported)"
            rows={3}
            className="w-full bg-[#121212] border border-[#2E2E2E] text-[#EFECE7] text-sm px-3 py-2 focus:outline-none focus:border-[#EFECE7] placeholder:text-[#A39C8F] resize-y"
          />

          {/* @mention dropdown rendered via portal to escape overflow:hidden
              ancestors; 5b: it fades and reveals downward, 100 ms, and the
              portal stays mounted while it leaves. */}
          {isClient
            ? createPortal(
                <Reveal
                  open={mentionQuery !== null && mentionSuggestions.length > 0}
                  anchor={textareaRef}
                  anchorOptions={{ gap: 0, maxHeight: 220, zIndex: 9999 }}
                  style={{
                    backgroundColor: '#232323',
                    border: '1px solid #2E2E2E',
                    overflowY: 'auto',
                  }}
                >
                  {mentionSuggestions.map((account, i) => (
                    <button
                      key={account._id}
                      type="button"
                      className="w-full flex items-center gap-2 px-3 py-2 text-left"
                      style={{
                        backgroundColor: i === mentionSelectedIndex ? '#2E2E2E' : 'transparent',
                        color: '#EFECE7',
                      }}
                      onMouseDown={(e) => {
                        e.preventDefault(); // prevent textarea blur
                        selectMention(account);
                      }}
                    >
                      <span
                        className="w-5 h-5 flex-shrink-0 flex items-center justify-center text-xs font-semibold"
                        style={{
                          borderRadius: '9999px',
                          backgroundColor: account.tag_color ?? '#A39C8F',
                          color: '#121212',
                        }}
                      >
                        {account.name[0]?.toUpperCase()}
                      </span>
                      <span
                        className="text-sm font-medium"
                        style={{
                          color: account.tag_color ?? '#EFECE7',
                          backgroundColor: account.tag_color ? `${account.tag_color}28` : 'transparent',
                          padding: account.tag_color ? '1px 5px' : '0',
                          borderRadius: '3px',
                        }}
                      >
                        {account.name}
                      </span>
                    </button>
                  ))}
                </Reveal>,
                document.body,
              )
            : null}
        </div>

        {/* Pending image thumbnails */}
        {pendingImages.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-2">
            {pendingImages.map((img) => (
              <div key={img.id} className="relative group/thumb">
                <img
                  src={img.previewUrl}
                  alt="pending upload"
                  className="h-16 w-16 object-cover border border-[#2E2E2E]"
                />
                <button
                  type="button"
                  onClick={() => removePendingImage(img.id)}
                  className="absolute -top-1 -right-1 w-4 h-4 bg-[#232323] border border-[#383838] text-[#A39C8F] hover:text-[#EFECE7] text-xs flex items-center justify-center leading-none"
                  aria-label="Remove image"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        {error && <p className="text-xs text-red-500 mt-1">{error}</p>}

        <div className="flex items-center justify-between mt-2">
          {/* File picker button (none in the demo copy, where uploads are off) */}
          {demo ? <span /> : <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={pendingImages.length >= MAX_IMAGES_PER_REPLY || isSubmitting}
            className="text-[#A39C8F] hover:text-[#EFECE7] text-xs uppercase tracking-widest transition-colors disabled:opacity-40 flex items-center gap-1"
            aria-label="Attach image"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5">
              <rect x="1" y="3" width="12" height="9" rx="0" />
              <path d="M1 9l3-3 2.5 2.5L10 5l3 3" />
              <circle cx="4.5" cy="6" r="1" />
            </svg>
            Image
          </button>}
          <input
            ref={fileInputRef}
            type="file"
            accept={ALLOWED_IMAGE_TYPES.join(',')}
            className="hidden"
            onChange={handleFileInput}
          />

          {/* Submit */}
          <button
            type="submit"
            disabled={isSubmitting || (!body.trim() && pendingImages.length === 0)}
            className="bg-[#EFECE7] text-[#121212] border border-[#EFECE7] hover:bg-transparent hover:text-[#EFECE7] text-xs uppercase tracking-widest btn-trim btn-pad-1.5 transition-colors disabled:opacity-40 flex items-center gap-2"
          >
            {isSubmitting ? (
              <>
                <span className="inline-block w-3 h-3 border-2 border-[#121212] border-t-transparent rounded-full animate-spin" />
                Posting...
              </>
            ) : (
              'Post Reply'
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
