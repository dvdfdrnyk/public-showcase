---
status: resolved
trigger: "After creating a new tag in the TagCombobox, the available tags list in the combobox doesn't update to include the new tag until the user saves a project or refreshes the page."
created: 2026-03-14T00:00:00Z
updated: 2026-03-14T00:00:00Z
---

## Current Focus

hypothesis: confirmed — see Resolution
test: n/a
expecting: n/a
next_action: report findings

## Symptoms

expected: Newly created tags appear in the TagCombobox dropdown immediately after creation
actual: New tags only appear in the dropdown after the user saves a project (form submit) or does a full page refresh
errors: none — silent data-staleness bug
reproduction: Open "New Project" modal, type a new tag name, click "Create '...' tag", clear the input, reopen dropdown — the new tag is absent
started: unknown / always been this way

## Eliminated

- hypothesis: TagCombobox manages its own tag list internally and forgets new entries
  evidence: TagCombobox has no internal tag state — availableTags is a pure prop, filtered and rendered directly (lines 29-34 TagCombobox.tsx)
  timestamp: 2026-03-14T00:00:00Z

- hypothesis: ProjectsPageClient never initialises a mutable tags list
  evidence: Line 39 of ProjectsPageClient.tsx: `const [tags, setTags] = useState<AllTag[]>(availableTags);` — it does hold mutable state
  timestamp: 2026-03-14T00:00:00Z

## Evidence

- timestamp: 2026-03-14T00:00:00Z
  checked: page.tsx (server component)
  found: Fetches /api/tags at request time, passes result as `availableTags` prop to ProjectsPageClient. Never re-fetches client-side.
  implication: The server-fetched list is the seed; client-side state must be maintained from that point on.

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectsPageClient.tsx line 39
  found: `const [tags, setTags] = useState<AllTag[]>(availableTags);` — mutable state exists.
  implication: Tags can be updated in-memory without a page reload.

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectsPageClient.tsx lines 231/234
  found: `tagsForModal = tags.map(t => ({ slug: t._id, label: t.label }))` — derived from the live `tags` state and passed to ProjectModal.
  implication: If `tags` state is updated, ProjectModal receives fresh data on next render.

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectModal.tsx line 103-114
  found: ProjectModal receives `availableTags` and passes it directly to ProjectForm via prop. No local state copy is made.
  implication: ProjectModal is a transparent pipe — when its parent re-renders with new tags, the prop flows through unchanged.

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectForm.tsx lines 35-43 and TagCombobox render at line 332
  found: ProjectForm receives `availableTags` prop and passes it straight to TagCombobox as `availableTags={availableTags}`. No local state copy.
  implication: TagCombobox sees whatever ProjectForm's parent passes. A change in ProjectsPageClient.tags will flow all the way down.

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectForm.tsx handleAddTag (lines 92-116)
  found: When a tag is "created" via TagCombobox, handleAddTag fires. It only calls `setSelectedTags` — it does NOT call any callback that propagates the new tag upward to ProjectsPageClient.
  implication: The new tag is recorded in selectedTags (so it renders as a chip) but the availableTags list held in ProjectsPageClient.tags is never updated until onSuccess fires.

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectsPageClient.tsx handleModalSuccess (lines 137-160)
  found: After form submit, handleModalSuccess runs and calls setTags, merging new tags from `updated.tags` into the local tags state (lines 139-145). THIS is where the available list finally updates.
  implication: The update is deferred to after the entire project is saved. Inside the same open modal session, availableTags remains stale.

- timestamp: 2026-03-14T00:00:00Z
  checked: TagCombobox.tsx handleCreate (lines 46-49)
  found: `onAdd({ slug: normalizedInput, label: inputValue.trim() })` — fires onAdd upward to ProjectForm.handleAddTag. No other side-effect.
  implication: The tag object exists only in selectedTags; nothing informs availableTags.

## Resolution

root_cause: |
  availableTags flows one-way from server -> ProjectsPageClient (state) -> ProjectModal (prop) ->
  ProjectForm (prop) -> TagCombobox (prop). When the user creates a new tag, TagCombobox calls
  onAdd, which resolves in ProjectForm.handleAddTag and updates selectedTags only.
  No callback propagates the newly created tag back up to ProjectsPageClient to update its
  `tags` state. That update only happens in handleModalSuccess, which runs after the project is
  saved. During the same open-modal session the availableTags prop received by TagCombobox
  remains the original server-fetched list, so the new tag never appears in the dropdown.

fix: |
  Add an `onTagCreated` callback prop (or equivalent) that lets ProjectForm notify
  ProjectsPageClient when a brand-new tag is coined. ProjectsPageClient merges it into `tags`
  state immediately, causing tagsForModal to update, which flows down to TagCombobox before
  the user even saves.

  Minimal change surface:

  1. ProjectsPageClient: add handler
       function handleTagCreated(tag: { slug: string; label: string }) {
         setTags(prev => {
           if (prev.some(t => t._id === tag.slug)) return prev;
           return [...prev, { _id: tag.slug, label: tag.label }];
         });
       }
     Pass it to ProjectModal: onTagCreated={handleTagCreated}

  2. ProjectModal: accept onTagCreated prop, forward it to ProjectForm.

  3. ProjectForm: accept onTagCreated prop; in handleAddTag, after a new tag is
     added to selectedTags, call onTagCreated(tag) when the tag did not already
     exist in availableTags.

  4. No changes to TagCombobox or the server component needed.

verification: diagnosis confirmed via full trace — no code change applied in this session
files_changed: []
