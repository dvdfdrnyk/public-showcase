# SUS Fit-Score Formula (Plan 10-11, req 10/13, D-13/D-14)

**Status:** **LOCKED (USER-APPROVED 2026-06-12 with affinity + single source of truth).**
**Authored:** 2026-06-12
**Implements:** `underwriting-system/code/api/src/matching/fit-score.ts`
**Single source of truth for the knobs:** `underwriting-system/code/api/src/matching/scoring.config.ts`

> D-14: the agent designed the 0-100 weighted-headroom formula; the USER reviewed it before lock
> (not pure discretion). At the 10-11 Task-4 checkpoint the user APPROVED the formula CONTINGENT
> on two changes — (1) fold the broker↔lender **affinity** in as a weighted factor, and (2)
> establish a **single source of truth** for the weights (a config file) so they can be changed in
> ONE place that BOTH the matching engine and the 10-10 lender-criteria defaults read from. Both
> changes are implemented below and the formula is now LOCKED. Determinism (req 10) and
> explainability (req 13) are proven by `test/fit-score.spec.ts` + the matching e2e; the
> single-source linkage is guarded by `test/scoring-config.spec.ts`.

---

## 1. Where the fit score sits

Matching is two stages (RESEARCH "Architecture Pattern 4: knockout-then-score"):

- **Stage 1 — binary knockouts** (`knockouts.ts`): any hard criterion the merchant fails
  disqualifies the lender with a plain-English reason. The fit score is NOT computed for a
  disqualified lender.
- **Stage 2 — fit score** (`fit-score.ts`, this document): for the lenders that SURVIVE
  Stage 1, a deterministic 0-100 score ranks how WELL the merchant fits, by how far it clears
  each threshold (its "headroom"), weighted per lender, PLUS a positive-only relationship bonus.

A high fit score means "this merchant clears this lender's box with room to spare on the axes
the lender weights most, and we have a relationship with this lender." It is a fit/headroom
score, not a probability of funding.

---

## 2. The criteria the score uses

The averaged part of the score is computed over **five soft criteria**. These are exactly the
five per-lender weight knobs persisted on `LenderCriteriaVersion.weights` (the 10-10
`CriteriaWeightsDto` / `DEFAULT_WEIGHTS`), so the criteria a lender weights and the criteria the
score averages are the same set — no hidden axis.

| Criterion | Source figure (merchant) | Lender threshold | Direction |
|-----------|--------------------------|------------------|-----------|
| `revenue` | true monthly revenue (3-mo avg) | `minMonthlyRevenue` | higher is better (clears a floor) |
| `timeInBusiness` | time in business (months) | `minTimeInBusinessMonths` | higher is better (clears a floor) |
| `fico` | provided FICO | `ficoFloor` | higher is better (bounded 300-850) |
| `positions` | count of active detected positions | `maxExistingPositions` | lower is better (consumes an allowance) |
| `averageDailyBalance` | average daily balance | `minAverageDailyBalance` | higher is better (clears a floor) |

A SIXTH input — the **broker↔lender affinity** — is added as a positive-only BONUS on top of the
averaged base (section 4a), NOT as a co-averaged axis. See section 4a for why.

> The OTHER hard criteria (restricted industry, restricted state, max negative days, NSF
> tolerance, advance-size range) act as Stage-1 KNOCKOUTS. They gate entry to Stage 2; they do
> not also re-enter the weighted score, so a criterion is never double-counted.

---

## 3. Per-criterion headroom normalization (each in [0, 1])

Each criterion is normalized to a **headroom in [0, 1]**: 0 = the merchant only just clears
the threshold (no room to spare), 1 = the merchant clears it with full margin (the cap).

### 3a. "Clears a floor" criteria — revenue, time-in-business, average daily balance

```
headroom = clamp( (value - floor) / floor , 0 .. 1 )
```

- At the floor → 0 (it cleared the knockout but has no spare margin).
- At **`HEADROOM_FLOOR_MULTIPLE` × the floor or more (= 2× by default)** → 1.0 (the cap). A
  merchant at 2× a lender's minimum is treated as a full-headroom fit on that axis; beyond 2×
  adds nothing (diminishing returns, and it keeps a single very-large figure from dominating).
- A floor of 0 (no requirement on that axis) → full headroom (1.0).

### 3b. FICO — a bounded 300-`FICO_MAX` (850) score (special-cased)

FICO cannot use the floor-multiple rule (850 is only ~1.4× a 600 floor, so it could never reach
1.0). Instead headroom is the fraction of the available band (`floor .. FICO_MAX`) climbed:

```
headroom_fico = clamp( (fico - floor) / (FICO_MAX - floor) , 0 .. 1 )
```

- At the floor → 0; at `FICO_MAX` (850) → 1.0.
- A `ficoFloor` of 0 means no FICO requirement → full headroom.

### 3c. "Consumes an allowance" criterion — existing positions (lower is better)

```
headroom_positions = clamp( 1 - (existingPositions / maxExistingPositions) , 0 .. 1 )
```

- A clean deal (0 positions) → 1.0 (best).
- Consuming the whole `maxExistingPositions` allowance → 0.0.
- This is the D-13/D-16 position-appetite signal: a less-stacked merchant fits better.

All headroom arithmetic is plain ratios with a clamp — **no randomness, no time-dependence,
no rounding at this stage** (rounding happens once, on the final score).

---

## 4. Combination + the affinity bonus + rounding

The score is the weighted average of the five headrooms (the **base**), plus a positive-only
**affinity bonus**, capped at 100, rounded ONCE.

### 4. The base (unrounded 0..100)

```
base = 100 * Σ(headroom_i * weight_i) / Σ(weight_i)
```

- `weight_i` is the per-lender weight (integer 0..100) for criterion `i`, defaulting to the
  table in section 5 when a lender omits it.
- Dividing by `Σ(weight_i)` makes the score independent of the absolute weight magnitudes —
  only their RATIOS matter, so two lenders with proportional weights rank identically.
- If every weight is 0 the base is 0 (no axis to score on) rather than a divide-by-zero.
- The base is kept **unrounded** here so the bonus is added before the single rounding.

### 4a. The affinity bonus (D-14 — the broker↔lender relationship)

Affinity is the relationship strength between the broker and the lender (D-13), sourced from the
**`Lender.affinity`** column (`none` | `preferred` | `strong`). It is applied as a **positive-only
additive bonus**, NOT a sixth averaged axis:

```
affinityBonus = AFFINITY_MAX_BONUS_POINTS * AFFINITY_TIER_HEADROOM[tier]
```

| Tier | `AFFINITY_TIER_HEADROOM` | Bonus points (`AFFINITY_MAX_BONUS_POINTS = 10`) |
|------|--------------------------|-------------------------------------------------|
| `none` | 0 | +0 |
| `preferred` | 0.5 | +5 |
| `strong` | 1.0 | +10 |

**Why a bonus, not a co-averaged term:** averaging a "preferred" (0.5) relationship INTO the
weighted mean of a strong merchant could LOWER its score (e.g. a 72 with a 0.5 axis blended in
could drop to ~70). A relationship must only ever HELP. As a bonus it is `≥ 0`, so the score
**never decreases** with affinity, and it is **capped at 100** so it never overflows.

### 4. Final score (the single rounding → determinism)

```
score = round( min(100, base + affinityBonus) )
```

- **Rounding rule:** a single `Math.round` (round half up) on the capped sum. This is the ONLY
  rounding in the whole computation, so identical inputs always produce the identical integer
  (req 10 determinism — asserted by calling `fitScore` twice in the spec, and by re-running the
  matching e2e).

The result also returns a per-criterion `contributions` array — the five axis rows
`{ criterion, headroom, weight, contribution = headroom * weight }` (AS BEFORE) PLUS a distinct
affinity row `{ criterion: 'affinity', tier, bonusPoints }` — so every score is fully explainable
(req 13): the UI shows each axis's headroom and weighted share, and the relationship bonus as its
own visibly-separate row.

---

## 4b. Single source of truth (D-14)

Every tunable knob lives ONCE in **`src/matching/scoring.config.ts`**:

| Constant | Value | Used by |
|----------|-------|---------|
| `DEFAULT_WEIGHTS` | revenue 30 / timeInBusiness 20 / positions 20 / fico 15 / averageDailyBalance 15 | the matching engine AND the 10-10 questionnaire defaults |
| `AFFINITY_TIER_HEADROOM` | none 0 / preferred 0.5 / strong 1.0 | the affinity bonus |
| `AFFINITY_MAX_BONUS_POINTS` | 10 | the affinity bonus (preferred = 5) |
| `HEADROOM_FLOOR_MULTIPLE` | 2 | the "2× the floor = full headroom" cap |
| `FICO_MAX` | 850 | the FICO band top |

**Editing `scoring.config.ts` changes BOTH** the matching engine's fit score AND the lender-criteria
questionnaire's default weights — in one place. `fit-score.ts` re-exports `DEFAULT_FIT_WEIGHTS`
from the config and reads every knob from it (no local copy); `lender-criteria.service.ts`'s
`resolveDefaultWeights()` returns the same `DEFAULT_WEIGHTS`. `test/scoring-config.spec.ts` asserts
both call sites deep-equal the config, so the duplication this revision removed can never silently
return.

---

## 5. Default per-lender weights (D-13)

When a lender's criteria version omits a weight, these defaults apply (the SoT `DEFAULT_WEIGHTS`):

| Criterion | Default weight |
|-----------|----------------|
| `revenue` | 30 |
| `timeInBusiness` | 20 |
| `positions` | 20 |
| `fico` | 15 |
| `averageDailyBalance` | 15 |
| **total** | **100** |

Rationale: revenue is the single strongest underwriting signal (highest weight); time in
business and a clean position stack are the next tier; FICO and average daily balance round it
out. A lender can override any subset; a partial override keeps the defaults for the rest.

---

## 6. Worked example (synthetic deal)

**Lender box:** `minMonthlyRevenue 75,000`, `minTimeInBusinessMonths 12`, `ficoFloor 600`,
`maxExistingPositions 3`, `minAverageDailyBalance 10,000`. **Weights:** the defaults above.

**Merchant (Northgate Provisions LLC, synthetic):** true monthly revenue `$120,000`, time in
business `36 months`, FICO `700`, `1` active detected position, average daily balance
`$38,400`. (Clears all Stage-1 knockouts, so it reaches Stage 2.)

| Criterion | Merchant | Threshold | Headroom calc | Headroom | Weight | Contribution |
|-----------|----------|-----------|---------------|---------:|-------:|-------------:|
| revenue | 120,000 | min 75,000 | (120k - 75k)/75k = 0.60 | 0.6000 | 30 | 18.0000 |
| timeInBusiness | 36 | min 12 | (36 - 12)/12 = 2.0 → capped | 1.0000 | 20 | 20.0000 |
| fico | 700 | floor 600 | (700 - 600)/(850 - 600) = 0.40 | 0.4000 | 15 | 6.0000 |
| positions | 1 | max 3 | 1 - 1/3 = 0.6667 | 0.6667 | 20 | 13.3333 |
| averageDailyBalance | 38,400 | min 10,000 | (38.4k - 10k)/10k = 2.84 → capped | 1.0000 | 15 | 15.0000 |
| | | | | | **Σw = 100** | **Σ = 72.3333** |

```
base = 100 * 72.3333 / 100 = 72.3333
```

**Now apply the affinity bonus (the single rounding is at the end):**

| Lender relationship | affinityBonus | min(100, base + bonus) | round → **score** |
|---------------------|---------------|------------------------|-------------------|
| `none` | +0 | 72.3333 | **72** |
| `preferred` | +5 | 77.3333 | **77** |
| `strong` | +10 | 82.3333 | **82** |

So a `none` lender on this deal scores **72**; an otherwise-identical `strong` relationship scores
**82** (and a `preferred` one **77**). The bonus only ever lifts the score and is capped at 100 —
a merchant already at a 95 base with a `strong` relationship lands at 100, never 105. The base
breakdown reads sensibly (the merchant maxes time-in-business and balance headroom, is mid-range
on revenue and positions, modest on FICO); the affinity row is shown separately so the bonus is
transparent. The score is monotonic in headroom + affinity and deterministic.

---

## 7. What is explicitly NOT in the score

- **No randomness, no timestamps, no machine/locale-dependent floats that change the rounded
  integer** — required for dispute reproducibility (req 10, T-10-49/50). The single rounding is
  `Math.round(min(100, base + affinityBonus))`.
- **No outcome/ML signal** — the outcome-trained fit model is a deferred P2 item (out of scope
  per SPEC). This is a transparent rules-and-headroom score, not a learned one.
- **Affinity IS now included** (section 4a) — as a positive-only, never-lowers, capped-at-100
  additive bonus sourced from `Lender.affinity`, NOT as a co-averaged sixth term (D-14).

---

## 8. Lock record (D-14)

The user reviewed the formula at the 10-11 Task-4 blocking checkpoint and APPROVED it contingent
on (1) adding the broker↔lender affinity as a weighted factor and (2) a single source of truth
for the weights. Both changes are implemented:

1. Affinity → a positive-only additive bonus (section 4a), sourced from `Lender.affinity`, shown
   as a distinct contributions row.
2. Single source of truth → `src/matching/scoring.config.ts`, read by BOTH the matching engine
   and the lender-criteria questionnaire defaults, guarded by `test/scoring-config.spec.ts`.

**The formula is LOCKED as of 2026-06-12.** Changing any knob is now a one-place edit in
`scoring.config.ts` plus an update to this document.
