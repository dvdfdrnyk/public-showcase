# E-10 SPEC — Memory Picker (TeamSync UI)

**Status:** Scoped 2026-07-07. v2.0.5 milestone (priority #2, after E-11). Design contract; the picker-UI build is gated on a fresh Claude Design handoff (§6). Locked decisions marked **LOCKED**.

## 1. Goal
A TeamSync web UI ("VanillaTweaks-style picker") to browse the shared Claude-memory library and compose a custom pack (project preset + chosen globals) to install into a repo — making it easy for any user to decide how to modify their Claude. The backend round-trip (registry + import/update/export CLI) is already built; E-10 is the picker.

## 2. Architecture (LOCKED)
- **Read the registry over GitHub** — reuse the app's existing octokit infra (same GitHub-bus pattern as E-11) to read `registry.json` + per-scope manifests + memory `.md` files live from the `claude-memory-registry` GitHub repo. **No new registry backend.** Always-fresh catalog.
- **Output = a selection, not a bundle** — the picker produces `{ preset, globals: [ids] }`; the user installs via the existing **`/teamsync:import-memory`** (the CLI pulls content from the registry given that selection). **No zip primitive, no new dep.** (Self-contained-zip download is a possible later enhancement for registry-less onboarding.)
- Current user via `GET /api/auth/me`; per-repo context via `Project.github_repos` (v2.0 = 1 repo/project).

## 3. MVP scope (LOCKED: compose-only)
v2.0.5 picker = **browse + filter + select + install**:
- Browse the two catalogs (globals = customizable; the chosen project **preset** = mandatory, rendered locked/non-deselectable — reuse `ScopeConsentRow`'s checked-disabled state).
- Filter/search by the new sub-tags + text (§4).
- Tick globals; empty preset (new project) → globals only.
- Produce the selection → install via `/teamsync:import-memory`.
- **Deferred to a post-MVP follow-up (after the MVP is confirmed working — user direction 2026-07-07):** in-app **memory authoring** (→ needs the §11 provisional-ID placeholder form) and **conflict-resolution UX** (→ the §11 3-way baseline/local/registry resolver). Neither is needed for compose-only.

## 4. Registry data-model expansion (NEW — 2026-07-07 user request)
To make picking easy:
- **Short "what it does" descriptions** on every memory — memories already carry a `description` frontmatter field (drives recall + is the catalog subtitle); ensure each is a clear, short, user-facing summary. Content-quality pass across the registry.
- **Sub-tags** — add a `tags` field (e.g. `utility`, `hooks`, `askuserquestion-modifier`, `windows`, `git`, …) for filtering + at-a-glance understanding.
- Touches: (a) registry memory frontmatter + manifest schema (add `tags[]`); (b) the memory-sync toolkit (`lib.cjs` manifest build to carry `tags`; **exclude `tags` from the content hash** — it's metadata, like id/version/last_modified); (c) a content backfill across the existing ~66 memories (descriptions + tags); (d) the picker filters/displays by tag + shows the description.
- Spans the **registry/toolkit** (in `claude-memory-registry` + the vendored the memory-sync tooling), not just the picker UI.

## 5. UI (reuse the Modules marketplace pattern)
- **Placement:** new top-level **`/memory`** page (recommended; a first-class library browser + composer), nav entry in `AppShell`. (Finalize with the design handoff.)
- **Reuse:** `ModuleListPanel` (catalog of cards) → memory catalog; `EnableModulePanel` (tickable consent modal, `granted: Set`, gated submit) → the compose flow; `ScopeConsentRow` (LOCKED checked-disabled) → mandatory preset memories; `TagCombobox`/filter components → sub-tag filtering; the settings section shell for chrome.
- **Design system:** Tailwind v4 + the CSS-custom-prop palette (midnight/charcoal/ivory), dark theme, existing hex/utility conventions.

## 6. Prerequisite — design handoff (house rule)
E-10 is frontend/UI work and the design system lives in Claude Design (external, "23 STREET Design System V2"). **Before the picker-UI build phase, the user pastes a fresh Claude Design "Send to Claude Code" handoff URL** (token is per-share/ephemeral) → ingest the bundle. Not needed for the registry/toolkit phase (§4) or for scoping.

## 7. Build phases
1. **Registry-over-GitHub read + schema expansion** — octokit read of `registry.json`/manifests; add `tags[]` to schema + toolkit (exclude from hash); backfill descriptions + tags across the registry. (No UI; not design-gated.)
2. **Picker UI** — `/memory` page: browse + tag-filter + tick globals + locked preset → selection. **Design-handoff-gated.**
3. **Install integration** — selection → `/teamsync:import-memory` (+ pack version stamping per memory-sync SPEC §10).
4. **(Post-MVP follow-up)** in-app authoring (§11 provisional-ID) + conflict-resolution UX (§11).

## 8. Constraints
- pnpm only; app in `code/`. 7-day supply-chain cooldown (selection-only output avoids a zip dep).
- Tests updated in the same change; gates tsc 0 / lint 0 / tests pass.
- Never push (user-reserved); rides the v2.0.5 global sweep → user tags/pushes.
- Registry edits (§4 backfill) push to `claude-memory-registry` — the sanctioned registry push, still user-gated.
