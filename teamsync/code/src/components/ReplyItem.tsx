'use client';

import { useState, useMemo } from 'react';
import { MarkdownRenderer } from './MarkdownRenderer';
import { DeleteConfirmDialog, DiscardConfirmDialog } from './ConfirmDialog';
import Avatar from './Avatar';
import { makeMarkdownKeyHandler } from '@/lib/markdownKeyboard';
import { TEXT } from '@/lib/limits';
import { withinLimit } from './text-limits';
import ImageLightbox from './ImageLightbox';
import { useLinger } from '@/hooks/usePresence';
import { OVERLAY_EXIT_MS } from './ui/Overlay';

interface ReplyAuthor {
  name: string;
  avatarUrl?: string | null;
  tagColor?: string;
}

interface ReplyData {
  _id: string;
  author_id: string;
  body: string;
  attachments: unknown[];
  created_at: string | Date;
  edited_at: string | Date | null;
  edit_count: number;
}

interface ReplyItemProps {
  reply: ReplyData;
  author: ReplyAuthor | null;
  currentUserId: string;
  threadId: string;
  onUpdated: (updatedThread: Record<string, unknown>) => void;
  mentionAccounts?: { name: string; tag_color: string }[];
}

function formatTimestamp(date: string | Date): string {
  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function ReplyItem({
  reply,
  author,
  currentUserId,
  threadId,
  mentionAccounts,
  onUpdated,
}: ReplyItemProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftBody, setDraftBody] = useState(reply.body);
  const [originalBody, setOriginalBody] = useState(reply.body);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  // The viewer stays on its image while it fades out (v2.0.10 overlays).
  const lightboxShown = useLinger(lightboxIndex, OVERLAY_EXIT_MS).value;

  const isDeleted = reply.body === '[deleted]';
  const isAuthor = reply.author_id === currentUserId;

  const lightboxImages = useMemo(() => {
    const images: { src: string; fileId: string }[] = [];
    // Only a real GridFS file id (24 hex): anything else would make the viewer's
    // browser request an arbitrary same-origin path.
    const regex = /!\[[^\]]*\]\(attachment:([0-9a-fA-F]{24})\)/g;
    let match;
    while ((match = regex.exec(reply.body)) !== null) {
      images.push({ src: `/api/files/${match[1]}`, fileId: match[1] });
    }
    return images;
  }, [reply.body]);

  function handleImageClick(src: string) {
    const idx = lightboxImages.findIndex((img) => img.src === src);
    if (idx !== -1) setLightboxIndex(idx);
  }

  async function handleDeleteImage(fileId: string) {
    const newBody = reply.body
      .replace(new RegExp(`!\\[[^\\]]*\\]\\(attachment:${fileId}\\)`, 'g'), '')
      .trim();
    try {
      const res = await fetch(`/api/updates/${threadId}/replies/${reply._id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ body: newBody }),
      });
      if (res.ok) {
        const data = await res.json();
        setLightboxIndex(null);
        onUpdated(data.thread);
      }
    } catch {
      // silent fail
    }
  }

  // A markdown shortcut sets the reply from code: held to the same limit as typing.
  const handleEditKeyDown = makeMarkdownKeyHandler(
    () => draftBody,
    (next) => setDraftBody((prev) => withinLimit(next, prev, TEXT.replyBody)),
  );

  function enterEditMode() {
    setDraftBody(reply.body);
    setOriginalBody(reply.body);
    setIsEditing(true);
  }

  function handleCancelEdit() {
    if (draftBody !== originalBody) {
      setShowDiscardConfirm(true);
    } else {
      setIsEditing(false);
    }
  }

  function handleDiscardConfirm() {
    setShowDiscardConfirm(false);
    setIsEditing(false);
    setDraftBody(originalBody);
  }

  async function handleSaveEdit() {
    if (!draftBody.trim()) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/updates/${threadId}/replies/${reply._id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ body: draftBody.trim() }),
      });
      if (res.ok) {
        const data = await res.json();
        setIsEditing(false);
        onUpdated(data.thread);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDelete() {
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/updates/${threadId}/replies/${reply._id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        const data = await res.json();
        setShowDeleteConfirm(false);
        onUpdated(data.thread);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="relative group py-3 border-b border-[#2E2E2E] last:border-0">
      {/* Author row */}
      <div className="flex items-center gap-2 mb-2">
        <Avatar
          name={author?.name ?? 'Unknown'}
          avatarUrl={author?.avatarUrl ?? undefined}
          tagColor={author?.tagColor}
          size="sm"
        />
        <span className="text-xs text-[#EFECE7] font-medium">{author?.name ?? 'Unknown'}</span>
        <span className="text-xs text-[#A39C8F]">{formatTimestamp(reply.created_at)}</span>
      </div>

      {/* Body */}
      {isDeleted ? (
        <p className="text-sm text-[#A39C8F] italic">[deleted]</p>
      ) : isEditing ? (
        <div>
          <textarea
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            onKeyDown={handleEditKeyDown}
            maxLength={TEXT.replyBody}
            rows={4}
            className="w-full bg-[#121212] border border-[#2E2E2E] text-[#EFECE7] text-sm px-3 py-2 focus:outline-none focus:border-[#EFECE7] resize-y"
            autoFocus
          />
          <div className="flex justify-end gap-2 mt-2">
            <button
              type="button"
              onClick={handleCancelEdit}
              disabled={isSubmitting}
              className="text-[#A39C8F] border border-[#2E2E2E] hover:border-[#EFECE7] hover:text-[#EFECE7] text-xs uppercase tracking-widest btn-trim btn-pad-1.5 transition-colors disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveEdit}
              disabled={isSubmitting || !draftBody.trim()}
              className="bg-[#EFECE7] text-[#121212] border border-[#EFECE7] hover:bg-transparent hover:text-[#EFECE7] text-xs uppercase tracking-widest btn-trim btn-pad-1.5 transition-colors disabled:opacity-40"
            >
              {isSubmitting ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      ) : (
        <div>
          <MarkdownRenderer body={reply.body} onImageClick={lightboxImages.length > 0 ? handleImageClick : undefined} mentionAccounts={mentionAccounts} />
          {reply.edit_count > 0 && reply.edited_at && (
            <p className="text-xs text-[#A39C8F] mt-1 italic">
              edited {formatTimestamp(reply.edited_at)}
            </p>
          )}
        </div>
      )}

      {/* Hover actions — author only, not shown on deleted replies, not shown in edit mode */}
      {isAuthor && !isDeleted && !isEditing && (
        <div className="absolute top-3 right-0 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          {/* Edit icon */}
          <button
            type="button"
            onClick={enterEditMode}
            aria-label="Edit reply"
            className="text-[#A39C8F] hover:text-[#EFECE7] transition-colors p-1"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M8.5 1.5l2 2-7 7H1.5v-2l7-7z" />
            </svg>
          </button>
          {/* Delete icon */}
          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            aria-label="Delete reply"
            className="text-[#A39C8F] hover:text-red-400 transition-colors p-1"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M2 3h8M5 3V2h2v1M4 3v7h4V3" />
            </svg>
          </button>
        </div>
      )}

      <DeleteConfirmDialog
        isOpen={showDeleteConfirm}
        message="Delete this reply? This cannot be undone."
        confirmLabel="Delete Reply"
        cancelLabel="Keep Reply"
        onConfirm={handleDelete}
        onCancel={() => setShowDeleteConfirm(false)}
      />

      <DiscardConfirmDialog
        isOpen={showDiscardConfirm}
        message="Discard your changes to this reply?"
        onConfirm={handleDiscardConfirm}
        onCancel={() => setShowDiscardConfirm(false)}
      />

      {lightboxShown !== null && (
        <ImageLightbox
          open={lightboxIndex !== null}
          images={lightboxImages}
          index={lightboxShown}
          onNavigate={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onDelete={isAuthor ? handleDeleteImage : undefined}
        />
      )}
    </div>
  );
}
