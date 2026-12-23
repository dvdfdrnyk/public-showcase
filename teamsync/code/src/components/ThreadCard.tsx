"use client";

import { useState, useRef, useId } from "react";
import Collapse from "./ui/Collapse";
import { isDemoRefusal } from '@/lib/demo';
import { makeMarkdownKeyHandler } from "@/lib/markdownKeyboard";
import { TEXT } from "@/lib/limits";
import { withinLimit } from "./text-limits";
import { SYNOPSIS_FORBIDDEN_CHARACTERS, synopsisHasForbiddenCharacters } from "./error-text";
import ReplyComposer from "./ReplyComposer";
import ReplyItem from "./ReplyItem";
import { DeleteConfirmDialog, DiscardConfirmDialog } from "./ConfirmDialog";
import { MarkdownRenderer } from "./MarkdownRenderer";

const REPLIES_PER_PAGE = 10;

interface AttachmentData {
  file_id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  url: string;
}

interface ReplyData {
  _id: string;
  author_id: string;
  body: string;
  attachments: AttachmentData[];
  created_at: string;
  edited_at: string | null;
  edit_count: number;
}

interface SynopsisHistoryEntry {
  body: string;
  edited_by: string | null;
  edited_at: string;
  reason: string | null;
}

interface ThreadData {
  _id: string;
  project_id: string;
  source: "auto" | "manual";
  author_id: string | null;
  authorship: {
    origin: "auto" | "manual";
    modified_by: string | null;
    modified_at: string | null;
    edit_count: number;
  };
  synopsis: string;
  synopsis_history: SynopsisHistoryEntry[];
  body: string;
  replies: ReplyData[];
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
  synopsis_fallback?: boolean;
  last_synopsis_attempt_at?: string | null;
}

interface AccountInfo {
  name: string;
  avatarUrl?: string | null;
  tagColor?: string;
}

interface ThreadCardProps {
  thread: ThreadData;
  accountsMap: Map<string, AccountInfo>;
  currentUserId: string;
  onThreadUpdated: (updatedThread: Record<string, unknown>) => void;
  onToastError: (message: string) => void;
  onDelete: (threadId: string) => void;
  collapseAllToken: number;
}

function AuthorshipLabel({
  thread,
  accountsMap,
}: Readonly<{
  thread: ThreadData;
  accountsMap: Map<string, AccountInfo>;
}>) {
  const origin = thread.authorship.origin;
  const modifiedBy = thread.authorship.modified_by;
  const authorId = thread.author_id;

  if (origin === "auto") {
    if (!modifiedBy)
      return <span className="text-xs text-[#A39C8F]">Auto-generated</span>;
    const editorName = accountsMap.get(modifiedBy)?.name ?? "unknown";
    return (
      <span className="text-xs text-[#A39C8F]">
        Auto-generated · Edited by {editorName}
      </span>
    );
  }

  const authorInfo = authorId ? accountsMap.get(authorId) : null;
  const authorName = authorInfo?.name ?? "unknown";
  const authorColor = authorInfo?.tagColor ?? "#EFECE7";

  const editSuffix = modifiedBy
    ? modifiedBy === authorId
      ? " · Edited"
      : ` · Edited by ${accountsMap.get(modifiedBy)?.name ?? "unknown"}`
    : "";

  return (
    <span className="text-xs text-[#A39C8F]">
      Posted by <span style={{ color: authorColor }}>{authorName}</span>
      {editSuffix}
    </span>
  );
}

// Solid pin: bezier-circle head (cx=15,cy=8,r=5) + filled needle polygon
// fill="currentColor" → fully filled; fill="none" stroke="currentColor" → outline
const PIN_PATH =
  "M20 8C20 10.76 17.76 13 15 13C12.24 13 10 10.76 10 8C10 5.24 12.24 3 15 3C17.76 3 20 5.24 20 8ZM12 10L14 12 5 21 3 19Z";

function PinIcon({ filled }: Readonly<{ filled: boolean }>) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke={filled ? "none" : "currentColor"}
      strokeWidth="1.5"
      strokeLinejoin="round"
    >
      <path d={PIN_PATH} />
    </svg>
  );
}

function formatRelativeTime(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays === 0) {
    const time = date.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
    return `today at ${time}`;
  }
  if (diffDays === 1) return "yesterday";
  if (diffDays < 30) return `${diffDays}d ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default function ThreadCard({
  thread: initialThread,
  accountsMap,
  currentUserId,
  onThreadUpdated,
  onToastError,
  onDelete,
  collapseAllToken,
}: Readonly<ThreadCardProps>) {
  const [thread, setThread] = useState<ThreadData>(initialThread);
  const [isExpanded, setIsExpanded] = useState(false);
  const contentId = useId();
  const [editingSynopsis, setEditingSynopsis] = useState(false);
  const [draftSynopsis, setDraftSynopsis] = useState(thread.synopsis);

  // Derive mention accounts for @name colorization in rendered markdown
  const mentionAccounts = Array.from(accountsMap.values()).flatMap((info) =>
    info.tagColor ? [{ name: info.name, tag_color: info.tagColor }] : []
  );
  const [showHistoryPopover, setShowHistoryPopover] = useState(false);
  const [page, setPage] = useState(1);
  const [editingBody, setEditingBody] = useState(false);
  const [draftBody, setDraftBody] = useState(thread.body ?? "");
  // A markdown shortcut sets the body from code: held to the same limit as typing.
  const handleBodyKeyDown = makeMarkdownKeyHandler(
    () => draftBody,
    (next) => setDraftBody((prev) => withinLimit(next, prev, TEXT.threadBody)),
  );
  const [showBodyDiscardConfirm, setShowBodyDiscardConfirm] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [savingSynopsis, setSavingSynopsis] = useState(false);
  const savingSynopsisRef = useRef(false); // synchronous re-entry guard (Enter + onBlur both fire)
  const [savingBody, setSavingBody] = useState(false);

  // Collapse this card when the parent signals a "collapse all". Done as a
  // render-phase state adjustment — React's recommended alternative to an
  // effect for resetting state in response to a changing prop — so there is no
  // post-render setState cascade (react-hooks/set-state-in-effect).
  const [lastCollapseToken, setLastCollapseToken] = useState(collapseAllToken);
  if (collapseAllToken !== lastCollapseToken) {
    setLastCollapseToken(collapseAllToken);
    if (collapseAllToken > 0) setIsExpanded(false);
  }

  // Sort replies most-recent-first
  const sortedReplies = [...thread.replies].sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
  const totalPages = Math.ceil(sortedReplies.length / REPLIES_PER_PAGE);
  const pageReplies = sortedReplies.slice(
    (page - 1) * REPLIES_PER_PAGE,
    page * REPLIES_PER_PAGE,
  );

  async function handleSaveSynopsis() {
    if (savingSynopsisRef.current) return; // Enter + onBlur both call this — guard re-entry
    if (!draftSynopsis.trim() || draftSynopsis.trim() === thread.synopsis) {
      setEditingSynopsis(false);
      setDraftSynopsis(thread.synopsis);
      return;
    }
    // The server's own rule, checked before sending: the edit stays open so
    // the characters can be removed.
    if (synopsisHasForbiddenCharacters(draftSynopsis)) {
      onToastError(SYNOPSIS_FORBIDDEN_CHARACTERS);
      return;
    }
    savingSynopsisRef.current = true;
    setSavingSynopsis(true);
    try {
      const res = await fetch(`/api/updates/${thread._id}/synopsis`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ synopsis: draftSynopsis.trim() }),
      });
      if (res.ok) {
        const data = await res.json();
        const updated = data.thread as ThreadData;
        setThread(updated);
        setEditingSynopsis(false);
        onThreadUpdated(updated as unknown as Record<string, unknown>);
      } else {
        onToastError("Failed to save synopsis");
      }
    } catch {
      setEditingSynopsis(false);
      setDraftSynopsis(thread.synopsis);
    } finally {
      savingSynopsisRef.current = false;
      setSavingSynopsis(false);
    }
  }

  async function handlePinToggle(e: React.MouseEvent) {
    e.stopPropagation(); // prevent card expand/collapse
    // Optimistic: flip the pin immediately so the icon responds on click,
    // reconcile (or revert) when the server answers.
    const previous = thread.is_pinned;
    const next = !previous;
    setThread((prev) => ({ ...prev, is_pinned: next }));
    onToastError(next ? "Thread pinned" : "Thread unpinned");
    try {
      const res = await fetch(`/api/updates/${thread._id}`, {
        method: "PATCH",
      });
      if (res.ok) {
        const data = await res.json();
        const updated = data.thread as ThreadData;
        setThread(updated);
        onThreadUpdated(updated as unknown as Record<string, unknown>);
      } else {
        setThread((prev) => ({ ...prev, is_pinned: previous }));
        onToastError("Failed to update pin");
      }
    } catch {
      setThread((prev) => ({ ...prev, is_pinned: previous }));
      onToastError("Failed to update pin");
    }
  }

  async function handleRetrySynopsis(e: React.MouseEvent) {
    e.stopPropagation();
    if (isRetrying) return;
    setIsRetrying(true);
    try {
      const res = await fetch(`/api/updates/${thread._id}/regenerate-synopsis`, {
        method: 'POST',
      });
      if (res.ok) {
        const data = await res.json();
        const updated = data.thread as ThreadData;
        setThread(updated);
        onThreadUpdated(updated as unknown as Record<string, unknown>);
      } else if (isDemoRefusal(res)) {
        // The demo copy's refusal (the AI synopsis is off there): its toast says why.
      } else if (res.status === 429) {
        const data = await res.json();
        onToastError(`Retry available in ${data.retryAfter ?? 30}s`);
      } else {
        onToastError('Synopsis generation failed — try again later');
      }
    } catch {
      onToastError('Network error — please try again');
    } finally {
      setIsRetrying(false);
    }
  }

  function handleCancelBodyEdit() {
    if (draftBody !== (thread.body ?? "")) {
      setShowBodyDiscardConfirm(true);
    } else {
      setEditingBody(false);
      setDraftBody(thread.body ?? "");
    }
  }

  async function handleSaveBody() {
    if (savingBody) return;
    if (draftBody.trim() === (thread.body ?? "")) {
      setEditingBody(false);
      return;
    }
    setSavingBody(true);
    try {
      const res = await fetch(`/api/updates/${thread._id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ body: draftBody.trim() }),
      });
      if (res.ok) {
        const data = await res.json();
        const updated = data.thread as ThreadData;
        setThread(updated);
        setDraftBody(updated.body);
        setEditingBody(false);
        onThreadUpdated(updated as unknown as Record<string, unknown>);
      } else {
        onToastError("Failed to save changes");
      }
    } catch {
      setEditingBody(false);
      setDraftBody(thread.body ?? "");
    } finally {
      setSavingBody(false);
    }
  }

  async function handleDeleteThread() {
    try {
      const res = await fetch(`/api/updates/${thread._id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        onDelete(thread._id);
      } else {
        onToastError("Failed to delete thread");
      }
    } catch {
      onToastError("Failed to delete thread");
    }
  }

  function handleReplyUpdated(updatedThread: Record<string, unknown>) {
    const t = updatedThread as unknown as ThreadData;
    setThread(t);
    onThreadUpdated(updatedThread);
  }

  function handleReplyAdded(newReply: Record<string, unknown>) {
    const reply = newReply as unknown as ReplyData;
    setThread((prev) => ({
      ...prev,
      replies: [reply, ...prev.replies],
    }));
    setPage(1); // jump to first page (most recent)
  }

  return (
    <div className="border border-[#2E2E2E] hover:border-[#383838] transition-colors bg-[#232323]">
      {/* Card header — clicking expands/collapses */}
      <div
        className="relative group px-4 py-3 cursor-pointer select-none"
        onClick={() => setIsExpanded((prev) => !prev)}
        aria-expanded={isExpanded}
        aria-controls={contentId}
      >
        {/* Meta row — gap-0 + individual mr-3; pin span owns its spacing so transition has no jump */}
        <div className="flex items-center pr-16">
          <span className="text-xs uppercase tracking-widest text-[#A39C8F] border border-[#2E2E2E] btn-trim btn-pad-0.5 mr-3">
            {thread.authorship.origin === "auto" ? "Auto" : "Manual"}
          </span>
          <span
            className="text-[#A39C8F] shrink-0 overflow-hidden"
            style={{
              width: thread.is_pinned ? 12 : 0,
              marginRight: thread.is_pinned ? 12 : 0,
              transition: "width 250ms ease, margin-right 250ms ease",
            }}
            title={thread.is_pinned ? "Pinned" : undefined}
          >
            <PinIcon filled={thread.is_pinned} />
          </span>
          <span className="mr-3">
            <AuthorshipLabel thread={thread} accountsMap={accountsMap} />
          </span>
          <span className="text-xs text-[#A39C8F] mr-3">·</span>
          <span className="text-xs text-[#A39C8F] mr-3">
            {formatRelativeTime(thread.updated_at)}
          </span>
          <span className="text-xs text-[#A39C8F] mr-3">·</span>
          <span className="text-xs text-[#A39C8F]">
            {thread.replies.length}{" "}
            {thread.replies.length === 1 ? "reply" : "replies"}
          </span>
        </div>

        {/* Synopsis row */}
        <div className="mt-1 pr-16">
          {/* Inline synopsis edit or display */}
          {editingSynopsis ? (
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={draftSynopsis}
                onChange={(e) => setDraftSynopsis(e.target.value)}
                maxLength={TEXT.synopsis}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleSaveSynopsis();
                  }
                  if (e.key === "Escape") {
                    setEditingSynopsis(false);
                    setDraftSynopsis(thread.synopsis);
                  }
                }}
                onBlur={handleSaveSynopsis}
                onClick={(e) => e.stopPropagation()}
                className="bg-transparent border-b border-[#EFECE7] text-[#EFECE7] text-sm w-full outline-none"
              />
              {savingSynopsis && (
                <span
                  className="shrink-0 w-3 h-3 border-2 border-[#A39C8F] border-t-transparent rounded-full animate-spin inline-block"
                  aria-label="Saving synopsis"
                />
              )}
            </div>
          ) : (
            <span className="text-2xl font-bold text-[#EFECE7] leading-tight">
              {thread.synopsis || (
                <span className="text-[#A39C8F] italic">No synopsis</span>
              )}
            </span>
          )}
        </div>

        {/* Retry synopsis button — only visible when synopsis_fallback is true */}
        {thread.synopsis_fallback === true && (
          <div className="mt-2" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={handleRetrySynopsis}
              disabled={isRetrying}
              className={`text-xs uppercase tracking-widest border border-[#2E2E2E] btn-trim btn-pad-1 transition-colors flex items-center gap-1.5 ${
                isRetrying
                  ? 'opacity-40 cursor-not-allowed text-[#A39C8F]'
                  : 'text-[#A39C8F] hover:border-[#EFECE7] hover:text-[#EFECE7]'
              }`}
            >
              {isRetrying && (
                <span className="w-3 h-3 border-2 border-[#A39C8F] border-t-transparent rounded-full animate-spin inline-block" />
              )}
              <span>Retry synopsis generation</span>
            </button>
          </div>
        )}

        {/* Hover actions */}
        <div
          className="absolute top-3 right-3 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Synopsis history icon — shown only if there is history */}
          {thread.synopsis_history.length > 0 && (
            <div className="relative">
              <button
                type="button"
                aria-label="View synopsis history"
                title="View History"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowHistoryPopover((prev) => !prev);
                }}
                className="text-[#A39C8F] hover:text-[#EFECE7] transition-colors p-1"
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 12 12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                >
                  <circle cx="6" cy="6" r="5" />
                  <path d="M6 3v3l2 1" />
                </svg>
              </button>
              {showHistoryPopover && (
                <div className="absolute right-0 top-6 z-20 bg-[#232323] border border-[#383838] shadow-xl w-72 p-3">
                  <p className="text-xs uppercase tracking-widest text-[#A39C8F] mb-2">
                    Synopsis History
                  </p>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {[...thread.synopsis_history].reverse().map((entry, i) => (
                      <div
                        key={i}
                        className="border-b border-[#2E2E2E] pb-2 last:border-0"
                      >
                        <p className="text-xs text-[#EFECE7]">{entry.body}</p>
                        <p className="text-xs text-[#A39C8F] mt-0.5">
                          {new Date(entry.edited_at).toLocaleDateString(
                            "en-US",
                            { month: "short", day: "numeric", year: "numeric" },
                          )}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Edit synopsis icon */}
          <button
            type="button"
            aria-label="Edit synopsis"
            title="Edit Synopsis"
            onClick={(e) => {
              e.stopPropagation();
              setEditingSynopsis(true);
              setDraftSynopsis(thread.synopsis);
            }}
            className="text-[#A39C8F] hover:text-[#EFECE7] transition-colors p-1"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              <path d="M8.5 1.5l2 2-7 7H1.5v-2l7-7z" />
            </svg>
          </button>

          {/* Edit body icon */}
          <button
            type="button"
            aria-label="Edit body"
            title="Edit Body"
            onClick={(e) => {
              e.stopPropagation();
              setEditingBody(true);
              setDraftBody(thread.body ?? "");
              setIsExpanded(true);
            }}
            className="text-[#A39C8F] hover:text-[#EFECE7] transition-colors p-1"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            >
              <path d="M1 3h10M1 6h10M1 9h10" />
            </svg>
          </button>

          {/* Pin/unpin icon */}
          <button
            type="button"
            aria-label={thread.is_pinned ? "Unpin thread" : "Pin thread"}
            title={thread.is_pinned ? "Unpin Thread" : "Pin Thread"}
            onClick={handlePinToggle}
            className={`transition-colors p-1 ${thread.is_pinned ? "text-[#EFECE7]" : "text-[#A39C8F] hover:text-[#EFECE7]"}`}
          >
            <PinIcon filled={thread.is_pinned} />
          </button>

          {/* Delete thread icon — visible to thread author only */}
          {currentUserId === thread.author_id && (
            <button
              type="button"
              aria-label="Delete thread"
              title="Delete Thread"
              onClick={(e) => {
                e.stopPropagation();
                setShowDeleteConfirm(true);
              }}
              className="text-[#A39C8F] hover:text-red-400 transition-colors p-1"
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 12 12"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              >
                <path
                  d="M2 3h8M4 3V2h4v1M3 3l.5 7h5l.5-7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* Expanded content: always rendered (inert while closed). B3, row 9:
          the height, then the fade (closing: the fade, then the height),
          200 ms in all, CSS ease-in-out. */}
      <Collapse open={isExpanded} id={contentId}>
          <div className="border-t border-[#2E2E2E] px-4 py-4">
            {/* Thread body */}
            {editingBody ? (
              <div className="mb-4">
                <textarea
                  autoFocus
                  value={draftBody}
                  onChange={(e) => setDraftBody(e.target.value)}
                  onKeyDown={handleBodyKeyDown}
                  maxLength={TEXT.threadBody}
                  rows={6}
                  className="w-full bg-[#121212] border border-[#2E2E2E] text-[#EFECE7] text-sm px-3 py-2 focus:outline-none focus:border-[#EFECE7] resize-y"
                />
                <div className="flex justify-end gap-2 mt-2">
                  <button
                    type="button"
                    onClick={handleCancelBodyEdit}
                    disabled={savingBody}
                    className="text-[#A39C8F] border border-[#2E2E2E] hover:border-[#EFECE7] hover:text-[#EFECE7] text-xs uppercase tracking-widest btn-trim btn-pad-1.5 transition-colors disabled:opacity-50 disabled:cursor-default"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveBody}
                    disabled={savingBody}
                    className="bg-[#EFECE7] text-[#121212] border border-[#EFECE7] hover:bg-transparent hover:text-[#EFECE7] text-xs uppercase tracking-widest btn-trim btn-pad-1.5 transition-colors disabled:opacity-50 disabled:cursor-default inline-flex items-center gap-1.5"
                  >
                    {savingBody && (
                      <span className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin inline-block" />
                    )}
                    <span>{savingBody ? "Saving…" : "Save"}</span>
                  </button>
                </div>
              </div>
            ) : thread.body ? (
              <div className="mb-4 pb-4 border-b border-[#2E2E2E]">
                <MarkdownRenderer body={thread.body} mentionAccounts={mentionAccounts} />
              </div>
            ) : null}

            {/* Replies */}
            <div className="mb-4">
              {sortedReplies.length === 0 ? (
                <p className="text-sm text-[#A39C8F] italic">No replies yet.</p>
              ) : (
                <>
                  {pageReplies.map((reply) => (
                    <ReplyItem
                      key={reply._id}
                      reply={reply}
                      author={accountsMap.get(reply.author_id) ?? null}
                      currentUserId={currentUserId}
                      threadId={thread._id}
                      onUpdated={handleReplyUpdated}
                      mentionAccounts={mentionAccounts}
                    />
                  ))}

                  {/* Pagination controls */}
                  {totalPages > 1 && (
                    <div className="flex items-center justify-between pt-3 border-t border-[#2E2E2E] mt-2">
                      <button
                        type="button"
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        disabled={page === 1}
                        className="text-xs uppercase tracking-widest text-[#A39C8F] hover:text-[#EFECE7] disabled:opacity-40 transition-colors"
                      >
                        ← Prev
                      </button>
                      <span className="text-xs text-[#A39C8F]">
                        Page {page} of {totalPages}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPage((p) => Math.min(totalPages, p + 1))
                        }
                        disabled={page === totalPages}
                        className="text-xs uppercase tracking-widest text-[#A39C8F] hover:text-[#EFECE7] disabled:opacity-40 transition-colors"
                      >
                        Next →
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Reply composer — always visible at bottom */}
            <ReplyComposer
              threadId={thread._id}
              onSuccess={handleReplyAdded}
              onToastError={onToastError}
            />
          </div>
      </Collapse>

      <DiscardConfirmDialog
        isOpen={showBodyDiscardConfirm}
        message="Discard your changes to the thread body?"
        onConfirm={() => {
          setShowBodyDiscardConfirm(false);
          setEditingBody(false);
          setDraftBody(thread.body ?? "");
        }}
        onCancel={() => setShowBodyDiscardConfirm(false)}
      />

      <DeleteConfirmDialog
        isOpen={showDeleteConfirm}
        message="Delete this thread? This cannot be undone."
        confirmLabel="Delete"
        onConfirm={() => {
          setShowDeleteConfirm(false);
          handleDeleteThread();
        }}
        onCancel={() => setShowDeleteConfirm(false)}
      />
    </div>
  );
}
