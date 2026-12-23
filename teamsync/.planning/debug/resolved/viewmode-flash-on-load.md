---
status: resolved
trigger: "On page load/refresh, the project list briefly shows the default view mode before switching to the localStorage-persisted view mode, causing a visual flash."
created: 2026-03-14T00:00:00Z
updated: 2026-03-14T00:00:00Z
---

## Current Focus

hypothesis: confirmed - viewMode is hardcoded to 'grid' then overwritten in useEffect after first paint
test: read both component files for useState/useEffect pattern around viewMode
expecting: lazy initializer would fix it by reading localStorage before first render
next_action: complete - root cause confirmed, fix identified

## Symptoms

expected: persisted view mode applied on first render with no flash
actual: grid layout briefly flashes before switching to the persisted mode (e.g. table or list)
errors: none
reproduction: set view mode to table or list, refresh the page
started: always present (architectural issue, not a regression)

## Eliminated

- hypothesis: bug only in one component
  evidence: both ProjectsPageClient.tsx and ProjectListClient.tsx have the identical pattern
  timestamp: 2026-03-14T00:00:00Z

## Evidence

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectsPageClient.tsx line 47
  found: const [viewMode, setViewMode] = useState<ViewMode>('grid');
  implication: hardcoded 'grid' default causes the initial render to always use grid

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectsPageClient.tsx lines 58-65
  found: useEffect(() => { localStorage.getItem('project-view-mode') ... setViewMode(stored) }, [])
  implication: localStorage is read AFTER mount, after first paint - this is the cause of the flash

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectListClient.tsx line 29
  found: const [viewMode, setViewMode] = useState<ViewMode>('grid');
  implication: same hardcoded default in the legacy/alternate component

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectListClient.tsx lines 41-48
  found: identical useEffect pattern reading localStorage after mount
  implication: same flash bug duplicated in both components

## Resolution

root_cause: Both components initialize viewMode with a hardcoded 'grid' literal as the useState argument, then a useEffect reads localStorage and calls setViewMode after the component has already painted once. React renders synchronously with the initial state value before any effects run, so the user sees grid briefly before the corrected mode is applied.

fix: Replace the static 'grid' argument with a lazy initializer function that reads localStorage on the very first call - before the first render. The typeof window guard keeps it SSR-safe.

  ProjectsPageClient.tsx line 47:
    BEFORE: const [viewMode, setViewMode] = useState<ViewMode>('grid');
    AFTER:  const [viewMode, setViewMode] = useState<ViewMode>(() => {
              if (typeof window === 'undefined') return 'grid';
              const stored = localStorage.getItem('project-view-mode');
              return (stored === 'grid' || stored === 'table' || stored === 'list') ? stored : 'grid';
            });

  Then delete the load-persisted-view-mode useEffect (lines 58-65) - it is no longer needed.

  Apply the identical change to ProjectListClient.tsx lines 29 and 41-48.

verification: root cause confirmed by direct code inspection; pattern is textbook React flash-of-default-state via useEffect
files_changed: []
