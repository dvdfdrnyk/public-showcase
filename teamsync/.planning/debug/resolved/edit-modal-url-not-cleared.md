---
status: resolved
trigger: "Closing the edit modal leaves ?edit=[id] in the browser URL. It should be cleared when the modal is closed."
created: 2026-03-14T00:00:00Z
updated: 2026-03-14T00:00:00Z
---

## Current Focus

hypothesis: onClose handler only calls setModalOpen(false) and never clears the ?edit= query param from the URL
test: read onClose prop passed to ProjectModal and trace what happens when modal closes
expecting: no router.replace or window.history call present
next_action: DONE - root cause confirmed, fix identified

## Symptoms

expected: Closing the edit modal (cancel or save) reverts URL to /projects with no query params
actual: URL retains ?edit=[id] after modal is closed
errors: none (silent URL staleness)
reproduction: Navigate to /projects?edit=<some-id>, modal opens, close the modal - URL still shows ?edit=<id>
started: always present - feature was never implemented

## Eliminated

- hypothesis: ProjectModal itself might be manipulating the URL on close
  evidence: onClose is a prop callback - the modal just calls it; URL management is the caller's responsibility
  timestamp: 2026-03-14T00:00:00Z

## Evidence

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectsPageClient.tsx line 422
  found: onClose={() => setModalOpen(false)} - only updates local React state, no URL manipulation
  implication: the ?edit= query param is never removed from the URL when the modal closes

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectsPageClient.tsx lines 68-77
  found: useEffect reads editProjectId prop once on mount to open the edit modal, but there is no corresponding cleanup
  implication: no mechanism exists to clear the URL param after the modal opens

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectsPageClient.tsx - import list (lines 1-9)
  found: useRouter is NOT imported from next/navigation; no router instance exists in this component
  implication: router.replace('/projects') cannot be called without first importing and instantiating useRouter

- timestamp: 2026-03-14T00:00:00Z
  checked: projects/page.tsx lines 46-50
  found: searchParams.edit is read server-side and passed as editProjectId prop; this is correct
  implication: the server page is fine; the fix belongs entirely in the client component

## Resolution

root_cause: >
  In ProjectsPageClient.tsx, the onClose callback passed to ProjectModal (line 422) only calls
  setModalOpen(false). It never calls router.replace('/projects') or any equivalent to remove the
  ?edit= query param from the URL. Additionally, useRouter is not imported, so no routing mechanism
  exists in the component at all.

fix: >
  1. Import useRouter from 'next/navigation' at the top of ProjectsPageClient.tsx.
  2. Instantiate the router: const router = useRouter();
  3. Change the onClose prop to also call router.replace('/projects'):
     onClose={() => { setModalOpen(false); router.replace('/projects'); }}
  Optionally, extract this into a named handleModalClose function for readability.

files_changed:
  - code/src/components/ProjectsPageClient.tsx
