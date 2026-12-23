---
date_filed: 2026-05-24
filed_from_session: 2026-05-24 (continuation 3, post-#28/#29/#30 UAT-7 walkthrough)
target_milestone: v2.1
severity: POLISH
related_commits:
  - <pending>  # v2.0 hardcoded fix: remove setTimeout auto-dismiss
related_bugs:
  - "#31"  # Toast auto-dismiss UX (filed in UAT-BUG-LOG-2026-05-22.md)
surfaced_by: Phase 11 UAT-7 walkthrough; operator observed toast disappear before they could read it (8s timer was too aggressive on real-world reaction time)
---

# v2.1: UpdatedToast parameterization + visual polish

## Why this is filed

Phase 11 v2.0 UAT-7 walkthrough surfaced two related issues with `UpdatedToast`:

1. **Auto-dismiss timer was too short.** The 8s setTimeout disappeared the toast before the operator could react. v2.0 patched this by removing the setTimeout entirely — the toast now persists until the user clicks ×.
2. **Visual appearance is minimal.** Inline `style={{}}` with a single horizontal row of `text + Reload + ×`. Per D-07 (PATTERNS Convention #8) the visuals are deferred to the future `/gsd:ui-phase 11` audit wave. Operator confirmed during UAT-7 that the visual treatment "can be improved" but is not blocking ship.

The v2.0 fix is the simple-now path. This todo captures the proper expansion direction so the work isn't lost.

## v2.1 scope

### Parameterize auto-dismiss

Add optional prop:

```tsx
interface UpdatedToastProps {
  new_sha: string;
  onDismiss: () => void;
  onReload: () => void;
  /**
   * Auto-dismiss behavior:
   *   - `undefined` / `false` (default): persistent until user clicks ×
   *   - `true`: auto-dismiss after 8000ms (legacy v2.0 behavior, kept for compat)
   *   - `number`: auto-dismiss after N milliseconds
   */
  autoDismiss?: boolean | number;
}
```

Implementation: if `autoDismiss` is truthy, restore the `useEffect` + `setTimeout` from the pre-v2.0-#31 version, with the duration parameterized.

### Visual polish (audit wave)

Punt to `/gsd:ui-phase 11` Claude Design audit:

- Padding + spacing rhythm (current `10px 14px` feels cramped)
- Contrast on the × button (current `#A39C8F` on `#232323` is hard to see)
- Motion (slide-in / slide-out, fade on dismiss)
- Optional: surface `new_sha` short prefix (`c8786e0`) as a visual cue + tooltip with full sha
- Optional: "New version available" → context-aware copy (`'X new file changes'`, `'Repository updated by another tab'`)

### Test coverage

Update `ProjectRepoView.test.tsx` (existing test references UpdatedToast):

- Default (no `autoDismiss`): toast persists across `vi.advanceTimersByTime(60_000)` — only × dismisses it
- `autoDismiss: true`: toast dismisses after 8000ms
- `autoDismiss: 3000`: toast dismisses after 3000ms

## Related references

- v2.0 fix commit: _pending_ (this session's continuation 3 batch)
- Bug log row: `.planning/UAT-BUG-LOG-2026-05-22.md` `#31`
- D-07 (PATTERNS Convention #8): Tailwind v4 inline runtime CSS for short-lived dynamic surfaces — applies; v2.1 expansion should stay within this convention or escalate intentionally
- D-13 (CONTEXT): UpdatedToast surface contract — `new_sha` + reload + dismiss

## Dependencies

None. Self-contained component change. Can land in any v2.1 wave; suggest bundling with the `/gsd:ui-phase 11` Claude Design audit since visual polish is the larger half of the work.
