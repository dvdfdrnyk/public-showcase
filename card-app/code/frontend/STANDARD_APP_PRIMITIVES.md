# Standard-App Local Primitives

> Components in `src/components/` and `src/components/ui/` that ship in the standard-app demo but are **not** in the locked design system v2.
>
> They exist because the demo app surfaced UI patterns the system doesn't yet cover — list rows, grouped activity feeds with section headers, financial-utilization bars. Per Phase 4-A Decision 3 (Option B), they're kept as-is with internals brought into spec compliance, and flagged here as candidates for the next system extraction (system v3).

---

## Status

These primitives are **standard-app local extensions**. They consume the system's sanctioned tokens and primitives where possible (`.standard-card`, `.standard-label-sm`, brand-named color tokens) but their composition shape — props API, slot structure, behavior — is not in the system spec.

When system v3 is extracted, fold these in or replace them with system equivalents. Until then: keep using them in standard-app, document any new patterns that emerge here.

---

## Primitives

### `StandardListItem` (`src/components/ui/StandardListItem.tsx`)

**Pattern:** Generic list row with leading-slot, title/subtitle stack, optional trailing-primary/trailing-secondary slots.

**Props:**

| Prop | Type | Notes |
|---|---|---|
| `leading` | `ReactNode` | Required. Avatar / icon / status dot. |
| `title` | `ReactNode` | Required. Body-weight (`text-sm font-medium`). |
| `subtitle` | `ReactNode` | Optional. Stone-colored caption (`text-xs text-stone`). |
| `trailingPrimary` | `ReactNode` | Optional. Right-aligned primary value (e.g. amount). |
| `trailingSecondary` | `ReactNode` | Optional. Right-aligned secondary line (e.g. timestamp). |
| `alignTop` | `boolean` | Optional. Aligns leading-slot to the top instead of center for multi-line content. |

**Visual spec:**
- Container: `.standard-list-item` (defined in `src/index.css`).
- Padding: `py-4 px-4`.
- Bottom border: 1px Ash, removed on `:last-child`.
- Active/pressed: `bg-secondary/30` (Charcoal at 30%).
- Title: Body sans, sm, medium weight, Ivory.
- Subtitle: Body sans, xs, Stone.
- Truncation: title truncates at min-width.

**System v3 absorption suggestion:**
This is a generic list-row pattern that should live in the system as `.list-row` or `<ListRow />`. It's used in transactions, accounts, settings — not standard-app-specific.

---

### `StandardActivityList` (`src/components/ui/StandardActivityList.tsx`)

**Pattern:** Grouped list-row container. Renders a `.standard-card`, then iterates over `groups[]` rendering each group's section header followed by its children. Supports `emphasis: "high" | "low"` for visual weight on the section header (Pending vs. dated). Empty-state slot.

**Props:**

| Prop | Type | Notes |
|---|---|---|
| `groups` | `ActivityGroup[]` | Required. Each: `{ id, label, emphasis?, children }`. |
| `empty` | `ReactNode` | Optional. Renders inside a `.standard-card` when no groups have content. |

**Visual spec:**
- Container: `.standard-card p-0 overflow-hidden`.
- Group header: `px-4 pt-3 pb-2`, background `bg-charcoal/40` (high) or `bg-charcoal/20` (low), bottom border 1px Ash.
- Group label: `.standard-label-sm` (Inter uppercase 10px, +0.18em tracking, Stone).
- Empty state: `.standard-card p-6 text-center text-sm text-stone`.

**System v3 absorption suggestion:**
Pairs with `ListRow`. The grouping + emphasis layer is the genuinely novel piece — section labels with Pending vs. dated emphasis variants. Worth promoting as `<GroupedList groups={...} />` in v3.

---

### `CreditUtilizationBar` (`src/components/CreditUtilizationBar.tsx`)

**Pattern:** Horizontal segmented bar showing utilization percentage with chevron indicator. Token-driven palette — segments accept brand-token names (`"stone"`, `"smoke"`, `"error"`, `"positive"`, etc.) which resolve to CSS variables at render time.

**Props:**

| Prop | Type | Notes |
|---|---|---|
| `used` | `number` | Required. Current balance. |
| `limit` | `number` | Required. Credit limit. |
| `label` | `string` | Optional. Trailing word(s); defaults to `"Utilization"`. |
| `segments` | `Segment[]` | Optional. Default: 2-segment grayscale (Stone 0–80%, Smoke 80–100%). |
| `backgroundOpacity` | `number` | Optional. Unfilled-portion opacity multiplier; defaults to 0.25. |

**Segment shape:**

```ts
{ upTo: number; color: BrandToken; opacity?: number }
```

`BrandToken` is one of `midnight | charcoal | ash | smoke | ivory | silver | stone | error | positive | card-surface`.

**Visual spec (default):**
- Track: 10px tall, 9999px radius, 2px gap between segments.
- Label: 14px, weight 500, Ivory, tabular-nums, right-aligned, 10px above the bar.
- Chevron: 12×8 triangle below the bar, color matches the segment under the head.
- 0–80%: Stone @ 0.7 opacity (filled) / 0.7 × 0.25 = 0.175 (unfilled).
- 80–100%: Smoke @ 0.95 opacity (filled) / 0.95 × 0.25 = 0.2375 (unfilled).

**System v3 absorption suggestion:**
Genuinely novel — the system has nothing like a utilization bar. If financial UIs become a recurring pattern across products, promote as `<UtilizationBar />` with the same token-driven segment API. Otherwise it stays as a standard-app local extension.

---

## Internal-spec compliance pass (Phase 4-A D3 Option B)

Walked each primitive on `2026-04-29` to verify internals against system spec. Changes made:

- **StandardListItem subtitle** — `text-foreground/60` (Ivory @ 60%) → `text-stone`. Matches `visual_identity.md` §Color "Stone — tertiary text, tags, labels, metadata."
- **StandardActivityList group headers** — `bg-secondary/40` / `bg-secondary/20` → `bg-charcoal/40` / `bg-charcoal/20`. Same hex value, but uses the brand-named token instead of the wrong-named shadcn alias.
- **StandardActivityList empty state** — `text-foreground/60` → `text-stone`. Same reasoning as the subtitle.
- **CreditUtilizationBar** — already refactored separately to token-driven 2-segment grayscale (Phase 4-A D2; commit `8857cfb`).

No primitive lost functionality. Visual rendering should be effectively unchanged because the values are equivalent (Stone @ full opacity ≈ Ivory @ 60%; bg-charcoal === bg-secondary at the HSL level).

---

## When to revisit

- **System v3 extraction.** If/when a v3 cycle runs, package these props/visual specs as inputs. The system absorbs them and standard-app starts importing from the canonical source.
- **New local primitives.** If a new primitive emerges in standard-app that isn't in the system, add it here with the same documentation shape.
- **Decision 1A promotion.** When the audit finishes and the dual-vocab token migration promotes to single-source, the `bg-charcoal` / `text-stone` references above remain valid; the shadcn aliases (`bg-secondary`, `text-foreground/60`) get retired across the codebase.

---

Last updated: 2026-04-29 (Phase 4-A audit, branch `standard-app-brand-audit`).
