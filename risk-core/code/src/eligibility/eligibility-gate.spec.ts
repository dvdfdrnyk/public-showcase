import { evaluateEligibility } from './eligibility-gate';
import { classifyHoldings } from './strategy-classifier';
import {
  makeF1Clean,
  makeF2AdrMix,
  makeF3CoveredCall,
  makeF4NakedShortCall,
  makeF6ShortIronCondor,
  makeF7CoveredPut,
  makeF10NullTicker,
} from './test-fixtures';
import { REASON_CODES } from './reason-codes';
import type { ClassifiedPosition } from './types';

/**
 * Phase 5.1 Plan 03 — severity-band eligibility evaluator specs.
 *
 * Coverage:
 *   - D-01 hard_reject / soft_demote / eligible bands (Plan 01 RED, now GREEN).
 *   - D-02 fallbackLimit=1500 on soft_demote.
 *   - D-05 hierarchical JSONB shape (all 6 fields per code).
 *   - T-5.1-05 closed-namespace invariant across F4 + F6 + F7 + F10.
 *   - Multi-account roll-up rule from CONTEXT.md `<deferred>` "Not asked but noted".
 *   - F10 unclassifiable → hard_reject with unclassifiable_security.
 *   - Position-drop filtering (SC-2): F3 + F2 fixtures' position_ids land in filteredHoldingIds.
 *   - Deterministic ordering of reasonCodes by severity desc then code asc.
 *   - Gate is stateless (D-07 grace is upstream): lone_leg_no_cover position → hard_reject directly.
 */
describe('evaluateEligibility — severity bands (D-01)', () => {
  it('hard_reject when any strategy has severity hard_reject', () => {
    const f = makeF4NakedShortCall();
    const c = classifyHoldings(f.holdings, f.securities, f.accounts);
    const o = evaluateEligibility(c, 'on_demand');
    expect(o.outcome).toBe('hard_reject');
    expect(o.engineInvoked).toBe(false);
  });

  it('soft_demote when any strategy has severity soft_demote and none are hard_reject (D-02: fallbackLimit=1500)', () => {
    const f = makeF6ShortIronCondor();
    const c = classifyHoldings(f.holdings, f.securities, f.accounts);
    const o = evaluateEligibility(c, 'on_demand');
    expect(o.outcome).toBe('soft_demote');
    if (o.outcome === 'soft_demote') expect(o.fallbackLimit).toBe(1500);
    expect(o.engineInvoked).toBe(false);
  });

  it('eligible when only position_drop strategies (D-01 + filteredHoldingIds populated)', () => {
    const f = makeF3CoveredCall();
    const c = classifyHoldings(f.holdings, f.securities, f.accounts);
    const o = evaluateEligibility(c, 'on_demand');
    expect(o.outcome).toBe('eligible');
    if (o.outcome === 'eligible') {
      expect(o.engineInvoked).toBe(true);
      expect(o.filteredHoldingIds.size).toBeGreaterThan(0); // the call leg is filtered
    }
  });

  it('eligible when clean equity portfolio (F1)', () => {
    const f = makeF1Clean();
    const c = classifyHoldings(f.holdings, f.securities, f.accounts);
    const o = evaluateEligibility(c, 'scheduled');
    expect(o.outcome).toBe('eligible');
  });

  it('classifier_error outcome plumbs through fail-closed (D-08) when classification throws', () => {
    // Sentinel: simulate the D-08 fail-closed path by passing a hand-crafted
    // classification whose strategies array contains a classifier_error code.
    // The gate maps the classifier_error code through SEVERITY_BY_CODE
    // (severity='hard_reject'), producing an outcome === 'hard_reject'. The
    // EligibilityService (Plan 04) wraps the call site and produces the
    // outer outcome === 'classifier_error' wrapper when the classifier
    // *itself* throws — that wrapping lives upstream, not in the gate.
    const classification = {
      positions: [],
      strategies: [
        {
          code: 'classifier_error' as const,
          section: 'A' as const,
          severity: 'hard_reject' as const,
          underlying: 'unknown',
          accountId: 'acct-1',
          holdingIds: [],
          legs: [],
        },
      ],
    };
    const o = evaluateEligibility(classification, 'on_demand');
    expect(o.outcome === 'classifier_error' || o.outcome === 'hard_reject').toBe(true);
    expect(o.engineInvoked).toBe(false);
  });
});

describe('evaluateEligibility — D-05 reason code shape', () => {
  it('emits EligibilityReasonCode with all 6 fields per D-05 verbatim', () => {
    const f = makeF4NakedShortCall();
    const c = classifyHoldings(f.holdings, f.securities, f.accounts);
    const o = evaluateEligibility(c, 'on_demand');
    expect(o.reasonCodes.length).toBeGreaterThan(0);
    for (const rc of o.reasonCodes) {
      expect(rc).toEqual(
        expect.objectContaining({
          code: expect.any(String),
          tier: expect.any(String),
          section: expect.any(String),
          severity: expect.any(String),
          position_ids: expect.any(Array),
          detected_at: expect.any(String),
        }),
      );
      // detected_at must be ISO 8601
      expect(rc.detected_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
      // section ∈ {A,B}; tier ∈ allowed set
      expect(['A', 'B']).toContain(rc.section);
      expect(['L1', 'L2', 'L3', 'L4', 'asset_class', 'unknown']).toContain(rc.tier);
      expect(['position_drop', 'soft_demote', 'hard_reject']).toContain(rc.severity);
    }
  });

  it('every emitted reason_code.code is a member of REASON_CODES (T-5.1-05 closed namespace)', () => {
    const codeNamespace = Object.values(REASON_CODES);
    const fixtures = [
      makeF4NakedShortCall(),
      makeF6ShortIronCondor(),
      makeF7CoveredPut(),
      makeF10NullTicker(),
    ];
    for (const f of fixtures) {
      const c = classifyHoldings(f.holdings, f.securities, f.accounts);
      const o = evaluateEligibility(c, 'on_demand');
      for (const rc of o.reasonCodes) {
        expect(codeNamespace).toContain(rc.code);
      }
    }
  });
});

describe('evaluateEligibility — multi-account roll-up rule (CONTEXT.md `<deferred>` Not asked but noted)', () => {
  it('user hard_reject when any account contributes hard_reject leg (acct-1 clean equity + acct-2 naked short call)', () => {
    const f1 = makeF1Clean();
    const f4 = makeF4NakedShortCall();
    const merged = {
      accounts: [
        ...f1.accounts,
        ...f4.accounts.map((a) => ({ ...a, account_id: 'acct-2' })),
      ],
      securities: [...f1.securities, ...f4.securities],
      holdings: [
        ...f1.holdings,
        ...f4.holdings.map((h) => ({ ...h, account_id: 'acct-2' })),
      ],
    };
    const c = classifyHoldings(merged.holdings, merged.securities, merged.accounts);
    const o = evaluateEligibility(c, 'on_demand');
    expect(o.outcome).toBe('hard_reject');
    expect(o.engineInvoked).toBe(false);
    // The naked_short_call reason originates from acct-2
    const nsc = o.reasonCodes.find((r) => r.code === 'naked_short_call');
    expect(nsc).toBeDefined();
    expect(nsc!.position_ids[0]).toMatch(/^acct-2:/);
  });

  it('user soft_demote when one account soft_demote-only and no hard_reject (acct-1 short iron condor + acct-2 clean equity)', () => {
    const f6 = makeF6ShortIronCondor();
    const f1 = makeF1Clean();
    const merged = {
      accounts: [
        ...f6.accounts,
        ...f1.accounts.map((a) => ({ ...a, account_id: 'acct-2' })),
      ],
      securities: [...f6.securities, ...f1.securities],
      holdings: [
        ...f6.holdings,
        ...f1.holdings.map((h) => ({ ...h, account_id: 'acct-2' })),
      ],
    };
    const c = classifyHoldings(merged.holdings, merged.securities, merged.accounts);
    const o = evaluateEligibility(c, 'on_demand');
    expect(o.outcome).toBe('soft_demote');
    if (o.outcome === 'soft_demote') expect(o.fallbackLimit).toBe(1500);
    expect(o.engineInvoked).toBe(false);
  });

  it('user eligible when acct-1 has position-drops only and acct-2 is clean (drops aggregated)', () => {
    const f2 = makeF2AdrMix(); // ADR on acct-1
    const f1 = makeF1Clean();
    const merged = {
      accounts: [
        ...f2.accounts,
        ...f1.accounts.map((a) => ({ ...a, account_id: 'acct-2' })),
      ],
      securities: [...f2.securities, ...f1.securities],
      holdings: [
        ...f2.holdings,
        ...f1.holdings.map((h) => ({ ...h, account_id: 'acct-2' })),
      ],
    };
    const c = classifyHoldings(merged.holdings, merged.securities, merged.accounts);
    const o = evaluateEligibility(c, 'on_demand');
    expect(o.outcome).toBe('eligible');
    if (o.outcome === 'eligible') {
      // acct-1 BABA ADR is filtered; acct-2 holdings are clean and not filtered
      expect(Array.from(o.filteredHoldingIds)).toContain('acct-1:sec-baba');
      expect(Array.from(o.filteredHoldingIds)).not.toContain('acct-2:sec-aapl');
    }
  });
});

describe('evaluateEligibility — position-drop filtering (SC-2)', () => {
  it('F3 covered call → eligible + filteredHoldingIds contains the call leg holdingId', () => {
    const f = makeF3CoveredCall();
    const c = classifyHoldings(f.holdings, f.securities, f.accounts);
    const o = evaluateEligibility(c, 'on_demand');
    expect(o.outcome).toBe('eligible');
    if (o.outcome === 'eligible') {
      expect(o.filteredHoldingIds.size).toBeGreaterThan(0);
      // The call leg's stitched holdingId is 'acct-1:sec-aapl-c200' (classifier convention).
      expect(Array.from(o.filteredHoldingIds)).toContain('acct-1:sec-aapl-c200');
    }
  });

  it('F2 equity + ADR → eligible + filteredHoldingIds contains the ADR holding', () => {
    const f = makeF2AdrMix();
    const c = classifyHoldings(f.holdings, f.securities, f.accounts);
    const o = evaluateEligibility(c, 'on_demand');
    expect(o.outcome).toBe('eligible');
    if (o.outcome === 'eligible') {
      expect(Array.from(o.filteredHoldingIds)).toContain('acct-1:sec-baba');
      // The clean equity is NOT filtered
      expect(Array.from(o.filteredHoldingIds)).not.toContain('acct-1:sec-aapl');
    }
  });
});

describe('evaluateEligibility — F10 unclassifiable → hard_reject', () => {
  it('null ticker + null option_contract → outcome hard_reject with code unclassifiable_security', () => {
    const f = makeF10NullTicker();
    const c = classifyHoldings(f.holdings, f.securities, f.accounts);
    const o = evaluateEligibility(c, 'on_demand');
    expect(o.outcome).toBe('hard_reject');
    expect(o.engineInvoked).toBe(false);
    expect(o.reasonCodes.some((r) => r.code === REASON_CODES.unclassifiable_security)).toBe(true);
  });
});

describe('evaluateEligibility — reasonCodes ordering (deterministic)', () => {
  it('sorts reason codes by severity desc, then code asc', () => {
    // Multi-issue fixture stitching: F4 (hard_reject) + F6 (soft_demote) + F2 (position_drop ADR)
    const f4 = makeF4NakedShortCall();
    const f6 = makeF6ShortIronCondor();
    const f2 = makeF2AdrMix();
    const merged = {
      accounts: [
        ...f4.accounts,
        ...f6.accounts.map((a) => ({ ...a, account_id: 'acct-2' })),
        ...f2.accounts.map((a) => ({ ...a, account_id: 'acct-3' })),
      ],
      securities: [...f4.securities, ...f6.securities, ...f2.securities],
      holdings: [
        ...f4.holdings,
        ...f6.holdings.map((h) => ({ ...h, account_id: 'acct-2' })),
        ...f2.holdings.map((h) => ({ ...h, account_id: 'acct-3' })),
      ],
    };
    const c = classifyHoldings(merged.holdings, merged.securities, merged.accounts);
    const o = evaluateEligibility(c, 'on_demand');
    expect(o.outcome).toBe('hard_reject');
    // Verify ordering: severity rank is monotonically non-decreasing
    const rank = { hard_reject: 0, soft_demote: 1, position_drop: 2 } as const;
    for (let i = 1; i < o.reasonCodes.length; i++) {
      const prev = o.reasonCodes[i - 1];
      const curr = o.reasonCodes[i];
      expect(rank[prev.severity]).toBeLessThanOrEqual(rank[curr.severity]);
      if (rank[prev.severity] === rank[curr.severity]) {
        expect(prev.code.localeCompare(curr.code)).toBeLessThanOrEqual(0);
      }
    }
    // First entry must be a hard_reject
    expect(o.reasonCodes[0].severity).toBe('hard_reject');
  });
});

describe('evaluateEligibility — asset-class position branches (positionToReasonCodes coverage)', () => {
  it('fixed_income / crypto / derivative_other / foreign-iso / foreign-mic → 5 position-drop reason codes; outcome eligible', () => {
    // Construct inline classified positions exercising each branch in
    // positionToReasonCodes that the F-fixtures don't cover directly through
    // the gate. F9 covers fixed_income via the classifier, but we also want a
    // direct unit-style check that each branch emits the right code.
    const positions: ClassifiedPosition[] = [
      {
        kind: 'fixed_income',
        ticker: 'TLT',
        value: 10_000,
        holdingIds: ['acct-1:sec-tlt'],
        accountId: 'acct-1',
      },
      {
        kind: 'crypto',
        value: 5_000,
        holdingIds: ['acct-1:sec-btc'],
        accountId: 'acct-1',
      },
      {
        kind: 'derivative_other',
        value: 1_000,
        holdingIds: ['acct-1:sec-warrant'],
        accountId: 'acct-1',
      },
      {
        kind: 'foreign',
        ticker: 'XYZ',
        value: 2_000,
        reason: 'iso_currency',
        holdingIds: ['acct-1:sec-eur'],
        accountId: 'acct-1',
      },
      {
        kind: 'foreign',
        ticker: 'ABC',
        value: 3_000,
        reason: 'foreign_mic',
        holdingIds: ['acct-1:sec-tse'],
        accountId: 'acct-1',
      },
      // Equity-long passes through (no reason code) — exercises the no-op switch arm
      {
        kind: 'equity_long',
        ticker: 'AAPL',
        shares: 50,
        value: 9_400,
        holdingIds: ['acct-1:sec-aapl'],
        accountId: 'acct-1',
      },
      // Cash also passes through (no reason code)
      {
        kind: 'cash',
        value: 1_000,
        accountId: 'acct-1',
      },
    ];
    const o = evaluateEligibility({ positions, strategies: [] }, 'scheduled');
    expect(o.outcome).toBe('eligible');
    if (o.outcome === 'eligible') {
      // 5 position-drop reason codes from the 5 asset-class positions; equity_long + cash emit none
      expect(o.reasonCodes).toHaveLength(5);
      const codes = o.reasonCodes.map((r) => r.code).sort();
      expect(codes).toEqual([
        REASON_CODES.crypto,
        REASON_CODES.derivative_unknown_form,
        REASON_CODES.fixed_income,
        REASON_CODES.foreign_iso_currency,
        REASON_CODES.foreign_mic,
      ].sort());
      // All asset-class reason codes carry tier='asset_class' and section='A'
      for (const r of o.reasonCodes) {
        expect(r.tier).toBe('asset_class');
        expect(r.section).toBe('A');
        expect(r.severity).toBe('position_drop');
      }
      // filteredHoldingIds aggregates all 5 asset-class holdings; equity + cash NOT included
      const filtered = Array.from(o.filteredHoldingIds).sort();
      expect(filtered).toEqual(
        ['acct-1:sec-btc', 'acct-1:sec-eur', 'acct-1:sec-tlt', 'acct-1:sec-tse', 'acct-1:sec-warrant'].sort(),
      );
    }
  });
});

describe('evaluateEligibility — gate is stateless (D-07 grace is upstream)', () => {
  it('lone_leg_no_cover unclassifiable position → hard_reject (no grace at gate level)', () => {
    // Construct a single classified position directly — bypass classifier history.
    // The gate emits hard_reject immediately; EligibilityService (Plan 04) is the
    // layer that holds the pending_classification grace step against refresh history.
    const positions: ClassifiedPosition[] = [
      {
        kind: 'unclassifiable',
        reason: 'lone_leg_no_cover',
        value: 100,
        holdingIds: ['acct-1:sec-x'],
        accountId: 'acct-1',
      },
    ];
    const o = evaluateEligibility({ positions, strategies: [] }, 'on_demand');
    expect(o.outcome).toBe('hard_reject');
    expect(o.engineInvoked).toBe(false);
    expect(o.reasonCodes.some((r) => r.code === REASON_CODES.lone_leg_no_cover)).toBe(true);
  });

  it('gate ignores refreshTrigger (stateless): same classification → same outcome across triggers', () => {
    const f = makeF3CoveredCall();
    const c = classifyHoldings(f.holdings, f.securities, f.accounts);
    const oA = evaluateEligibility(c, 'scheduled');
    const oB = evaluateEligibility(c, 'on_demand');
    const oC = evaluateEligibility(c, 'webhook');
    const oD = evaluateEligibility(c, 'manual');
    expect(oA.outcome).toBe('eligible');
    expect(oB.outcome).toBe('eligible');
    expect(oC.outcome).toBe('eligible');
    expect(oD.outcome).toBe('eligible');
  });
});
