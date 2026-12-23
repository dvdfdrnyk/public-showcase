---
phase: 3
slug: threads-and-replies
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-03-16
---

# Phase 3 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | Vitest ^4.1.0 |
| **Config file** | `code/vitest.config.ts` (exists from Phase 1) |
| **Quick run command** | `npm run test:run -- src/app/api/projects/\\[id\\]/updates/route.test.ts` |
| **Full suite command** | `npm run test:run` |
| **Estimated runtime** | ~20 seconds |

---

## Sampling Rate

- **After every task commit:** Run `npm run test:run -- [specific route test file]` (from `code/`)
- **After every plan wave:** Run `npm run test:run` (full suite, from `code/`)
- **Before `/gsd:verify-work`:** Full suite must be green
- **Max feedback latency:** ~20 seconds

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|-----------|-------------------|-------------|--------|
| 03-W0-01 | Wave 0 | 0 | THRD-01, THRD-02 | unit | `npm run test:run -- src/app/api/projects/\\[id\\]/updates/route.test.ts` | ❌ W0 | ⬜ pending |
| 03-W0-02 | Wave 0 | 0 | THRD-10 | unit | `npm run test:run -- src/app/api/updates/\\[threadId\\]/route.test.ts` | ❌ W0 | ⬜ pending |
| 03-W0-03 | Wave 0 | 0 | THRD-06, THRD-07 | unit | `npm run test:run -- src/app/api/updates/\\[threadId\\]/synopsis/route.test.ts` | ❌ W0 | ⬜ pending |
| 03-W0-04 | Wave 0 | 0 | THRD-03 | unit | `npm run test:run -- src/app/api/updates/\\[threadId\\]/replies/route.test.ts` | ❌ W0 | ⬜ pending |
| 03-W0-05 | Wave 0 | 0 | THRD-04, THRD-05 | unit | `npm run test:run -- src/app/api/updates/\\[threadId\\]/replies/\\[replyId\\]/route.test.ts` | ❌ W0 | ⬜ pending |
| 03-W0-06 | Wave 0 | 0 | THRD-08 | unit | `npm run test:run -- src/app/api/files/route.test.ts` | ❌ W0 | ⬜ pending |
| 03-xx-THRD-09 | — | manual | THRD-09 | manual | — | N/A | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `src/app/api/projects/[id]/updates/route.test.ts` — stubs for THRD-01 (GET sorted threads), THRD-02 (POST create manual thread + activity_logs upsert)
- [ ] `src/app/api/updates/[threadId]/route.test.ts` — stubs for THRD-10 (PATCH toggle is_pinned)
- [ ] `src/app/api/updates/[threadId]/synopsis/route.test.ts` — stubs for THRD-06 (PATCH synopsis archives history), THRD-07 (origin immutable)
- [ ] `src/app/api/updates/[threadId]/replies/route.test.ts` — stubs for THRD-03 (POST add reply, bump updated_at, upsert activity_logs)
- [ ] `src/app/api/updates/[threadId]/replies/[replyId]/route.test.ts` — stubs for THRD-04 (PATCH edit reply: body, edited_at, edit_count, author-only), THRD-05 (DELETE soft-delete: body=[deleted], attachments cleared, author-only)
- [ ] `src/app/api/files/route.test.ts` — stubs for THRD-08 (POST GridFS upload returns file_id+url, GET serves bytes)
- [ ] `src/lib/recordManualActivity.ts` — shared lib function (extracted for reuse + unit testability)

*Framework already installed — no install step needed.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| MarkdownRenderer renders GFM and resolves `attachment:` src in reply body | THRD-09 | vitest runs in node env (no jsdom); visual/component rendering not automatable | Create reply with markdown (bold, code block, list), paste image → confirm attachment renders inline at max-w-lg |
| Thread cards expand inline on click | THRD-01 | DOM interaction / CSS transition | Click collapsed thread card → body + replies appear below header |
| Reply composer always visible at bottom of expanded thread | THRD-03 | Visual layout | Expand thread → confirm textarea visible without extra click |
| Hover actions appear on thread card (pin + edit-synopsis icons) | THRD-06, THRD-10 | CSS hover state | Hover thread card → confirm icons appear; mouse-out → confirm hidden |
| Hover actions appear on reply (edit + delete, author-only) | THRD-04, THRD-05 | CSS hover state + auth check | As author: hover reply → confirm both icons; as other user → confirm no icons |
| Image paste adds thumbnail row + inline attachment tag in textarea | THRD-08 | Clipboard API / browser-only | Paste image into reply composer → thumbnail appears + `attachment:<placeholder>` inserted at cursor |
| Max 3 images per reply shows toast error on 4th paste | THRD-08 | Browser clipboard limit enforcement | Paste 4 images → 4th rejected + toast "Max 3 images per reply" |
| Synopsis inline edit saves and shows history popover | THRD-06 | DOM interaction | Click synopsis → edit in-place → save → hover history icon → see previous value |
| "Discard changes?" confirm appears only if reply text was modified | THRD-04 | Conditional dialog | Edit reply, change text, click Cancel → ConfirmDialog appears; edit reply, change nothing, click Cancel → immediately restored |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 20s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
