# Phase 3: Threads & Replies - Research

**Researched:** 2026-03-16
**Domain:** React/Next.js thread UI, MongoDB sub-document operations, GridFS file upload, GFM markdown rendering with XSS sanitization
**Confidence:** HIGH — all key claims verified against existing codebase, TEAM-SYNC.md spec, and established project patterns

---

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

- Threads appear as a **section below project metadata** on the existing `/projects/[id]` page — no new route or subpage
- The threads section is part of `ProjectDetailClient.tsx` (extended or composed with a new `ThreadList` component)
- Each thread renders as a **collapsed card** showing: synopsis text, auto/manual origin badge, author + timestamp, reply count, pin indicator
- Pinned threads always sorted to top; remainder sorted by `updated_at` desc
- **Hover actions** appear on card hover: pin/unpin icon + edit-synopsis icon — not always-visible, not a kebab menu
- Clicking a thread card **expands it inline** — thread body (markdown rendered) + reply list appear below the card header
- Replies sorted **most-recent-first** (newest at top, oldest at bottom)
- Replies **paginated at 10 per page** within the expanded thread
- Reply composer is **always visible at the bottom** of the expanded thread (no extra click to reveal)
- All four metadata items shown on collapsed card: synopsis, auto/manual label, author + timestamp, reply count + pin indicator
- Any team member can click the synopsis text to edit it **inline** (contenteditable-style or input swap)
- Saving archives the previous synopsis in `synopsis_history[]` on the Update document
- **Synopsis history is visible via a tooltip/popover** on the thread card
- Synopsis is **plain text** — no markdown rendering in synopsis field; thread body supports full GFM
- A **"New Thread" button** opens a **modal** (consistent with ProjectModal pattern)
- Modal fields: synopsis (required, plain text) + body (optional, GFM markdown textarea)
- On successful submit: modal closes, new thread appears at top, toast confirms creation
- Empty state: centered message "No threads yet. Create the first one." + "New Thread" button
- Markdown textarea with clipboard **paste-to-upload** as the primary image attachment method
- File picker button also supported alongside paste
- On paste: image shows as **thumbnail in a row below the textarea** AND an `attachment:<placeholder>` tag is inserted at cursor position
- Upload to GridFS happens **on reply submit** (not immediately on paste — preview is local until submit)
- **Max 3 images per reply** — limit defined as `MAX_IMAGES_PER_REPLY = 3`
- Exceeding the limit: toast error "Max 3 images per reply" + paste/selection rejected
- Attachments rendered as **inline images, max-width constrained** (e.g., `max-w-lg`) — no lightbox in v1
- **Hover actions** on each reply (author-only): edit icon + delete icon appear on hover
- Clicking edit **replaces the rendered reply body with an inline textarea** pre-filled with current markdown
- If user modifies text and then clicks Cancel: show "Discard changes?" confirmation before restoring original
- If user has not modified text: Cancel immediately restores original with no confirmation
- Saving updates body, sets `edited_at` to current time, increments `edit_count`
- **Edited replies show a small "edited [timestamp]" label below the reply body**
- Hover delete icon (author-only) → **ConfirmDialog** fires: "Delete this reply? This cannot be undone."
- On confirm: reply body becomes `[deleted]`, attachments cleared; reply slot remains in the list
- Deleted replies render as **grey italic "[deleted]" placeholder**
- Deleted replies are **not editable**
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

### Deferred Ideas (OUT OF SCOPE)

- **Restore deleted reply (24h window)** — v2 feature; soft-delete is permanent in v1 from the UI perspective
- **Read-tracking-based "edited" highlight** — belongs in Phase 5 (Notifications); Phase 3 only shows static "edited [timestamp]" label
- **Lightbox for inline images** — v1 shows inline constrained images; click-to-enlarge is a future enhancement

</user_constraints>

---

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| THRD-01 | User can view all threads for a project (sorted by `updated_at` desc, pinned first) | `GET /api/projects/:id/updates` with sort `{ is_pinned: -1, updated_at: -1 }`; existing `{ project_id: 1, updated_at: -1 }` index covers this query |
| THRD-02 | User can create a manual thread on any project (synopsis, markdown body) | `POST /api/projects/:id/updates`; inserts Update with `source: "manual"`, `authorship.origin: "manual"` (immutable); calls `recordManualActivity()` |
| THRD-03 | User can add a reply to any thread (markdown body + optional inline image attachments) | `POST /api/updates/:threadId/replies`; `$push` reply sub-document; GridFS upload for attachments; calls `recordManualActivity()` |
| THRD-04 | Reply author can edit their own reply (updates body, sets `edited_at`, increments `edit_count`) | `PATCH /api/updates/:threadId/replies/:replyId`; author-only check; `replies.$.body` positional update |
| THRD-05 | Reply author can soft-delete their own reply (body → "[deleted]", attachments cleared) | `DELETE /api/updates/:threadId/replies/:replyId`; sets `replies.$.body = "[deleted]"`, `replies.$.attachments = []` |
| THRD-06 | Any team member can edit a thread's synopsis (archived in `synopsis_history[]`, `authorship` updated) | `PATCH /api/updates/:threadId/synopsis`; `editThreadSynopsis()` pattern from TEAM-SYNC.md §3.3; $push to `synopsis_history` + $set synopsis + $inc edit_count |
| THRD-07 | Thread `authorship.origin` is immutable — UI labels auto vs manual threads correctly | Mongoose schema has `immutable: true` on `authorship.origin`; UI reads `source` field to show "Auto-generated" vs "Posted by [name]" |
| THRD-08 | Inline images stored via GridFS, referenced in markdown as `attachment:<file_id>` | `POST /api/files` GridFS upload endpoint; attachment metadata stored in reply `attachments[]`; markdown `attachment:` protocol resolved at render time |
| THRD-09 | Thread synopsis supports GitHub-Flavored Markdown rendering with `rehype-sanitize` XSS protection | `react-markdown` + `remark-gfm` + `rehype-sanitize` (not yet installed); custom image plugin to resolve `attachment:<file_id>` |
| THRD-10 | User can pin/unpin a thread (pinned threads stay at top of feed) | `PATCH /api/updates/:threadId` toggles `is_pinned`; sort query uses `{ is_pinned: -1, updated_at: -1 }` |

</phase_requirements>

---

## Summary

Phase 3 extends the project detail page with a full-featured thread and reply system. The data layer is already fully defined — `Update.ts` Mongoose model exists with all required fields (`replies[]`, `synopsis_history[]`, `is_pinned`, `authorship`). The model uses embedded sub-documents for replies (not a separate collection), which means all reply mutations use MongoDB positional operators (`replies.$`) on the parent Update document.

The frontend is the largest surface area: a `ThreadList` component composed into `ProjectDetailClient`, collapsible thread cards with inline expansion, an inline reply composer with paste-to-GridFS image upload, and author-only edit/delete hover actions on replies. The design system is fully established in Phase 2 UI-SPEC — dark theme tokens, sharp corners, uppercase tracking-widest labels, and hand-rolled components.

Three libraries need to be installed that are not yet present: `react-markdown`, `remark-gfm`, and `rehype-sanitize`. Everything else (Mongoose, Next.js API routes, Vitest with MongoMemoryServer, Tailwind v4, useToast, ConfirmDialog, Avatar, Toast) is already in place and ready to use.

**Primary recommendation:** Follow the API contract and data operation patterns exactly as specified in TEAM-SYNC.md §3.3 and §7. The Update model schema is the ground truth — plan tasks to match it precisely.

---

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| `react-markdown` | latest (^9) | Render GFM markdown in reply bodies and thread bodies | Project-specified; already referenced in TEAM-SYNC.md and STATE.md architecture notes |
| `remark-gfm` | latest (^4) | GFM extensions (tables, strikethrough, task lists) for react-markdown | Paired with react-markdown; project-specified |
| `rehype-sanitize` | latest (^6) | XSS sanitization of rendered HTML | Project-specified; THRD-09 requires it explicitly |
| `mongoose` | ^9.3.0 (installed) | ODM for MongoDB Update sub-document operations | Already installed; Update model defined |
| `mongodb` | ^7.1.0 (installed) | GridFS bucket for binary image storage | Already installed; GridFS uses native driver |
| `next` | 16.1.6 (installed) | API route handlers for threads, replies, files | Already installed |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| `vitest` | ^4.1.0 (installed) | Test runner for new API route tests | All new route files need `.test.ts` counterparts |
| `mongodb-memory-server` | ^11.0.1 (installed) | In-memory MongoDB for tests | Used by all existing route tests; same pattern for Phase 3 |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| GridFS (MongoDB built-in) | Cloudflare R2 / Backblaze B2 | v2 migration path noted in REQUIREMENTS.md IMG-01; GridFS is zero-infra for v1 |
| `rehype-sanitize` | `dompurify` | rehype-sanitize is native to the rehype pipeline; DOMPurify requires DOM environment |
| `react-markdown` | `marked` + dangerouslySetInnerHTML | react-markdown is React-native and doesn't use innerHTML; safer by design |

**Installation (from `code/` subdirectory):**
```bash
npm install react-markdown remark-gfm rehype-sanitize
```

---

## Architecture Patterns

### Recommended Project Structure (new files only)

```
code/src/
├── app/
│   ├── api/
│   │   ├── projects/[id]/
│   │   │   └── updates/
│   │   │       └── route.ts          # GET (list threads) + POST (create thread)
│   │   ├── updates/[threadId]/
│   │   │   ├── route.ts              # PATCH (pin/unpin)
│   │   │   ├── synopsis/
│   │   │   │   └── route.ts          # PATCH (edit synopsis)
│   │   │   └── replies/
│   │   │       ├── route.ts          # POST (add reply)
│   │   │       └── [replyId]/
│   │   │           └── route.ts      # PATCH (edit reply) + DELETE (soft-delete)
│   │   └── files/
│   │       ├── route.ts              # POST (GridFS upload)
│   │       └── [fileId]/
│   │           └── route.ts          # GET (serve file from GridFS)
│   └── projects/[id]/
│       └── page.tsx                  # SSR: fetch threads + pass as props
├── components/
│   ├── ThreadList.tsx                # Container: renders thread cards + "New Thread" button
│   ├── ThreadCard.tsx                # Collapsed card + inline expansion + reply list
│   ├── ThreadModal.tsx               # "New Thread" modal (follows ProjectModal pattern)
│   ├── ReplyComposer.tsx             # Markdown textarea + paste-to-upload + thumbnail row
│   ├── ReplyItem.tsx                 # Single reply: rendered body + hover edit/delete actions
│   └── MarkdownRenderer.tsx          # react-markdown + remark-gfm + rehype-sanitize + attachment plugin
└── lib/
    ├── gridfs.ts                     # GridFS bucket singleton + upload/read helpers
    └── recordManualActivity.ts       # recordManualActivity() — called by thread create + reply create routes
```

### Pattern 1: Update Sub-Document Positional Operator (MongoDB)

**What:** All reply mutations (edit, soft-delete) use MongoDB's positional `$` operator on the parent Update document, NOT a separate collection query.

**When to use:** Editing or deleting a reply by its `_id`.

**Example (from TEAM-SYNC.md §3.3):**
```typescript
// Edit reply — author-only check first
await Update.updateOne(
  { _id: threadId, 'replies._id': replyId },
  {
    $set: {
      'replies.$.body': newBody,
      'replies.$.attachments': newAttachments,
      'replies.$.edited_at': new Date(),
    },
    $inc: { 'replies.$.edit_count': 1 },
  },
);

// Soft-delete reply
await Update.updateOne(
  { _id: threadId, 'replies._id': replyId },
  {
    $set: {
      'replies.$.body': '[deleted]',
      'replies.$.attachments': [],
    },
  },
);
```

### Pattern 2: Synopsis Edit with History Preservation

**What:** Before overwriting `synopsis`, push the current value into `synopsis_history[]`.

**When to use:** `PATCH /api/updates/:threadId/synopsis`.

**Example (from TEAM-SYNC.md §3.3):**
```typescript
// editThreadSynopsis — single atomic update
await Update.updateOne(
  { _id: threadId },
  {
    $push: {
      synopsis_history: {
        body: currentSynopsis,   // fetched in prior read
        edited_by: currentEditorId,
        edited_at: new Date(),
        reason: null,
      },
    },
    $set: {
      synopsis: newSynopsis,
      'authorship.modified_by': editorId,
      'authorship.modified_at': new Date(),
      updated_at: new Date(),
    },
    $inc: { 'authorship.edit_count': 1 },
  },
);
```

### Pattern 3: Thread List Sort (Pinned First, Then by Activity)

**What:** Pinned threads always appear at top; remaining threads sorted by `updated_at` descending.

**When to use:** `GET /api/projects/:id/updates`.

```typescript
// Source: existing index { project_id: 1, updated_at: -1 } covers this
const threads = await Update.find({ project_id: projectId })
  .sort({ is_pinned: -1, updated_at: -1 })
  .lean();
```

The compound sort `{ is_pinned: -1, updated_at: -1 }` works because MongoDB sorts `-1` (true=1 before false=0) correctly for booleans.

### Pattern 4: recordManualActivity Integration

**What:** Every manual thread creation AND every reply addition MUST call `recordManualActivity()`. This is how non-filesystem projects stay visible on the heartbeat graph.

**When to use:** `POST /api/projects/:id/updates` and `POST /api/updates/:threadId/replies`.

```typescript
// Source: TEAM-SYNC.md §3.3
async function recordManualActivity(projectId: string, accountId: string, date: string) {
  await ActivityLog.updateOne(
    { project_id: projectId, date },
    {
      $inc: { manual_updates_count: 1 },
      $addToSet: { contributors: accountId },
      $setOnInsert: {
        total_changes: 0,
        lines_added: 0,
        lines_removed: 0,
        auto_updates_count: 0,
      },
    },
    { upsert: true },
  );
  // Note: recalculateIntensity() belongs to Phase 4 — skip in Phase 3
  // Just upsert the activity_log document; intensity calc is Phase 4 work
}
```

**Phase 3 scope note:** Phase 3 must upsert `activity_logs` via `recordManualActivity()` but does NOT need to call `recalculateIntensity()` — that is Phase 4 (ACTV-02 through ACTV-05). The upsert alone satisfies ACTV-03 and ACTV-04 stubs.

### Pattern 5: GridFS Upload and Serve

**What:** Images are stored in MongoDB GridFS, served via a Next.js API route, and referenced in markdown as `attachment:<file_id>`.

**When to use:** Reply creation with attached images.

```typescript
// Source: TEAM-SYNC.md §3.3, mongodb GridFS API
import { GridFSBucket } from 'mongodb';
import mongoose from 'mongoose';

function getGridFSBucket(): GridFSBucket {
  const db = mongoose.connection.db;
  return new GridFSBucket(db, { bucketName: 'attachments' });
}

// Upload: POST /api/files
// Returns: { file_id: string, url: string, filename: string, mime_type: string, size_bytes: number }

// Serve: GET /api/files/[fileId]
// Streams file from GridFS with correct Content-Type header
```

### Pattern 6: attachment:<file_id> Markdown Resolution

**What:** Custom rehype/remark plugin resolves `attachment:<file_id>` image src values to actual `/api/files/:file_id` URLs at render time.

**When to use:** Inside `MarkdownRenderer` component.

```typescript
// In MarkdownRenderer.tsx
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';

// Custom image component resolves attachment: protocol
const components = {
  img: ({ src, alt, ...props }: React.ImgHTMLAttributes<HTMLImageElement>) => {
    const resolvedSrc = src?.startsWith('attachment:')
      ? `/api/files/${src.slice('attachment:'.length)}`
      : src;
    return (
      <img
        src={resolvedSrc}
        alt={alt}
        className="max-w-lg w-full"
        {...props}
      />
    );
  },
};

export function MarkdownRenderer({ body }: { body: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeSanitize]}
      components={components}
    >
      {body}
    </ReactMarkdown>
  );
}
```

### Pattern 7: New Thread Modal (follows ProjectModal)

**What:** The "New Thread" modal follows the exact same structure as `ProjectModal.tsx` — fixed backdrop, `bg-[#232323]` panel, escape-to-close, header + body + footer with Cancel/Submit buttons.

**When to use:** Opening "New Thread" from the threads section header button.

Key structural elements to replicate from ProjectModal:
- `fixed inset-0 z-40 flex items-center justify-center` wrapper
- `absolute inset-0 bg-black/70` backdrop with click-to-close
- `relative z-10 bg-[#232323] border border-[#383838] shadow-2xl w-full max-w-lg mx-4`
- Header: `px-6 py-4 border-b border-[#2E2E2E]` with `text-sm font-semibold uppercase tracking-widest`
- Footer: `px-6 py-4 border-t border-[#383838]` with Cancel (ghost) + Submit (primary) buttons

### Pattern 8: Hover Action Reveal

**What:** Edit and delete icons on thread cards and reply items only appear on `group-hover`. Uses Tailwind `group` + `group-hover:opacity-100 opacity-0` pattern.

**When to use:** Thread card hover (pin/edit-synopsis), reply item hover (edit/delete — author only).

```tsx
// Container
<div className="relative group">
  {/* Content */}
  <div>...</div>
  {/* Hover actions */}
  <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
    <button aria-label="Edit synopsis" className="...">
      {/* inline SVG icon */}
    </button>
  </div>
</div>
```

### Pattern 9: Inline Synopsis Edit (Input Swap)

**What:** Clicking the synopsis text swaps it for a plain-text `<input>` pre-filled with the current synopsis. On blur/Enter: save. On Escape: cancel.

**When to use:** Synopsis edit on thread card.

```tsx
const [editingSynopsis, setEditingSynopsis] = useState(false);
const [draftSynopsis, setDraftSynopsis] = useState(thread.synopsis);

{editingSynopsis ? (
  <input
    autoFocus
    value={draftSynopsis}
    onChange={e => setDraftSynopsis(e.target.value)}
    onKeyDown={e => {
      if (e.key === 'Enter') handleSaveSynopsis();
      if (e.key === 'Escape') { setEditingSynopsis(false); setDraftSynopsis(thread.synopsis); }
    }}
    onBlur={handleSaveSynopsis}
    className="bg-transparent border-b border-[#EFECE7] text-[#EFECE7] text-sm w-full outline-none"
  />
) : (
  <span onClick={() => setEditingSynopsis(true)} className="cursor-text ...">
    {thread.synopsis}
  </span>
)}
```

### Anti-Patterns to Avoid

- **Separate replies collection:** Replies are embedded sub-documents on the Update document. Do not create a separate `replies` collection.
- **Dynamic Tailwind class strings:** Dynamic colors (e.g., author badge colors) must use `style={{ backgroundColor }}` not template-literal Tailwind classes — Tailwind v4 purges them at build time.
- **`{new: true}` in findByIdAndUpdate:** Use `returnDocument: 'after'` — `{new: true}` is deprecated and produces warnings.
- **Immediate GridFS upload on paste:** Upload happens on submit, not on paste. Local `File` object + object URL for preview; actual upload is deferred.
- **Re-uploading existing attachments on edit:** When editing a reply, only upload newly pasted images. Existing `file_id` references in the body are unchanged.
- **Calling recalculateIntensity() in Phase 3:** Phase 3 only upserts `activity_logs` via `recordManualActivity()`. The intensity recalculation is Phase 4 work.
- **Rendering synopsis as markdown:** Synopsis field is `plaintext` — render as plain text, not via MarkdownRenderer.
- **Allowing edit on [deleted] replies:** Once a reply is soft-deleted, the hover edit affordance must not appear.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| GFM markdown rendering | Custom markdown parser | `react-markdown` + `remark-gfm` | Tables, strikethrough, task lists, code highlighting — hundreds of edge cases |
| XSS sanitization | Custom HTML filter | `rehype-sanitize` | Whitelist-based sanitization; hand-rolled filters miss encoding exploits |
| In-memory MongoDB for tests | Mock objects | `mongodb-memory-server` (already installed) | Already in use across all Phase 2 tests; consistent pattern |
| Confirm dialog for soft-delete | Custom confirm UI | `ConfirmDialog.tsx` (already exists) | Already implements Cancel-focused default, Escape key, consistent styling |
| Toast feedback | Custom notification | `useToast` + `Toast.tsx` (already exists) | Already used throughout project |
| Author avatar display | Custom avatar component | `Avatar.tsx` (already exists) | Handles initials fallback + tag_color background with inline style (v4 purge-safe) |

**Key insight:** The component library is fully established from Phase 2. Phase 3 adds new components (`ThreadList`, `ThreadCard`, `ThreadModal`, `ReplyComposer`, `ReplyItem`, `MarkdownRenderer`) but relies on all existing primitives.

---

## Common Pitfalls

### Pitfall 1: MongoDB Sub-Document Update — Wrong Filter

**What goes wrong:** `Update.updateOne({ _id: threadId }, { $set: { 'replies.$.body': ... } })` throws because the positional `$` operator requires a matching condition in the filter.

**Why it happens:** MongoDB's positional operator `$` refers to the first element matching the query condition. Without `'replies._id': replyId` in the filter, MongoDB does not know which array element to target.

**How to avoid:** Always include both `_id: threadId` AND `'replies._id': replyId` in the filter when using the positional operator.

**Warning signs:** `The positional operator did not find the match needed from the query.` error from MongoDB.

### Pitfall 2: authorship.origin Immutability

**What goes wrong:** Code accidentally overwrites `authorship.origin` when editing a thread synopsis, changing a manual thread to appear auto-generated.

**Why it happens:** `$set` on the whole `authorship` object replaces all sub-fields. The Mongoose schema has `immutable: true` on `authorship.origin`, but raw `updateOne` calls bypass Mongoose middleware.

**How to avoid:** Always use dot notation for individual fields: `$set: { 'authorship.modified_by': editorId }`, never `$set: { authorship: { ... } }`. The Mongoose `immutable: true` only protects against `save()` calls, not raw `updateOne`.

### Pitfall 3: GridFS Streams Not Properly Closed

**What goes wrong:** GridFS upload or download streams cause memory leaks or hanging requests when errors occur.

**Why it happens:** GridFS uses Node.js streams. If the upload stream isn't properly piped and error-handled, connection pools can be exhausted.

**How to avoid:** Use stream pipeline with error handling:
```typescript
import { pipeline } from 'stream/promises';
const uploadStream = bucket.openUploadStream(filename, { contentType: mimeType });
await pipeline(readableStream, uploadStream);
const fileId = uploadStream.id.toString();
```
Always wrap in try/catch and abort the upload stream on error.

### Pitfall 4: Reply Pagination with Most-Recent-First Sort

**What goes wrong:** Pagination returns inconsistent results when new replies are added between page fetches, causing replies to shift pages.

**Why it happens:** Offset-based pagination (`skip`) is unstable when the underlying data changes. With most-recent-first sort, a new reply at page 1 pushes everything else one position down.

**How to avoid:** For Phase 3, this is acceptable (no real-time requirement). Use standard `skip`/`limit` with a note that cursor-based pagination is a future enhancement. 10 replies per page means most threads fit on 1 page anyway.

### Pitfall 5: Paste Event Fires on Non-Image Clipboard Data

**What goes wrong:** The `paste` event listener on the textarea triggers on ALL paste events, including plain text. The image upload code errors or attaches garbage data.

**Why it happens:** `ClipboardEvent.clipboardData.items` contains all types. The handler must filter for `item.type.startsWith('image/')` before treating it as an image attachment.

**How to avoid:**
```typescript
function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
  const items = Array.from(e.clipboardData.items);
  const imageItem = items.find(item => item.type.startsWith('image/'));
  if (!imageItem) return; // let default paste behavior run for text
  e.preventDefault();
  const file = imageItem.getAsFile();
  if (file) handleImageFile(file);
}
```

### Pitfall 6: Updated_at Not Bumped on Reply Add

**What goes wrong:** Threads don't re-sort by recent activity when replies are added, because `updated_at` on the Update document is not refreshed.

**Why it happens:** Mongoose `timestamps` auto-manages `updated_at` on `save()` but NOT on `updateOne()`. The sort query `{ is_pinned: -1, updated_at: -1 }` will be stale.

**How to avoid:** Explicitly set `updated_at: new Date()` in the `$set` of every reply mutation and thread update:
```typescript
await Update.updateOne(
  { _id: threadId },
  {
    $push: { replies: newReply },
    $set: { updated_at: new Date() },
  },
);
```

### Pitfall 7: Discard Changes Confirmation — Dirty State Tracking

**What goes wrong:** The "Discard changes?" confirmation dialog on reply edit cancel fires even when the user hasn't changed anything (e.g., clicked edit and immediately clicked cancel).

**Why it happens:** The dirty state is not tracked against the original value.

**How to avoid:** On entering edit mode, store `originalBody`. In the cancel handler, compare `currentDraftBody !== originalBody` before showing the confirmation dialog.

---

## Code Examples

### Reply Add — Full API Route Pattern

```typescript
// Source: withAuth pattern from code/src/lib/auth.ts; Update model from code/src/models/Update.ts
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import Update from '@/models/Update';
import mongoose from 'mongoose';

export const POST = withAuth(async (req, context, user) => {
  const { threadId } = await context.params;
  await connectDB();

  const body = await req.json();
  const newReply = {
    _id: new mongoose.Types.ObjectId(),
    author_id: user._id,
    body: body.body,
    attachments: body.attachments ?? [],
    created_at: new Date(),
    edited_at: null,
    edit_count: 0,
  };

  const thread = await Update.findByIdAndUpdate(
    threadId,
    {
      $push: { replies: newReply },
      $set: { updated_at: new Date() },
    },
    { returnDocument: 'after', new: false }, // use returnDocument:'after' not {new:true}
  );

  if (!thread) return NextResponse.json({ error: 'Thread not found' }, { status: 404 });

  // recordManualActivity — upsert activity_logs
  const today = new Date().toISOString().slice(0, 10);
  await recordManualActivity(thread.project_id.toString(), user._id.toString(), today);

  return NextResponse.json({ reply: newReply }, { status: 201 });
});
```

### MarkdownRenderer with attachment: Protocol

```typescript
// Source: TEAM-SYNC.md §3.3 Rich Text Support; react-markdown docs
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';

export function MarkdownRenderer({ body }: { body: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeSanitize]}
      components={{
        img({ src, alt }) {
          const resolvedSrc = src?.startsWith('attachment:')
            ? `/api/files/${src.slice('attachment:'.length)}`
            : src;
          return <img src={resolvedSrc} alt={alt ?? ''} className="max-w-lg w-full" />;
        },
      }}
    >
      {body}
    </ReactMarkdown>
  );
}
```

### Thread Sort Query

```typescript
// Source: TEAM-SYNC.md §5.5, Update model indexes
const threads = await Update.find({ project_id: projectId })
  .sort({ is_pinned: -1, updated_at: -1 })
  .lean<UpdateDocument[]>();
```

### Authorship Label Logic (UI)

```typescript
// Source: TEAM-SYNC.md §3.3 Authorship Rules table
function getAuthorshipLabel(thread: UpdateDocument, accounts: Map<string, string>): string {
  const origin = thread.authorship.origin; // 'auto' | 'manual'
  const modifiedBy = thread.authorship.modified_by;
  const authorId = thread.author_id;

  if (origin === 'auto') {
    if (!modifiedBy) return 'Auto-generated';
    const editorName = accounts.get(modifiedBy.toString()) ?? 'unknown';
    return `Auto-generated · Edited by ${editorName}`;
  } else {
    const authorName = authorId ? (accounts.get(authorId.toString()) ?? 'unknown') : 'unknown';
    if (!modifiedBy) return `Posted by ${authorName}`;
    if (modifiedBy.toString() === authorId?.toString()) return `Posted by ${authorName} · Edited`;
    const editorName = accounts.get(modifiedBy.toString()) ?? 'unknown';
    return `Posted by ${authorName} · Edited by ${editorName}`;
  }
}
```

---

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `{new: true}` in findByIdAndUpdate | `returnDocument: 'after'` | Mongoose 7+ deprecation | Eliminates deprecation warnings; already enforced in STATE.md decisions |
| `tailwind.config.ts` | `postcss.config.mjs` (no config file) | Tailwind v4 | Already established; no `@apply` with dynamic values |
| Separate replies collection | Embedded `replies[]` sub-documents on Update | v1 design decision | Simpler queries; no joins; positional operators for mutations |
| `dangerouslySetInnerHTML` for markdown | `react-markdown` + `rehype-sanitize` | React ecosystem shift | XSS protection built into the rendering pipeline |

**Deprecated/outdated:**
- `{new: true}` option: replaced by `returnDocument: 'after'` per project convention
- Dynamic Tailwind class strings: replaced by inline styles for dynamic color values (v4 purge safety)

---

## Open Questions

1. **`updated_at` on Update model uses Mongoose `timestamps` option**
   - What we know: The UpdateSchema has `timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }`. Mongoose auto-sets this on `save()` calls but NOT on `updateOne()`.
   - What's unclear: Whether any code path uses `update.save()` vs `Update.updateOne()`.
   - Recommendation: Always explicitly include `$set: { updated_at: new Date() }` in every `updateOne()` that modifies reply data or synopsis — don't rely on Mongoose auto-timestamps for raw updates.

2. **SSR data fetching strategy for threads**
   - What we know: `ProjectDetailClient.tsx` receives `initialProject` as a prop from `code/src/app/projects/[id]/page.tsx` (SSR). Threads section is added below.
   - What's unclear: Whether threads should be fetched SSR (in page.tsx and passed as props) or client-side (fetched in ThreadList on mount).
   - Recommendation: Fetch threads SSR in `page.tsx` and pass as `initialThreads` prop to `ProjectDetailClient` — consistent with how `initialProject` is handled. Client-side updates (add thread, add reply) update local state optimistically.

3. **GridFS file size limits**
   - What we know: MongoDB Atlas M0 has 512MB total storage. GridFS files count against this. Images are the primary consumers.
   - What's unclear: What per-image size limit to enforce.
   - Recommendation: Enforce a 5MB per-image limit in the upload endpoint (`size_bytes > 5_000_000` → 400 error). Add a constant `MAX_IMAGE_SIZE_BYTES = 5_000_000`. This is a discretionary decision not yet locked by user.

---

## Validation Architecture

### Test Framework

| Property | Value |
|----------|-------|
| Framework | Vitest ^4.1.0 |
| Config file | `code/vitest.config.ts` (exists) |
| Quick run command | `npm run test:run -- --reporter=verbose src/app/api/projects/[id]/updates` (from `code/`) |
| Full suite command | `npm run test:run` (from `code/`) |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| THRD-01 | GET /api/projects/:id/updates returns threads sorted pinned-first then updated_at desc | unit | `npm run test:run -- src/app/api/projects/\\[id\\]/updates/route.test.ts` | ❌ Wave 0 |
| THRD-02 | POST /api/projects/:id/updates creates manual thread, upserts activity_logs | unit | `npm run test:run -- src/app/api/projects/\\[id\\]/updates/route.test.ts` | ❌ Wave 0 |
| THRD-03 | POST /api/updates/:threadId/replies adds reply, bumps updated_at, upserts activity_logs | unit | `npm run test:run -- src/app/api/updates/\\[threadId\\]/replies/route.test.ts` | ❌ Wave 0 |
| THRD-04 | PATCH /api/updates/:threadId/replies/:replyId updates body, sets edited_at, increments edit_count, author-only | unit | `npm run test:run -- src/app/api/updates/\\[threadId\\]/replies/\\[replyId\\]/route.test.ts` | ❌ Wave 0 |
| THRD-05 | DELETE /api/updates/:threadId/replies/:replyId sets body=[deleted], clears attachments, author-only | unit | `npm run test:run -- src/app/api/updates/\\[threadId\\]/replies/\\[replyId\\]/route.test.ts` | ❌ Wave 0 |
| THRD-06 | PATCH /api/updates/:threadId/synopsis archives previous synopsis, updates authorship fields | unit | `npm run test:run -- src/app/api/updates/\\[threadId\\]/synopsis/route.test.ts` | ❌ Wave 0 |
| THRD-07 | authorship.origin cannot be changed by any update operation | unit | included in THRD-06 test file | ❌ Wave 0 |
| THRD-08 | POST /api/files uploads to GridFS, returns file_id + url; GET /api/files/:fileId serves bytes | unit | `npm run test:run -- src/app/api/files/route.test.ts` | ❌ Wave 0 |
| THRD-09 | MarkdownRenderer renders GFM and resolves attachment: src — visual/component test | manual-only | — | N/A — no jsdom; verify visually |
| THRD-10 | PATCH /api/updates/:threadId toggles is_pinned | unit | `npm run test:run -- src/app/api/updates/\\[threadId\\]/route.test.ts` | ❌ Wave 0 |

**Note on THRD-09:** The project's vitest config uses `environment: 'node'`, not jsdom. React component rendering tests would require additional setup. For Phase 3, MarkdownRenderer is verified manually and via integration (the reply body renders correctly end-to-end in the browser). API-side behavior (XSS sanitization at the rehype layer) cannot be unit-tested in a node environment without significant setup — mark as manual verification.

### Sampling Rate
- **Per task commit:** `npm run test:run -- [specific route test file]` (from `code/`)
- **Per wave merge:** `npm run test:run` (full suite, from `code/`)
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps

- [ ] `src/app/api/projects/[id]/updates/route.test.ts` — covers THRD-01, THRD-02
- [ ] `src/app/api/updates/[threadId]/route.test.ts` — covers THRD-10
- [ ] `src/app/api/updates/[threadId]/synopsis/route.test.ts` — covers THRD-06, THRD-07
- [ ] `src/app/api/updates/[threadId]/replies/route.test.ts` — covers THRD-03
- [ ] `src/app/api/updates/[threadId]/replies/[replyId]/route.test.ts` — covers THRD-04, THRD-05
- [ ] `src/app/api/files/route.test.ts` — covers THRD-08 (GridFS upload/serve)
- [ ] `src/lib/recordManualActivity.ts` — shared lib function extracted for reuse + testability

---

## Sources

### Primary (HIGH confidence)
- `code/src/models/Update.ts` — Update/thread schema, reply sub-documents, field names, Mongoose `immutable: true` on `authorship.origin`
- `TEAM-SYNC.md §3.3` — Thread schema, authorship rules, synopsis edit pattern, reply edit/soft-delete patterns, recordManualActivity(), GridFS storage spec, attachment protocol
- `TEAM-SYNC.md §7` — API endpoint contracts for updates, replies, files
- `code/src/lib/auth.ts` — `withAuth` HOF signature; all new routes use this pattern
- `code/src/components/ProjectDetailClient.tsx` — Integration point; threads section extends this component
- `code/src/components/ProjectModal.tsx` — Modal pattern to replicate for ThreadModal
- `code/src/app/api/projects/route.test.ts` — Vitest test pattern with MongoMemoryServer
- `code/vitest.config.ts` — Node environment, no jsdom
- `code/package.json` — Installed packages (react-markdown NOT yet installed)
- `.planning/phases/02-projects-tags/02-UI-SPEC.md` — Full design system spec: tokens, typography, component patterns, interaction patterns

### Secondary (MEDIUM confidence)
- `.planning/STATE.md` — Architectural decisions: `returnDocument:'after'`, inline styles for dynamic colors, Tailwind v4 constraints
- `.planning/REQUIREMENTS.md` — THRD-01 through THRD-10 requirement text

---

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — verified against existing package.json and TEAM-SYNC.md spec
- Architecture: HIGH — patterns traced directly to Update.ts model and existing codebase
- Pitfalls: HIGH — drawn from spec warnings (TEAM-SYNC.md ⚠️ callouts) and STATE.md decisions
- Test infrastructure: HIGH — vitest config and existing test patterns confirmed in codebase

**Research date:** 2026-03-16
**Valid until:** 2026-04-16 (stable dependencies, internal spec is authoritative)
