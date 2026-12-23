/**
 * lenders-view — the FE view-model assembly for GET /lenders (FE-live-integration).
 *
 * The lender repository + criteria service return DB-native rows. The FRONTEND
 * (frontend/src/seed/seedData.ts -> LendersView) consumes { lenders: LenderRow[], criteria:
 * LenderCriteria } where each LenderRow is { id, name, status:'active'|'paused', criteriaVersion:
 * number, lastUpdated:'M/D' } and LenderCriteria is the flat criteria object the criteria editor
 * renders (advanceRange as a [min,max] tuple, positionAppetite as a readable string).
 *
 * This module is the pure, deterministic mapping between the two — no DB, no side effects.
 */

// ── FE view-model types (mirror frontend/src/seed/seedData.ts) ────────────────────────────────

export interface LenderRowView {
  id: string;
  name: string;
  status: 'active' | 'paused';
  criteriaVersion: number;
  lastUpdated: string; // M/D
}

export interface LenderCriteriaView {
  lenderId: string;
  minMonthlyRevenue: number;
  minTimeInBusinessMonths: number;
  ficoFloor: number;
  restrictedIndustries: string[];
  restrictedStates: string[];
  maxExistingPositions: number;
  positionAppetite: string;
  maxNegativeDays: number;
  nsfTolerance: number;
  advanceRange: [number, number];
  minAverageDailyBalance: number;
}

export interface LendersView {
  lenders: LenderRowView[];
  criteria: LenderCriteriaView;
}

// ── inputs (the DB-native shapes the controller passes in) ─────────────────────────────────────

/** A raw Lender row (the fields the view needs). */
export interface RawLender {
  id: string;
  name: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

/** A raw LenderCriteriaVersion row (its version + when it was written + the criteria Json). */
export interface RawCriteriaVersion {
  version: number;
  createdAt: Date;
  effectiveAt: Date;
  criteria: unknown;
}

// ── mapping ─────────────────────────────────────────────────────────────────────────────────

/** Format a Date as the FE M/D display string (e.g. 5/29). */
function toMonthDay(at: Date): string {
  return `${at.getMonth() + 1}/${at.getDate()}`;
}

/** Map an engine positionAppetite (1 | 2 | 3) to the FE readable string. */
function positionAppetiteLabel(value: unknown): string {
  switch (value) {
    case 1:
      return '1st';
    case 2:
      return '1st to 2nd';
    case 3:
      return '1st to 3rd';
    default:
      return typeof value === 'string' ? value : '1st';
  }
}

/**
 * A zeroed/default LenderCriteria for an org with NO lenders (or a first lender with no criteria
 * version yet). Every numeric is 0, every list empty, so the FE criteria editor renders blank
 * inputs rather than crashing on undefined.
 */
export function defaultCriteriaView(): LenderCriteriaView {
  return {
    lenderId: '',
    minMonthlyRevenue: 0,
    minTimeInBusinessMonths: 0,
    ficoFloor: 0,
    restrictedIndustries: [],
    restrictedStates: [],
    maxExistingPositions: 0,
    positionAppetite: '1st',
    maxNegativeDays: 0,
    nsfTolerance: 0,
    advanceRange: [0, 0],
    minAverageDailyBalance: 0,
  };
}

/**
 * Map a stored criteria Json (the engine LenderCriteriaDto shape) to the FE LenderCriteria view,
 * collapsing advanceSizeMin/Max into the advanceRange tuple and the numeric positionAppetite into
 * its readable label. A missing field falls back to a zeroed default so the editor never sees
 * undefined.
 */
export function toCriteriaView(
  lenderId: string,
  criteria: unknown,
): LenderCriteriaView {
  const c = (criteria ?? {}) as Record<string, unknown>;
  const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
  const arr = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : []);
  return {
    lenderId,
    minMonthlyRevenue: num(c.minMonthlyRevenue),
    minTimeInBusinessMonths: num(c.minTimeInBusinessMonths),
    ficoFloor: num(c.ficoFloor),
    restrictedIndustries: arr(c.restrictedIndustries),
    restrictedStates: arr(c.restrictedStates),
    maxExistingPositions: num(c.maxExistingPositions),
    positionAppetite: positionAppetiteLabel(c.positionAppetite),
    maxNegativeDays: num(c.maxNegativeDays),
    nsfTolerance: num(c.nsfTolerance),
    advanceRange: [num(c.advanceSizeMin), num(c.advanceSizeMax)],
    minAverageDailyBalance: num(c.minAverageDailyBalance),
  };
}

/**
 * Map one lender + its latest criteria version to a LenderRow. criteriaVersion is the latest
 * version number (0 when the lender has none yet); lastUpdated is that version's createdAt as M/D,
 * falling back to the lender's own updatedAt when it has no criteria version.
 */
export function toLenderRow(
  lender: RawLender,
  latestVersion: RawCriteriaVersion | null,
): LenderRowView {
  return {
    id: lender.id,
    name: lender.name,
    status: lender.status === 'paused' ? 'paused' : 'active',
    criteriaVersion: latestVersion?.version ?? 0,
    lastUpdated: toMonthDay(latestVersion?.createdAt ?? lender.updatedAt),
  };
}
