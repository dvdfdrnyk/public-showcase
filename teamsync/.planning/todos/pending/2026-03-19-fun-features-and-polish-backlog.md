---
created: 2026-03-19T10:13:26.944Z
title: Fun features and polish backlog
area: ui
files:
  - code/src/components/Confetti.tsx
---

## Problem

As small delightful features and polish ideas surface during development, there's no dedicated place to capture them. They risk being lost in general todos or cluttering higher-priority work items.

## Solution

This todo is a persistent home for fun/polish ideas. Add new ideas below as sub-items — do not create separate todos for small fun features; append here instead.

---

## Ideas

### Confetti: `origin` prop

Add an `origin` parameter to `Confetti.tsx` with three modes:

- **`'element'`** (default / current behaviour) — burst radiates outward from the element that triggered it (uses the existing `x`/`y` viewport coords)
- **`'mouse'`** — same radial burst but originates from the current mouse cursor position at the time of trigger
- **`'top'`** — brief rainfall: particles spawn across the full width of the top of the viewport and fall downward (gravity-style), rather than bursting outward from a point

The first two modes share the same radial particle physics; `'top'` needs a separate keyframe that translates downward with slight horizontal drift and rotation.

Current relevant props in `Confetti.tsx`: `x`, `y`, `count`, `spread`, `particleSize`, `duration`, `particleDuration`.

### Confetti: support multiple simultaneous instances

Currently `TodoSection` holds a single `confettiPos` + `confettiLarge` state pair. Checking off boxes in rapid succession replaces the in-flight burst with the new one — the previous animation is unmounted before it finishes, so only the last click within the animation window produces visible confetti.

Fix: replace the single `confettiPos` state with an array of active bursts, each with a unique id and its own props. Each click appends a new burst; each burst removes itself via its own `onDone` callback (filter by id). The `Confetti` component itself needs no changes — just the state management in `TodoSection`.

```ts
// rough shape
interface Burst { id: string; x: number; y: number; large: boolean; }
const [bursts, setBursts] = useState<Burst[]>([]);
// on complete: setBursts(prev => [...prev, { id: crypto.randomUUID(), x, y, large }])
// onDone:      setBursts(prev => prev.filter(b => b.id !== id))
```
