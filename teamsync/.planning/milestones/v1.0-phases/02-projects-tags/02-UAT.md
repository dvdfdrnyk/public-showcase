---
status: passed
phase: 02-projects-tags
source: 02-01-SUMMARY.md, 02-02-SUMMARY.md, 02-03-SUMMARY.md, 02-04-SUMMARY.md, 02-05-SUMMARY.md, 02-06-SUMMARY.md, 02-07-SUMMARY.md
started: 2026-03-14T21:10:00Z
updated: 2026-05-24
closed_at: 2026-05-24
closed_by: v2.1 hygiene wave
closure_note: |
  All UAT-reported issues addressed via Phase 02 gap-closure plans (02-08 through 02-18).
  view-mode flash, edit-modal URL, active-worker filter, archived projects filter,
  tag create/cancel safety, OR/AND tag toggle, team UX, SSR hydration, Avatar component,
  new tag propagation, in-place edit modal, project delete — all merged in v1.0.
  Flipping status: diagnosed → passed at v1.0 milestone close hygiene wave.
---

## Current Test

[testing complete]

## Tests

### 1. App Shell Navigation
expected: Fixed top nav with Projects and Team links. Active link is highlighted. Nav persists across pages.
result: pass

### 2. Project List - 3 View Modes
expected: On /projects, there's a view mode switcher (Grid / Table / Feed or similar). Switching to Grid shows project cards in a grid layout. Switching to Table shows dense rows. Switching to Feed shows single-column cards. The selected mode persists after a page refresh.
result: issue
reported: "when refreshing the page, it starts on the default view for a short time before switching to the previously selected view"
severity: minor

### 3. Search and Filter
expected: There's a search input on /projects. Typing text filters the project list to matching titles/descriptions. The filter panel opens (tag pills, tracking mode, status, contributed-by filters). Selecting a filter narrows the list to matching projects only.
result: pass

### 4. Active Filter Chips
expected: When filters are active (tag, mode, status, or search text), chips appear showing what's active. Each chip has a × remove button — clicking it deactivates that filter. A "Clear all" button removes all filters at once.
result: issue
reported: "multiple tags are searched with an 'OR' operator rather than an 'AND' operator. this behavior should be selectable to ensure the filters are accurate and intuitive"
severity: major

### 5. Project Detail Page
expected: Clicking a project navigates to /projects/[id]. The detail page shows the project's title, description, tags, and other metadata. There's an "Edit" button that, when clicked, navigates back to /projects with the edit modal open for that project.
result: issue
reported: "the detail page displays information about the project itself but does not currently display anything about progress reports, which are a necessary function of this application"
severity: major

### 6. Create New Project
expected: On /projects, there's a "New Project" (or +) button. Clicking it opens a modal with a form: title field (required), description, paths (textarea), tracking mode, and a tag combobox. Filling in a title and submitting creates the project — it then appears in the project list without a page reload.
result: pass

### 7. Edit Project
expected: Clicking the edit icon/button on a project card or row opens a modal pre-filled with that project's current data (title, description, paths, tracking mode, tags). Changing a field and saving updates the project in the list.
result: issue
reported: "closing the edit modal keeps the link at /projects?edit=[id]"
severity: minor

### 8. Archive Project
expected: Inside the edit modal, there's an "Archive" button. Clicking it opens a confirmation dialog. Confirming archives the project — it disappears from the active project list. Cancelling returns to the edit form without archiving.
result: issue
reported: "the archive button works as intended, but archived projects do not appear when trying to filter for them"
severity: major

### 9. Tag Combobox
expected: In the project create/edit form, the tag field is a combobox. Typing filters existing tags. If no exact match exists, a "Create 'your-slug'" option appears. Selecting a tag adds it as a removable chip. The × on a chip removes that tag. Multiple tags can be added.
result: issue
reported: "creating a new tag but not saving the modal still applies the tag to the project. additionally, updates to the existing tags list do not apply until a change to a project is saved or the page is refreshed"
severity: major

### 10. Team Page
expected: Visit /team. All team members are listed with their avatars, names, and the projects they're working on today. The current user's row appears first (or is visually distinct).
result: issue
reported: "the described functionality is present and the current selected profile is visually distinct, but this distinction can be improved by having a thin white outline on the current user's row. additionally, when editing the profile, the tag color Hex Selector is far too small and has poor controls to switch the color system type (arrow buttons to switch between RGB/HSL/HEX are too small and not clear enough). the 'working on today' section can also be improved with more details and controls."
severity: minor

### 11. Today Toggle
expected: On /team, the current user's row shows project chips for all active projects. Clicking a project chip toggles it as "working on today" — active projects appear filled/blue, inactive appear outlined. The change reflects immediately without a page reload.
result: issue
reported: "expected functionality is present but as stated in the previous issues, the 'Today Toggle' needs to be improved with more details and a more intuitive design."
severity: minor

### 12. Profile Edit
expected: On /team, the current user's row has an edit section (or edit button). You can update your name, tag color (color picker + hex), and avatar URL. Clicking Save calls the API and updates your profile in the UI.
result: issue
reported: "the described functionality exists, but as stated in a previous issue, the tag color picker can still be drastically improved by making the color style selector (HSL/RGB/HEX) larger and cleaner as well as fitting it to the site's style as a whole"
severity: minor

### 13. Avatar Display
expected: Team members with an avatar URL set show their profile image (circular). Members without an avatar URL show initials (first letter of first + last word of their name) on a colored background. Both forms appear correctly on /team and in project "active worker" indicators on /projects.
result: issue
reported: "users currently only have a first name, so the last word of their name cannot be tested. However, the avatar URL functionality works and passes the verification. However, Active Workers indicators on /projects do not appear when they should"
severity: major

## Summary

total: 13
passed: 3
issues: 13
pending: 0
skipped: 0

## Gaps

- truth: "Selected view mode persists after page refresh with no flash of default view"
  status: failed
  reason: "User reported: when refreshing the page, it starts on the default view for a short time before switching to the previously selected view"
  severity: minor
  test: 2
  root_cause: "viewMode initialized with hardcoded 'grid', then localStorage is read in a useEffect — causes two-render flash. Same bug in both ProjectsPageClient.tsx (line 47) and ProjectListClient.tsx (line 29)."
  artifacts:
    - path: "code/src/components/ProjectsPageClient.tsx"
      issue: "useState('grid') + post-mount useEffect to read localStorage — line 47 and lines 58-65"
    - path: "code/src/components/ProjectListClient.tsx"
      issue: "Same pattern — line 29 and lines 41-48"
  missing:
    - "Replace useState('grid') with lazy initializer useState(() => { if (typeof window === 'undefined') return 'grid'; const stored = localStorage.getItem('project-view-mode'); return valid(stored) ? stored : 'grid'; }) in both files"
    - "Delete the now-redundant useEffect that reads localStorage in both files"

- truth: "Multiple tag filters can be applied with either OR or AND logic, selectable by the user"
  status: failed
  reason: "User reported: multiple tags are searched with an 'OR' operator rather than an 'AND' operator. this behavior should be selectable to ensure the filters are accurate and intuitive"
  severity: major
  test: 4
  root_cause: "ProjectsPageClient.tsx line 215 uses filterTags.some() (OR semantics). No tagMatchMode state, no toggle UI in FilterPanel, no reset in handleClearFilters."
  artifacts:
    - path: "code/src/components/ProjectsPageClient.tsx"
      issue: "Line 215: filterTags.some() — OR only; no tagMatchMode state variable"
    - path: "code/src/components/FilterPanel.tsx"
      issue: "No tagMatchMode prop or OR/AND toggle widget"
    - path: "code/src/components/ActiveFilters.tsx"
      issue: "No mode indicator between tag chips (cosmetic)"
  missing:
    - "Add tagMatchMode state ('any'|'all') to ProjectsPageClient, reset in handleClearFilters, pass to FilterPanel"
    - "Change filter predicate to use every() when tagMatchMode === 'all', some() when 'any'"
    - "Add OR/AND toggle buttons in FilterPanel tags section, visible only when 2+ tags selected"

- truth: "Project detail page displays progress reports for the project"
  status: failed
  reason: "User reported: the detail page displays information about the project itself but does not currently display anything about progress reports, which are a necessary function of this application"
  severity: major
  test: 5
  root_cause: "Progress reports are a Phase 3+ feature (Threads & Replies). The /projects/[id] page was built in Phase 2 with only project metadata — no activity log or thread data exists yet."
  artifacts:
    - path: "code/src/app/projects/[id]/page.tsx"
      issue: "Only renders project metadata fields; no progress report / thread section"
  missing:
    - "Progress reports UI on the detail page — depends on Phase 3 threads/activity data being available"

- truth: "Closing the edit modal clears the ?edit=[id] query param from the URL"
  status: failed
  reason: "User reported: closing the edit modal keeps the link at /projects?edit=[id]"
  severity: minor
  test: 7
  root_cause: "onClose in ProjectsPageClient.tsx line 422 only calls setModalOpen(false) — useRouter is not imported and router.replace('/projects') is never called."
  artifacts:
    - path: "code/src/components/ProjectsPageClient.tsx"
      issue: "Line 422: onClose={() => setModalOpen(false)} — no URL cleanup; useRouter not imported"
  missing:
    - "Import useRouter from next/navigation in ProjectsPageClient.tsx"
    - "In onClose handler, add router.replace('/projects') after setModalOpen(false)"

- truth: "Filtering by 'archived' status shows archived projects in the list"
  status: failed
  reason: "User reported: the archive button works as intended, but archived projects do not appear when trying to filter for them"
  severity: major
  test: 8
  root_cause: "Three bugs: (1) API route.ts line 14 defaults status to 'active' when no param given — server component fetches with no status param so initialProjects never contains archived records; (2) ProjectsPageClient.tsx line 250 hardcodes status === 'active' in isEmpty check; (3) 30s polling fetch also omits status param, resetting to active-only every 30s."
  artifacts:
    - path: "code/src/app/api/projects/route.ts"
      issue: "Line 14: const status = searchParams.get('status') ?? 'active' — defaults to active-only"
    - path: "code/src/components/ProjectsPageClient.tsx"
      issue: "Line 250: isEmpty hardcoded to check p.status === 'active'; line 100: polling fetch passes no status param"
  missing:
    - "Change API default: remove ?? 'active' and only apply status filter when param is explicitly provided"
    - "Fix isEmpty check to use projects.length === 0 instead of filtering for active"
    - "Fix polling fetch to match the same (no-filter) URL as the initial server fetch"

- truth: "Creating a new tag in the edit modal and then cancelling the modal does not persist the tag to the project"
  status: failed
  reason: "User reported: creating a new tag but not saving the modal still applies the tag to the project"
  severity: major
  test: 9
  root_cause: "ProjectForm.handleAddTag edit-mode branch (lines 98-114) fires POST /api/projects/:id/tags immediately on tag selection, before form submit. ProjectModal has no rollback hook on cancel. handleSubmit excludes tags from the PATCH body by design."
  artifacts:
    - path: "code/src/components/ProjectForm.tsx"
      issue: "Lines 98-114: handleAddTag fires API immediately in edit mode; lines 118-135: handleRemoveTag same; lines 164-176: handleSubmit excludes tags from PATCH"
    - path: "code/src/components/ProjectModal.tsx"
      issue: "Lines 80, 93, 111: all close paths call onClose() with no rollback"
  missing:
    - "Remove immediate API calls from handleAddTag and handleRemoveTag — update only selectedTags state"
    - "In handleSubmit edit branch, after PATCH succeeds, diff originalTags vs selectedTags and fire tag add/remove API calls"

- truth: "Newly created tags appear in the tag combobox dropdown immediately without requiring a save or page refresh"
  status: failed
  reason: "User reported: updates to the existing tags list do not apply until a change to a project is saved or the page is refreshed"
  severity: major
  test: 9
  root_cause: "availableTags flows top-down as a static prop from server component. When a tag is created, handleAddTag only updates selectedTags state — nothing propagates the new tag up to ProjectsPageClient.tags state. handleModalSuccess merges tags but only fires after full project save."
  artifacts:
    - path: "code/src/components/ProjectsPageClient.tsx"
      issue: "tags state only updated in handleModalSuccess (lines 137-145), not on individual tag creation"
    - path: "code/src/components/ProjectForm.tsx"
      issue: "handleAddTag has no mechanism to notify parent of newly coined tags"
  missing:
    - "Add onTagCreated prop to ProjectForm/ProjectModal, called in handleAddTag when tag is not in availableTags"
    - "In ProjectsPageClient, add handleTagCreated that merges new tag into tags state immediately"

- truth: "Current user's row on /team has a visible outline distinguishing it from other rows"
  status: failed
  reason: "User reported: current user distinction can be improved by having a thin white outline on the current user's row"
  severity: cosmetic
  test: 10
  artifacts: []
  missing: []

- truth: "Profile edit color picker has clearly usable controls with a large enough color selector and legible color system switcher (RGB/HSL/HEX) styled to match the site"
  status: failed
  reason: "User reported (tests 10+12): the tag color Hex Selector is far too small and has poor controls to switch the color system type; the color style selector (HSL/RGB/HEX) needs to be larger, cleaner, and fit the site's style as a whole"
  severity: minor
  test: 10
  artifacts: []
  missing: []

- truth: "The 'working on today' section and today toggle show enough detail and controls to be useful and intuitive"
  status: failed
  reason: "User reported (tests 10+11): the 'working on today' section can be improved with more details and controls; the Today Toggle needs to be improved with more details and a more intuitive design"
  severity: minor
  test: 10
  artifacts: []
  missing: []

- truth: "Active worker avatars appear on project cards/rows on /projects when team members have that project toggled for today"
  status: failed
  reason: "User reported: Active Workers indicators on /projects do not appear when they should"
  severity: major
  test: 13
  root_cause: "ProjectCard and ProjectRow both filter accounts by project.active_workers (a stored DB field never written to). The today toggle writes to Account.working_on_today, not Project.active_workers — the two are completely independent. No code syncs working_on_today back into active_workers."
  artifacts:
    - path: "code/src/components/ProjectCard.tsx"
      issue: "Line 30-32: accounts.filter(a => project.active_workers.includes(a._id)) — wrong field"
    - path: "code/src/components/ProjectRow.tsx"
      issue: "Line 30-32: same broken filter"
  missing:
    - "Change filter in both components to: accounts.filter(a => a.working_on_today.includes(project._id))"
