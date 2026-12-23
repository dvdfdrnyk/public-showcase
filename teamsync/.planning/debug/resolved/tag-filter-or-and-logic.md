---
status: resolved
trigger: "Multiple tag filters on /projects use OR logic — selecting tags A and B shows projects with A OR B. There is no way to switch to AND logic."
created: 2026-03-14T00:00:00Z
updated: 2026-05-24
resolved_at: 2026-05-24
resolved_in: 49c10c9, b2b4545
resolution_note: "feat(02-11): add tagMatchMode state + filter predicate (49c10c9) + add OR/AND toggle to FilterPanel and mode indicator to ActiveFilters (b2b4545). Archived in v2.1 hygiene wave."
---

## Current Focus

hypothesis: confirmed — filter uses Array.some() which is OR logic; no tagMatchMode state exists anywhere
test: read filter predicate in ProjectsPageClient.tsx lines 208-224
expecting: single line swap from .some() to .every() plus a toggle control
next_action: complete — root cause documented

## Symptoms

expected: User can toggle between OR (any selected tag) and AND (all selected tags) logic
actual: Selecting multiple tags always shows projects that have ANY of the selected tags (OR)
errors: none — silent wrong behavior
reproduction: Select 2+ tags in FilterPanel; projects appear if they match any one tag
started: always — AND mode was never implemented

## Eliminated

- hypothesis: filter logic lives in a separate utility file
  evidence: full filter predicate is inline in ProjectsPageClient.tsx lines 208-224, no imports
  timestamp: 2026-03-14T00:00:00Z

- hypothesis: FilterPanel or ActiveFilters control filter logic
  evidence: both are pure presentation components; FilterPanel only calls onTagToggle, ActiveFilters only calls onRemoveTag
  timestamp: 2026-03-14T00:00:00Z

## Evidence

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectsPageClient.tsx lines 213-218
  found: |
    if (
      filterTags.length > 0 &&
      !filterTags.some((slug) => p.tags.some((t) => t.slug === slug))
    ) {
      return false;
    }
  implication: >
    filterTags.some(...) means "project passes if at least one selected tag matches" — this is OR.
    For AND, the condition must be filterTags.every(...).

- timestamp: 2026-03-14T00:00:00Z
  checked: ProjectsPageClient.tsx state declarations (lines 47-53)
  found: no tagMatchMode or equivalent state variable exists
  implication: the toggle does not exist at state level; must be added

- timestamp: 2026-03-14T00:00:00Z
  checked: FilterPanel.tsx interface (lines 1-12)
  found: no tagMatchMode prop in FilterPanelProps; Tags section renders only clickable tag buttons
  implication: FilterPanel needs a new prop pair (tagMatchMode / onTagMatchModeChange) and a toggle widget

- timestamp: 2026-03-14T00:00:00Z
  checked: ActiveFilters.tsx interface (lines 1-11)
  found: no tagMatchMode prop; tag chips render without any OR/AND label
  implication: ActiveFilters optionally needs a tagMatchMode prop to show "OR"/"AND" badge between chips, but this is cosmetic

## Resolution

root_cause: >
  ProjectsPageClient.tsx line 215 uses Array.prototype.some() for the tag membership test.
  some() short-circuits on the first match, implementing OR semantics.
  There is no state variable, no prop, and no UI control to switch this to every() (AND semantics).
  All three layers (state, FilterPanel UI, filter predicate) need to be extended.

fix: |
  Three coordinated changes, all in service of one new piece of state: tagMatchMode: 'any' | 'all'.

  1. ProjectsPageClient.tsx — add state + pass to FilterPanel + update predicate
     a. Add state (after line 49):
        const [tagMatchMode, setTagMatchMode] = useState<'any' | 'all'>('any');

     b. Update filter predicate (lines 213-218). Replace:
        if (
          filterTags.length > 0 &&
          !filterTags.some((slug) => p.tags.some((t) => t.slug === slug))
        ) {
          return false;
        }
        WITH:
        if (filterTags.length > 0) {
          const match = tagMatchMode === 'all'
            ? filterTags.every((slug) => p.tags.some((t) => t.slug === slug))
            : filterTags.some((slug) => p.tags.some((t) => t.slug === slug));
          if (!match) return false;
        }

     c. Pass new props to <FilterPanel> (around line 316):
        tagMatchMode={tagMatchMode}
        onTagMatchModeChange={setTagMatchMode}

     d. Reset tagMatchMode in handleClearFilters (line 237):
        setTagMatchMode('any');

  2. FilterPanel.tsx — add toggle UI below the tag chips
     a. Add to interface:
        tagMatchMode: 'any' | 'all';
        onTagMatchModeChange: (mode: 'any' | 'all') => void;

     b. Destructure the new props.

     c. Show toggle only when 2+ tags are selected, below the tag chip list:
        {selectedTags.length > 1 && (
          <div className="flex gap-1.5 mt-2">
            {(['any', 'all'] as const).map((m) => (
              <button
                key={m}
                onClick={() => onTagMatchModeChange(m)}
                className={`text-xs px-2 py-0.5 border uppercase tracking-widest transition-colors ${
                  tagMatchMode === m
                    ? 'border-[#EFECE7] bg-[#EFECE7] text-[#121212]'
                    : 'border-[#2E2E2E] text-[#A39C8F] hover:border-[#EFECE7] hover:text-[#EFECE7]'
                }`}
              >
                {m === 'any' ? 'OR' : 'AND'}
              </button>
            ))}
          </div>
        )}

  3. ActiveFilters.tsx (optional cosmetic) — show OR/AND badge between tag chips
     If desired, accept tagMatchMode prop and render a separator like
       <span className="text-[#A39C8F] text-xs">OR</span>  (or AND)
     between individual tag chip spans inside the selectedTags.map().

verification: root cause confirmed by code reading; fix is a mechanical change with no ambiguity
files_changed:
  - code/src/components/ProjectsPageClient.tsx
  - code/src/components/FilterPanel.tsx
  - code/src/components/ActiveFilters.tsx (optional)
