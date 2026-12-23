# Phase 3: Threads & Replies - Context

**Gathered:** 2026-03-16
**Status:** Ready for planning

<domain>
## Phase Boundary

Users can read, write, and interact with progress threads on any project. Covers: viewing threads per project, creating manual threads, replying with markdown + inline images, editing and soft-deleting replies, editing thread synopses (with history preserved), and pinning threads. Auto-generated threads (CRON) and activity log recording are handled in Phases 4 and 6 respectively.

</domain>

<decisions>
## Implementation Decisions

### Thread display location
- Threads appear as a **section below project metadata** on the existing `/projects/[id]` page — no new route or subpage
- The threads section is part of `ProjectDetailClient.tsx` (extended or composed with a new `ThreadList` component)

### Thread card (collapsed state)
- Each thread renders as a **collapsed card** showing: synopsis text, auto/manual origin badge, author + timestamp, reply count, pin indicator
- Pinned threads always sorted to top; remainder sorted by `updated_at` desc
- **Hover actions** appear on card hover: pin/unpin icon + edit-synopsis icon — not always-visible, not a kebab menu

### Thread expansion
- Clicking a thread card **expands it inline** — thread body (markdown rendered) + reply list appear below the card header
- Replies are sorted **most-recent-first** (newest at top, oldest at bottom)
- Replies are **paginated at 10 per page** within the expanded thread
- Reply composer is **always visible at the bottom** of the expanded thread (no extra click to reveal)

### Thread card metadata
All four metadata items shown on collapsed card: synopsis, auto/manual label, author + timestamp, reply count + pin indicator.

### Synopsis editing
- Any team member can click the synopsis text to edit it **inline** (contenteditable-style or input swap)
- Saving archives the previous synopsis in `synopsis_history[]` on the Update document
- **Synopsis history is visible via a tooltip/popover** on the thread card (hover or click a history icon)
- Synopsis is **plain text** — no markdown rendering in synopsis field; thread body supports full GFM

### Thread creation
- A **"New Thread" button** in the threads section header opens a **modal** (consistent with project create/edit modal pattern)
- Modal fields: synopsis (required, plain text) + body (optional, GFM markdown textarea)
- On successful submit: modal closes, new thread appears at top of the list, toast confirms creation
- Empty state (no threads yet): centered message "No threads yet. Create the first one." + "New Thread" button

### Reply composer
- Markdown textarea with clipboard **paste-to-upload** as the primary image attachment method
- File picker button also supported alongside paste
- On paste: image shows as **thumbnail in a row below the textarea** AND an `attachment:<placeholder>` tag is inserted at cursor position in the markdown text
- Upload to GridFS happens **on reply submit** (not immediately on paste — preview is local until submit)
- **Max 3 images per reply** — limit defined as a named constant (`MAX_IMAGES_PER_REPLY = 3`) so it can be changed easily
- Exceeding the limit: toast error "Max 3 images per reply" + paste/selection rejected
- Attachments appear in rendered reply body as **inline images, max-width constrained** (e.g., `max-w-lg`) — no lightbox in v1

### Reply edit flow
- **Hover actions** on each reply (author-only): edit icon + delete icon appear on hover
- Clicking edit **replaces the rendered reply body with an inline textarea** pre-filled with current markdown
- If user modifies text and then clicks Cancel: show "Discard changes?" confirmation before restoring original
- If user has not modified text: Cancel immediately restores original with no confirmation
- Saving updates body, sets `edited_at` to current time, increments `edit_count`
- **Edited replies show a small "edited [timestamp]" label below the reply body** (timestamp = most recent edit time, not first edit)
- When editing, other replies remain fully visible — only the edited reply swaps to textarea mode

### Reply soft-delete flow
- Hover delete icon (author-only) → **ConfirmDialog** fires: "Delete this reply? This cannot be undone."
- On confirm: reply body becomes `[deleted]`, attachments cleared; reply slot remains in the list
- Deleted replies render as **grey italic "[deleted]" placeholder** — reply slot preserved, no hiding
- Deleted replies are **not editable** — no edit affordance shown on `[deleted]` placeholder
- Future v2: restore within 24 hours of deletion (noted for backlog, not in scope for v1)

### Reply edit with existing images
- Edit composer pre-fills the existing body markdown (including `attachment:<file_id>` tags intact)
- User can paste additional images up to the 3-image limit (counting existing attachments)
- Existing GridFS attachments are not re-uploaded on save — only newly pasted images are uploaded

### Claude's Discretion
- Exact Tailwind classes, spacing, and typography within the established dark theme
- Pagination controls UI (prev/next buttons or load-more) for replies
- Exact tooltip/popover component for synopsis history
- Exact placeholder format in textarea when image is pasted (e.g., `![image](pending-1)` vs `[image:1]`)
- GridFS upload API endpoint implementation details
- Error state handling (failed uploads, failed reply submit)
- Loading skeletons for thread list and reply list

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Authoritative spec
- `TEAM-SYNC.md` §3.3 — Update (thread) schema: fields, authorship, synopsis_history, pin flag
- `TEAM-SYNC.md` §5 — Replies sub-document schema, GridFS attachment spec, `attachment:<file_id>` markdown protocol
- `TEAM-SYNC.md` §4 — API contracts for updates and replies endpoints

### Requirements
- `.planning/REQUIREMENTS.md` §Threads (THRD-01 through THRD-10) — all thread/reply requirements for this phase

### Existing patterns to follow
- `code/src/lib/auth.ts` — `withAuth` HOF pattern used by all API routes
- `code/src/components/ProjectDetailClient.tsx` — existing detail page component being extended with threads section
- `code/src/components/ConfirmDialog.tsx` — reuse for soft-delete confirmation
- `code/src/components/ProjectModal.tsx` — reference modal pattern for new thread creation modal
- `code/src/hooks/useToast.ts` — reuse for feedback toasts throughout thread interactions

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `ConfirmDialog.tsx` — ready to use for reply soft-delete confirmation; already handles cancel-focused default
- `Toast.tsx` + `useToast` hook — use for all feedback (thread created, reply saved, image limit error, etc.)
- `Avatar.tsx` — reuse for showing reply author avatars in the thread list
- `ProjectDetailClient.tsx` — the component being extended; threads section added below the existing metadata block
- `ProjectModal.tsx` — reference this pattern when building the "New Thread" modal
- `withAuth` HOF — all new API routes (`/api/projects/[id]/threads`, `/api/threads/[id]/replies`, etc.) must use this

### Established Patterns
- Hover action buttons: exist on project cards and rows — replicate this pattern for thread card and reply hover actions
- Inline style for dynamic colors (Avatar, tag colors) — avoid dynamic Tailwind class strings (v4 purge)
- `returnDocument:'after'` on `findByIdAndUpdate` — avoid deprecated `{new:true}`
- All `npm run` commands run from `code/` subdirectory
- Tailwind v4: `postcss.config.mjs`, no `tailwind.config.ts`
- Dark theme tokens: `#121212` bg, `#232323` card, `#2E2E2E` border, `#EFECE7` primary text, `#A39C8F` secondary text, `uppercase tracking-widest` labels

### Integration Points
- `code/src/app/projects/[id]/page.tsx` — SSR page that renders `ProjectDetailClient`; threads data fetched here and passed as props
- `code/src/app/api/projects/[id]/` — new `threads/` subroute added here for listing + creating threads
- `code/src/models/Update.ts` — Update model (threads); replies are embedded sub-documents; already defined in Phase 1
- `code/src/models/Account.ts` — needed for `contributors` array upsert when user creates thread or reply

</code_context>

<specifics>
## Specific Ideas

- Pagination over truncation: user explicitly chose 10-per-page pagination for replies rather than "show all" or truncation — implement with clear page controls
- Image limit as named constant: `MAX_IMAGES_PER_REPLY = 3` (or similar constant in a config/constants file) — easy to change when storage limits increase
- Paste UX: paste image into reply textarea → thumbnail row at bottom + inline `attachment:<placeholder>` tag at cursor — both simultaneously
- Synopsis history popover: hover/click a small history icon on the thread card to see previous synopsis versions — lightweight, not a full modal
- Reply sort: most-recent-first within each thread (opposite of chronological; newest on top)
- Deferred: reply restore within 24 hours of deletion — noted for v2, not in scope for Phase 3

</specifics>

<deferred>
## Deferred Ideas

- **Restore deleted reply (24h window)** — noted by user as a v2 feature; soft-delete is permanent in v1 from the UI perspective
- **Read-tracking-based "edited" highlight** — user wanted visual distinction on edited replies "until reread by others"; tracking which users have seen a reply belongs in Phase 5 (Notifications); Phase 3 only shows the static "edited [timestamp]" label
- **Lightbox for inline images** — v1 shows inline constrained images; click-to-enlarge lightbox is a future enhancement

</deferred>

---

*Phase: 03-threads-and-replies*
*Context gathered: 2026-03-16*
