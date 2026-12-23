---
status: resolved
trigger: "In the project edit modal, creating a new tag via the TagCombobox calls the API immediately. If the user cancels the modal, the tag is already applied."
created: 2026-03-14T00:00:00Z
updated: 2026-05-24
resolved_at: 2026-05-24
resolved_in: 66e005c
resolution_note: "feat(02-10): defer tag API calls to form submit + add onTagCreated prop — TagCombobox no longer writes on selection; tag mutations only persist on save. Archived in v2.1 hygiene wave."
---

## Current Focus

hypothesis: confirmed — handleAddTag in edit mode fires POST /api/projects/:id/tags on tag select/create, before the form is submitted, with no rollback on cancel
test: code reading
expecting: n/a — confirmed
next_action: n/a — diagnosis complete

## Symptoms

expected: Tag additions in edit mode should only persist when the user clicks "Save changes"
actual: Tag is written to the DB the moment the user selects or creates it in the TagCombobox dropdown, even if they immediately close/cancel the modal
errors: none (silent — the mutation just happens)
reproduction: Open edit modal for any project → type a new tag name → click "Create 'x' tag" → click × or Cancel → tag appears on the project
started: by design (intentional but incorrect implementation)

## Eliminated

(none — root cause confirmed on first pass)

## Evidence

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectForm.tsx handleAddTag (lines 92-116)
  found: |
    edit-mode branch (line 98-114) fires
    `fetch(`/api/projects/${project._id}/tags`, { method: 'POST', ... })`
    immediately on every call to onAdd, which is triggered by
    TagCombobox.handleSelectExisting / handleCreate on mousedown.
    There is no staging — the call happens before handleSubmit runs.
  implication: Every tag selection/creation in edit mode is a live DB write.

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectForm.tsx handleSubmit edit-mode branch (lines 164-176)
  found: |
    The PATCH body for edit mode deliberately excludes tags:
    `{ title, description, tracking_mode, paths }` — no `tags` key.
    Tags are expected to have been written by the live tag endpoints already.
  implication: Confirms the design: tag mutations in edit mode are entirely out-of-band from form submit.

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectModal.tsx onCancel / onClose (lines 80, 93, 111)
  found: |
    All three close paths (backdrop click, × button, Cancel button)
    simply call `onClose()` with no pre-close hook, no rollback, and
    no awareness of pending tag mutations.
  implication: There is zero rollback path when the modal is dismissed.

- timestamp: 2026-03-14T00:00:00Z
  checked: api/projects/[id]/tags/route.ts + lib/tags.ts addTagToProject
  found: |
    POST handler calls addTagToProject which does:
    1. Normalise slug
    2. $addToSet { tags: { slug, label } } directly on the Project document
    No draft/staging concept exists at the DB layer.
  implication: The write is atomic and immediate; nothing in the backend defers it.

## Resolution

root_cause: |
  ProjectForm.handleAddTag (edit-mode branch, lines 98-114) fires
  `POST /api/projects/:id/tags` synchronously on every tag selection or
  creation inside the TagCombobox, bypassing the form submit lifecycle.
  ProjectModal has no cancel hook that could roll back these mutations,
  so any tag a user touches before cancelling is permanently written.

fix: |
  Minimal fix — defer tag mutations to form submit (option A):

  1. ProjectForm.tsx — handleAddTag:
     Remove the edit-mode fetch branch. Treat both modes identically:
     just update local selectedTags state. Tracking additions vs
     removals against the original tag set can be done with two
     derived sets: tagsToAdd and tagsToRemove.

  2. ProjectForm.tsx — handleRemoveTag:
     Same: remove the edit-mode fetch, update only local state.

  3. ProjectForm.tsx — handleSubmit edit branch:
     After the PATCH succeeds, fire the tag diff calls:
       - POST /api/projects/:id/tags for each tag in tagsToAdd
       - DELETE /api/projects/:id/tags/:slug for each tag in tagsToRemove
     This keeps all mutations atomic to the "Save changes" action.

  No changes required in TagCombobox or ProjectModal.

  Alternative (option B — rollback on cancel) requires tracking every
  live API call made during the session and reversing them on onClose.
  This is strictly more complex and error-prone; option A is the
  minimal correct fix.

files_changed: []
