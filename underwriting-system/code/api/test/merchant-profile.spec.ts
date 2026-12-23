// merchant-profile.spec.ts — the §11 consolidated MerchantProfile unit spec
// (Plan 10.5-07, Task 1/2 — REQ-6 + REQ-7 per-lender surface, D-13).
//
// Runs in the FAST unit runner (no DB). These tests exercise the PURE assembly helpers
// of MerchantProfileService — provenance tagging, two-account inter-account-transfer
// netting, and the profile -> ScrubSnapshot parity guard (RESEARCH Pitfall 3, the
// regression-risk step) — without touching Prisma or the DB.
//
// The acceptance bar (10.5-07 Tasks 1 + 2):
//   - every numeric field on the assembled profile carries a {computed|stated|unavailable}
//     provenance tag + an inputs object
//   - for a two-account synthetic merchant the AGGREGATE revenue EXCLUDES the inter-account
//     transfer (== Σ per-account transfer-net true_revenue)
//   - FICO / time-in-business / requested advance are 'stated'; revenue / ADB / DSCR /
//     supportable advance are 'computed'; holdback (card volume not isolable) is 'unavailable'
//   - the profile -> ScrubSnapshot derivation is BYTE-IDENTICAL to the old buildScrubSnapshot
//     output for each of the five selling-state fixtures (the parity guard, Task 2 Test 1)

import {
  assembleProfile,
  profileToScrubSnapshot,
  type ScrubMetricRow,
  type MerchantProfileSource,
} from '../src/profile/merchant-profile.assembly';
import type { ScrubSnapshot } from '../src/matching/types';

/** A ScrubMetric-shaped row ({value:{value,basis},inputs}) for one named headline metric. */
function metricRow(name: string, value: number | string, inputs: unknown = {}): ScrubMetricRow {
  return { name, value: { value: String(value), basis: `${name} basis` }, inputs };
}

// ── Two-account synthetic merchant mirroring tests/fixtures/multi_account.py ─────────────────
// Account A: 9000 + 6000 genuine revenue, 5000 outbound transfer (debit, not revenue).
// Account B: 4000 genuine revenue + 5000 inbound INTERNAL TRANSFER (excluded from true_revenue).
// Per-account true_revenue is ALREADY transfer-net (the worker _TRANSFER_TOKENS exclusion):
//   account A true_revenue = 15000.00 ; account B true_revenue = 4000.00
// Aggregate revenue = Σ per-account true_revenue = 19000.00 (the 5000 transfer is netted out).
const ACCOUNT_A_TRUE_REVENUE = 15_000;
const ACCOUNT_B_TRUE_REVENUE = 4_000;
const EXPECTED_AGGREGATE_REVENUE = 19_000; // transfer (5000) excluded
const INTER_ACCOUNT_TRANSFER = 5_000;

function twoAccountSource(): MerchantProfileSource {
  return {
    dealId: 'deal_two_acct',
    merchantInfo: { fico: 720, requestedAdvance: 50_000 },
    timeInBusinessMonths: 36,
    naics: '722511',
    state: 'NY',
    // Two per-account metric sets (each carries its own transfer-net true_revenue).
    perAccount: [
      {
        account: 'XXXXXX1001',
        metrics: [
          metricRow('true_revenue', ACCOUNT_A_TRUE_REVENUE, {
            qualifying_credits: '15000.00',
          }),
          metricRow('average_daily_balance', 8_000),
          metricRow('negative_days', 0),
          metricRow('nsf_count', 0),
        ],
      },
      {
        account: 'XXXXXX2002',
        metrics: [
          metricRow('true_revenue', ACCOUNT_B_TRUE_REVENUE, {
            qualifying_credits: '4000.00',
            // the inbound inter-account transfer was excluded from true_revenue.
            excluded: [
              { description: 'INTERNAL TRANSFER FROM XXXXXX1001', amount: '5000.00', rule: 'transfer' },
            ],
          }),
          metricRow('average_daily_balance', 3_000),
          metricRow('negative_days', 1),
          metricRow('nsf_count', 0),
        ],
      },
    ],
  };
}

/** A single-account source carrying the §8/§12 computed metrics + a holdback-unavailable marker. */
function singleAccountSource(overrides: Partial<MerchantProfileSource> = {}): MerchantProfileSource {
  return {
    dealId: 'deal_single',
    merchantInfo: { fico: 680, requestedAdvance: 100_000 },
    timeInBusinessMonths: 24,
    naics: '722511',
    state: 'NJ',
    perAccount: [
      {
        account: 'XXXXXX3003',
        metrics: [
          metricRow('true_revenue', 60_000),
          metricRow('average_daily_balance', 25_000),
          metricRow('negative_days', 2),
          metricRow('nsf_count', 1),
          metricRow('dscr_proxy', '0.3333'),
          metricRow('fixed_obligations_total', 20_000),
          metricRow('supportable_advance_high', 90_000),
          // holdback persisted as 0 with provenance carried in inputs (Plan 10.5-03 convention).
          metricRow('holdback_capacity', 0, { provenance: 'unavailable', reason: 'card volume not isolable' }),
        ],
      },
    ],
    ...overrides,
  };
}

describe('MerchantProfile assembly — §11 consolidated profile [Plan 10.5-07, REQ-6]', () => {
  // ── Test 1: every numeric field carries a {computed|stated|unavailable} tag + inputs ───────
  it('tags every numeric field with a {computed|stated|unavailable} provenance + an inputs object', () => {
    const profile = assembleProfile(singleAccountSource());

    const numericFields = [
      profile.monthlyRevenue,
      profile.averageDailyBalance,
      profile.negativeDays,
      profile.nsfCount,
      profile.dscrProxy,
      profile.fixedObligationsTotal,
      profile.supportableAdvance,
      profile.fico,
      profile.timeInBusinessMonths,
      profile.requestedAdvance,
      profile.holdbackCapacity,
    ];
    for (const field of numericFields) {
      expect(['computed', 'stated', 'unavailable']).toContain(field.provenance);
      expect(field).toHaveProperty('inputs');
      expect(typeof field.inputs).toBe('object');
    }
  });

  // ── Test 2: two-account aggregate revenue EXCLUDES the inter-account transfer ──────────────
  it('nets inter-account transfers: aggregate revenue == Σ per-account transfer-net true_revenue', () => {
    const profile = assembleProfile(twoAccountSource());
    // aggregate = 15000 + 4000 = 19000 ; the 5000 transfer is netted out (already excluded
    // from each per-account true_revenue, never re-summed from raw credits — Pitfall 5).
    expect(profile.monthlyRevenue.value).toBe(EXPECTED_AGGREGATE_REVENUE);
    expect(profile.monthlyRevenue.value).toBe(ACCOUNT_A_TRUE_REVENUE + ACCOUNT_B_TRUE_REVENUE);
    // the transfer is NOT added back into revenue.
    expect(profile.monthlyRevenue.value).not.toBe(EXPECTED_AGGREGATE_REVENUE + INTER_ACCOUNT_TRANSFER);
    expect(profile.monthlyRevenue.provenance).toBe('computed');
  });

  // ── Test 3: the provenance taxonomy (computed vs stated vs unavailable) ────────────────────
  it('classifies provenance correctly: revenue/ADB/DSCR/advance computed, FICO/TIB/requested stated, holdback unavailable', () => {
    const profile = assembleProfile(singleAccountSource());

    expect(profile.monthlyRevenue.provenance).toBe('computed');
    expect(profile.averageDailyBalance.provenance).toBe('computed');
    expect(profile.dscrProxy.provenance).toBe('computed');
    expect(profile.supportableAdvance.provenance).toBe('computed');

    expect(profile.fico.provenance).toBe('stated');
    expect(profile.timeInBusinessMonths.provenance).toBe('stated');
    expect(profile.requestedAdvance.provenance).toBe('stated');

    // holdback is not computable when card-settlement volume is not isolable (D-08) -> unavailable.
    expect(profile.holdbackCapacity.provenance).toBe('unavailable');
  });

  // ── Test 4: the profile merges the §9 cross-reference + the §12 per-lender capacity ────────
  it('merges the §9 cross-reference discrepancies + the §12 per-lender capacity', () => {
    const profile = assembleProfile(singleAccountSource(), {
      crossReference: {
        checks: [
          { check: 'holder_name', bucket: 'mismatch', similarity: 40, compared: { statement: 'A', application: 'B' }, detail: 'name differs' },
        ],
        raised: 1,
      },
      perLenderCapacity: [
        {
          lenderId: 'lender_1',
          capacity: { supportableAdvance: 72_000, revenueHeadroom: 0.5, balanceHeadroom: 1, inputs: {} },
        },
      ],
    });

    expect(profile.crossReference).not.toBeNull();
    expect(profile.crossReference?.raised).toBe(1);
    expect(profile.crossReference?.checks[0].check).toBe('holder_name');
    expect(profile.perLenderCapacity).toHaveLength(1);
    expect(profile.perLenderCapacity[0].lenderId).toBe('lender_1');
    expect(profile.perLenderCapacity[0].capacity.supportableAdvance).toBe(72_000);
  });
});

describe('profile -> ScrubSnapshot parity guard [Plan 10.5-07, Task 2 Test 1 — RESEARCH Pitfall 3]', () => {
  // The OLD buildScrubSnapshot logic, replicated here as the parity oracle: it maps the
  // headline scrub_metric rows + the Deal intake fields into a ScrubSnapshot exactly as
  // matching.service.ts did before the refactor. The profile-derived snapshot MUST be
  // byte-identical to this for the five selling-state fields.
  function oldBuildScrubSnapshot(src: MerchantProfileSource): ScrubSnapshot {
    const headline = new Map<string, number>();
    for (const acct of src.perAccount) {
      for (const m of acct.metrics) {
        const v = (m.value as { value?: unknown })?.value;
        const num = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
        if (Number.isFinite(num)) {
          // the OLD path read a single (last-write-wins) account; for the parity fixtures
          // there is exactly one account so this matches the legacy single-account behavior.
          headline.set(m.name, num);
        }
      }
    }
    const merchant = (src.merchantInfo ?? {}) as Record<string, unknown>;
    const fico = Number(merchant.fico);
    const requested = Number(merchant.requestedAdvance);
    return {
      monthlyRevenue: headline.get('true_revenue') ?? 0,
      timeInBusinessMonths: src.timeInBusinessMonths ?? 0,
      fico: Number.isFinite(fico) ? fico : 0,
      naics: src.naics,
      state: src.state,
      averageDailyBalance: headline.get('average_daily_balance') ?? 0,
      negativeDays: headline.get('negative_days') ?? 0,
      nsfCount: headline.get('nsf_count') ?? 0,
      requestedAdvance: Number.isFinite(requested) ? requested : undefined,
    };
  }

  // The five selling-state-shaped single-account fixtures (the parity guard runs per-fixture).
  const fixtures: Record<string, MerchantProfileSource> = {
    healthy: singleAccountSource(),
    zeroMetrics: {
      dealId: 'd0',
      merchantInfo: {},
      timeInBusinessMonths: null,
      naics: null,
      state: null,
      perAccount: [{ account: 'X', metrics: [] }],
    },
    highRevenue: singleAccountSource({ perAccount: [{ account: 'Xh', metrics: [metricRow('true_revenue', 250_000), metricRow('average_daily_balance', 90_000), metricRow('negative_days', 0), metricRow('nsf_count', 0)] }] }),
    distressed: singleAccountSource({ perAccount: [{ account: 'Xd', metrics: [metricRow('true_revenue', 30_000), metricRow('average_daily_balance', 1_500), metricRow('negative_days', 14), metricRow('nsf_count', 9)] }] }),
    noFico: singleAccountSource({ merchantInfo: { requestedAdvance: 40_000 } }),
  };

  for (const [name, src] of Object.entries(fixtures)) {
    it(`profile-derived ScrubSnapshot is byte-identical to the old path (${name})`, () => {
      const oldSnapshot = oldBuildScrubSnapshot(src);
      const profile = assembleProfile(src);
      const newSnapshot = profileToScrubSnapshot(profile);
      // Byte-identical for the five selling-state fields (and the intake fields too).
      expect(newSnapshot).toEqual(oldSnapshot);
    });
  }
});

describe('FICO + requestedAdvance data-correctness [Stream A — the matcher sees real inputs]', () => {
  // ── FICO: the assembly reads the key intake ACTUALLY writes (merchantInfo.ficoIfProvided) ──────
  it('flows FICO from merchantInfo.ficoIfProvided (the key the create-deal DTO + demo write)', () => {
    const profile = assembleProfile(singleAccountSource({ merchantInfo: { ficoIfProvided: 712 } }));
    expect(profile.fico.value).toBe(712);
    expect(profile.fico.provenance).toBe('stated');
    expect(profile.fico.inputs.source).toBe('merchantInfo.ficoIfProvided');
    // and it reaches the matcher's snapshot (the field the FICO-floor knockout scores).
    expect(profileToScrubSnapshot(profile).fico).toBe(712);
  });

  it('prefers ficoIfProvided over a legacy merchantInfo.fico when both are present', () => {
    const profile = assembleProfile(
      singleAccountSource({ merchantInfo: { ficoIfProvided: 700, fico: 500 } }),
    );
    expect(profile.fico.value).toBe(700);
    expect(profile.fico.inputs.source).toBe('merchantInfo.ficoIfProvided');
  });

  it('falls back to a legacy merchantInfo.fico when ficoIfProvided is absent', () => {
    const profile = assembleProfile(singleAccountSource({ merchantInfo: { fico: 680 } }));
    expect(profile.fico.value).toBe(680);
    expect(profile.fico.inputs.source).toBe('merchantInfo.fico');
  });

  it('yields FICO 0 (never NaN) when neither key is present', () => {
    const profile = assembleProfile(singleAccountSource({ merchantInfo: {} }));
    expect(profile.fico.value).toBe(0);
    expect(Number.isFinite(profile.fico.value)).toBe(true);
    expect(profileToScrubSnapshot(profile).fico).toBe(0);
  });

  // ── requestedAdvance: derived from the currency STRING intake actually stores ───────────────────
  it('derives requestedAdvance from the currency string at recordDetails.business.requestedAmount', () => {
    const profile = assembleProfile(
      singleAccountSource({
        merchantInfo: {},
        recordDetails: { business: { requestedAmount: '$125,000' } },
      }),
    );
    expect(profile.requestedAdvance.value).toBe(125_000);
    expect(profile.requestedAdvance.provenance).toBe('stated');
    expect(profile.requestedAdvance.inputs.source).toBe('recordDetails.business.requestedAmount');
    // and it reaches the matcher's snapshot (the field the advance-size knockout scores).
    expect(profileToScrubSnapshot(profile).requestedAdvance).toBe(125_000);
  });

  it('strips $, commas, and whitespace from the requested amount (e.g. "  $1,250,000.50 ")', () => {
    const profile = assembleProfile(
      singleAccountSource({
        merchantInfo: {},
        recordDetails: { business: { requestedAmount: '  $1,250,000.50 ' } },
      }),
    );
    expect(profile.requestedAdvance.value).toBe(1_250_000.5);
  });

  it('prefers recordDetails.business.requestedAmount over a numeric merchantInfo.requestedAdvance', () => {
    const profile = assembleProfile(
      singleAccountSource({
        merchantInfo: { requestedAdvance: 40_000 },
        recordDetails: { business: { requestedAmount: '90000' } },
      }),
    );
    expect(profile.requestedAdvance.value).toBe(90_000);
    expect(profile.requestedAdvance.inputs.source).toBe('recordDetails.business.requestedAmount');
  });

  it('falls back to a numeric merchantInfo.requestedAdvance when the record has no amount', () => {
    const profile = assembleProfile(
      singleAccountSource({ merchantInfo: { requestedAdvance: 55_000 }, recordDetails: {} }),
    );
    expect(profile.requestedAdvance.value).toBe(55_000);
    expect(profile.requestedAdvance.inputs.source).toBe('merchantInfo.requestedAdvance');
    expect(profileToScrubSnapshot(profile).requestedAdvance).toBe(55_000);
  });

  it('leaves requestedAdvance unstated (snapshot undefined) when absent or unparseable', () => {
    for (const rd of [undefined, {}, { business: { requestedAmount: '' } }, { business: { requestedAmount: 'N/A' } }]) {
      const profile = assembleProfile(
        singleAccountSource({ merchantInfo: {}, recordDetails: rd }),
      );
      expect(profile.requestedAdvance.value).toBe(0);
      expect(profile.requestedAdvance.inputs.stated).toBe(false);
      // profileToScrubSnapshot mirrors the old path: undefined when nothing was stated (Pitfall 3).
      expect(profileToScrubSnapshot(profile).requestedAdvance).toBeUndefined();
    }
  });

  it('keeps a legitimately-stated $0 as a stated 0 (not collapsed to undefined)', () => {
    const profile = assembleProfile(
      singleAccountSource({ merchantInfo: {}, recordDetails: { business: { requestedAmount: '$0' } } }),
    );
    expect(profile.requestedAdvance.value).toBe(0);
    expect(profile.requestedAdvance.inputs.stated).toBe(true);
    expect(profileToScrubSnapshot(profile).requestedAdvance).toBe(0);
  });
});

function _suppressUnused(_x: ScrubSnapshot): void {}
void _suppressUnused;
