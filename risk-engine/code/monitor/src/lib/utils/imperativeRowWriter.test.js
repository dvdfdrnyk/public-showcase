import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  writePositionRowCells,
  writeCashRowCells,
  writeVarCardCells,
  writeVarStatusLabel,
  writeOrderEntryCells,
  writePosSelectOptions,
  writeLmtQueueRowCells,
  writePositionPathCells,
} from './imperativeRowWriter.js';

// Plain-object refs matching the textContent + style.color/background contract
// that DOM elements satisfy in production. Vitest runs in node env without
// jsdom (no `environment: 'jsdom'` in vite.config.js); the helper writes
// only `.textContent` and `.style.<prop>` so plain objects suffice and the
// test stays at the helper-logic layer per `reconcilerAttribution.test.js:8-14`
// convention. React-component behaviors (ref wiring, hzCappedSubscribe
// lifecycle) ride the manual smoke walkthrough + chrome-devtools-mcp gate.
function mockCell() {
  return { textContent: '', style: {} };
}

function mockRowRefs() {
  return {
    row:    mockCell(),
    cur:    mockCell(),
    mktVal: mockCell(),
    wt:     mockCell(),
    pnlUSD: mockCell(),
    pnlPct: mockCell(),
    high:   mockCell(),
    low:    mockCell(),
  };
}

describe('writePositionRowCells — text formatting', () => {
  let refs;
  beforeEach(() => { refs = mockRowRefs(); });

  it('writes formatted price + market-value + weight + pnl + high/low text', () => {
    writePositionRowCells(refs, {
      px: 123.45, entryPrice: 100, shares: 10, mv: 5000,
      dailyHigh: 125.50, dailyLow: 122.10,
    });
    // px = 123.45 → '$123.45'; mktVal = 1234.50 → fmt$(1234.5) = '$1,234.50'
    expect(refs.cur.textContent).toBe('$123.45');
    expect(refs.mktVal.textContent).toBe('$1,234.50');
    // wt = 1234.5 / 5000 = 0.2469 → fmtPct2 = '24.69%'
    expect(refs.wt.textContent).toBe('24.69%');
    // pnlUSD = (123.45 - 100) * 10 = 234.50 → fmt$ = '$234.50'
    expect(refs.pnlUSD.textContent).toBe('$234.50');
    // pnlPct = 23.45/100 = 0.2345 → fmtPct = '23.45%'
    expect(refs.pnlPct.textContent).toBe('23.45%');
    expect(refs.high.textContent).toBe('$125.50');
    expect(refs.low.textContent).toBe('$122.10');
  });

  it('writes negative pnl with Beta-6 minus formatting', () => {
    writePositionRowCells(refs, {
      px: 80, entryPrice: 100, shares: 10, mv: 1000,
      dailyHigh: 82, dailyLow: 78,
    });
    // pnlUSD = -200 → fmt$(-200) = '−$200.00' (Unicode minus, no plus prefix)
    expect(refs.pnlUSD.textContent).toBe('−$200.00');
    // pnlPct uses native toFixed() which emits ASCII '-' for negatives (no
    // Beta-6-style Unicode minus; mirrors current PositionMonitor rendering).
    expect(refs.pnlPct.textContent).toBe('-20.00%');
  });
});

describe('writePositionRowCells — row background by pnl sign', () => {
  let refs;
  beforeEach(() => { refs = mockRowRefs(); });

  it('paints positive background when pnl > +0.01', () => {
    writePositionRowCells(refs, {
      px: 100.01, entryPrice: 100, shares: 100, mv: 10000,
      dailyHigh: 100.01, dailyLow: 100,
    });
    // pnlUSD = 0.01 * 100 = 1.0 > threshold
    expect(refs.row.style.background).toBe('rgba(22,163,74,.04)');
  });

  it('paints negative background when pnl < −0.01', () => {
    writePositionRowCells(refs, {
      px: 99.99, entryPrice: 100, shares: 100, mv: 10000,
      dailyHigh: 100, dailyLow: 99.99,
    });
    // pnlUSD = -0.01 * 100 = -1.0 < -threshold
    expect(refs.row.style.background).toBe('rgba(220,38,38,.04)');
  });

  it('paints neutral (transparent) when pnl within ±0.01', () => {
    writePositionRowCells(refs, {
      px: 100, entryPrice: 100, shares: 100, mv: 10000,
      dailyHigh: 100, dailyLow: 100,
    });
    expect(refs.row.style.background).toBe('transparent');
  });
});

describe('writePositionRowCells — weight color tiers', () => {
  let refs;
  beforeEach(() => { refs = mockRowRefs(); });

  it('flags weight > 25% as danger red', () => {
    writePositionRowCells(refs, {
      px: 30, entryPrice: 30, shares: 100, mv: 10000,
      dailyHigh: 30, dailyLow: 30,
    });
    // wt = 3000/10000 = 0.30 > 0.25
    expect(refs.wt.style.color).toBe('#f87171');
  });

  it('flags weight > 20% as warn orange', () => {
    writePositionRowCells(refs, {
      px: 22, entryPrice: 22, shares: 100, mv: 10000,
      dailyHigh: 22, dailyLow: 22,
    });
    // wt = 2200/10000 = 0.22 > 0.20 but <= 0.25
    expect(refs.wt.style.color).toBe('#f59e0b');
  });

  it('uses inherit when weight ≤ 20%', () => {
    writePositionRowCells(refs, {
      px: 10, entryPrice: 10, shares: 100, mv: 10000,
      dailyHigh: 10, dailyLow: 10,
    });
    expect(refs.wt.style.color).toBe('inherit');
  });
});

describe('writePositionRowCells — pnl color', () => {
  let refs;
  beforeEach(() => { refs = mockRowRefs(); });

  it('paints positive pnl green (≥0)', () => {
    writePositionRowCells(refs, {
      px: 105, entryPrice: 100, shares: 10, mv: 1050,
      dailyHigh: 105, dailyLow: 100,
    });
    expect(refs.pnlUSD.style.color).toBe('#4ade80');
    expect(refs.pnlPct.style.color).toBe('#4ade80');
  });

  it('paints negative pnl red (<0)', () => {
    writePositionRowCells(refs, {
      px: 95, entryPrice: 100, shares: 10, mv: 950,
      dailyHigh: 100, dailyLow: 95,
    });
    expect(refs.pnlUSD.style.color).toBe('#f87171');
    expect(refs.pnlPct.style.color).toBe('#f87171');
  });

  it('paints zero pnl green (boundary: ≥0)', () => {
    writePositionRowCells(refs, {
      px: 100, entryPrice: 100, shares: 10, mv: 1000,
      dailyHigh: 100, dailyLow: 100,
    });
    // pnlUSD = 0, >=0 → green per the Beta-6 mapping
    expect(refs.pnlUSD.style.color).toBe('#4ade80');
  });
});

describe('writePositionRowCells — edges', () => {
  let refs;
  beforeEach(() => { refs = mockRowRefs(); });

  it('guards against entryPrice = 0 (no Infinity in pnlPct)', () => {
    writePositionRowCells(refs, {
      px: 100, entryPrice: 0, shares: 10, mv: 1000,
      dailyHigh: 100, dailyLow: 100,
    });
    // entryPrice = 0 short-circuits to pnlPct = 0
    expect(refs.pnlPct.textContent).toBe('0.00%');
  });

  it('guards against mv = 0 (weight clamps to 0%)', () => {
    writePositionRowCells(refs, {
      px: 100, entryPrice: 100, shares: 10, mv: 0,
      dailyHigh: 100, dailyLow: 100,
    });
    expect(refs.wt.textContent).toBe('0.00%');
    expect(refs.wt.style.color).toBe('inherit');
  });
});

describe('writeCashRowCells', () => {
  it('writes cash mktVal + weight', () => {
    const refs = { mktVal: mockCell(), wt: mockCell() };
    writeCashRowCells(refs, { cash: 2500, mv: 10000 });
    expect(refs.mktVal.textContent).toBe('$2,500.00');
    // 2500/10000 = 0.25 → '25.00%'
    expect(refs.wt.textContent).toBe('25.00%');
  });

  it('clamps weight to 0% when mv = 0', () => {
    const refs = { mktVal: mockCell(), wt: mockCell() };
    writeCashRowCells(refs, { cash: 1000, mv: 0 });
    expect(refs.mktVal.textContent).toBe('$1,000.00');
    expect(refs.wt.textContent).toBe('0.00%');
  });
});

// Slice 21b — VarCard cell + status label writers
function mockVarCardRefs() {
  return {
    v95:  mockCell(),
    v99:  mockCell(),
    es99: mockCell(),
    v995: mockCell(),
    v99p: mockCell(),
  };
}

describe('writeVarCardCells — populated values', () => {
  let refs;
  beforeEach(() => { refs = mockVarCardRefs(); });

  it('writes formatted USD for v95/v99/es99/v995 and pct for v99p', () => {
    writeVarCardCells(refs, {
      values: { v95: 1234.56, v99: 1789.01, es99: 2100, v995: 2345.67, v99p: 0.0234 },
    });
    expect(refs.v95.textContent).toBe('$1,234.56');
    expect(refs.v99.textContent).toBe('$1,789.01');
    expect(refs.es99.textContent).toBe('$2,100.00');
    expect(refs.v995.textContent).toBe('$2,345.67');
    // v99p uses fmtPct2 (percent formatter)
    expect(refs.v99p.textContent).toBe('2.34%');
  });

  it('sets className to "var-val" (no ph modifier) for all populated cells', () => {
    writeVarCardCells(refs, {
      values: { v95: 100, v99: 200, es99: 300, v995: 400, v99p: 0.01 },
    });
    expect(refs.v95.className).toBe('var-val');
    expect(refs.v99.className).toBe('var-val');
    expect(refs.es99.className).toBe('var-val');
    expect(refs.v995.className).toBe('var-val');
    expect(refs.v99p.className).toBe('var-val');
  });
});

describe('writeVarCardCells — null / placeholder', () => {
  let refs;
  beforeEach(() => { refs = mockVarCardRefs(); });

  it('writes placeholder dash + "var-val ph" class when values is null', () => {
    writeVarCardCells(refs, { values: null });
    expect(refs.v95.textContent).toBe('—');
    expect(refs.v95.className).toBe('var-val ph');
    expect(refs.v99p.textContent).toBe('—');
    expect(refs.v99p.className).toBe('var-val ph');
  });

  it('writes placeholder for individual missing fields within a populated values object', () => {
    writeVarCardCells(refs, {
      values: { v95: 100, v99: null, es99: 300, v995: null, v99p: 0.01 },
    });
    expect(refs.v95.className).toBe('var-val');
    expect(refs.v99.textContent).toBe('—');
    expect(refs.v99.className).toBe('var-val ph');
    expect(refs.es99.className).toBe('var-val');
    expect(refs.v995.textContent).toBe('—');
    expect(refs.v995.className).toBe('var-val ph');
    expect(refs.v99p.className).toBe('var-val');
  });

  it('treats undefined values prop the same as null', () => {
    writeVarCardCells(refs, { values: undefined });
    expect(refs.v95.textContent).toBe('—');
    expect(refs.v95.className).toBe('var-val ph');
  });
});

describe('writeVarStatusLabel', () => {
  // Date.now mock — installed per-spec so each spec can pin the elapsed
  // window precisely. Matches the hzCappedSubscribe.test.js pattern.
  let dateNowSpy;
  afterEach(() => { dateNowSpy?.mockRestore(); });

  it('writes "· updated now" when elapsed < 0.5s', () => {
    dateNowSpy = vi.spyOn(Date, 'now').mockReturnValue(10_000);
    const ref = mockCell();
    writeVarStatusLabel(ref, { updatedAt: 9_700 });  // 0.3s elapsed
    expect(ref.textContent).toBe('· updated now');
  });

  it('writes "· updated Xs ago" when elapsed ≥ 0.5s', () => {
    dateNowSpy = vi.spyOn(Date, 'now').mockReturnValue(10_000);
    const ref = mockCell();
    writeVarStatusLabel(ref, { updatedAt: 8_500 });  // 1.5s elapsed
    expect(ref.textContent).toBe('· updated 1.5s ago');
  });

  it('rounds elapsed to one decimal place', () => {
    dateNowSpy = vi.spyOn(Date, 'now').mockReturnValue(20_000);
    const ref = mockCell();
    writeVarStatusLabel(ref, { updatedAt: 17_840 });  // 2.16s elapsed
    expect(ref.textContent).toBe('· updated 2.2s ago');
  });

  it('writes empty string when updatedAt is null (pre-first-VaR-cache)', () => {
    const ref = mockCell();
    ref.textContent = 'stale leftover';  // simulate prior fill
    writeVarStatusLabel(ref, { updatedAt: null });
    expect(ref.textContent).toBe('');
  });

  it('writes empty string when updatedAt is undefined', () => {
    const ref = mockCell();
    writeVarStatusLabel(ref, { updatedAt: undefined });
    expect(ref.textContent).toBe('');
  });
});

// ── Slice 22b-i — OrderEntryPanel + PosSelect imperative writers ─────────

function mockInput() {
  return { placeholder: '' };
}

function mockOrderEntryRefs() {
  return {
    priceDisplay:        mockCell(),
    proceedsDisplay:     mockCell(),
    addMktPlaceholder:   mockInput(),
    addLmtPlaceholder:   mockInput(),
    trimLmtPlaceholder:  mockInput(),
    closeLmtPlaceholder: mockInput(),
  };
}

describe('writeOrderEntryCells — populated curPx', () => {
  let refs;
  beforeEach(() => { refs = mockOrderEntryRefs(); });

  it('writes formatted current-price text + matching placeholders', () => {
    writeOrderEntryCells(refs, { curPx: 123.45, shares: 10 });
    expect(refs.priceDisplay.textContent).toBe('$123.45');
    expect(refs.addMktPlaceholder.placeholder).toBe('123.45');
    expect(refs.addLmtPlaceholder.placeholder).toBe('123.45');
    expect(refs.trimLmtPlaceholder.placeholder).toBe('123.45');
    expect(refs.closeLmtPlaceholder.placeholder).toBe('123.45');
  });

  it('writes Est. Proceeds = curPx * shares with c-grn className', () => {
    writeOrderEntryCells(refs, { curPx: 50, shares: 200 });
    // 50 * 200 = 10,000 → fmt$ = '$10,000.00'
    expect(refs.proceedsDisplay.textContent).toBe('$10,000.00');
    expect(refs.proceedsDisplay.className).toBe('c-grn');
  });
});

describe('writeOrderEntryCells — null curPx placeholder branch', () => {
  let refs;
  beforeEach(() => { refs = mockOrderEntryRefs(); });

  it('writes "—" + empty placeholders when curPx is null', () => {
    writeOrderEntryCells(refs, { curPx: null, shares: 10 });
    expect(refs.priceDisplay.textContent).toBe('—');
    expect(refs.addMktPlaceholder.placeholder).toBe('');
    expect(refs.addLmtPlaceholder.placeholder).toBe('');
    expect(refs.trimLmtPlaceholder.placeholder).toBe('');
    expect(refs.closeLmtPlaceholder.placeholder).toBe('');
  });

  it('writes Est. Proceeds "—" + drops c-grn className when curPx is null', () => {
    writeOrderEntryCells(refs, { curPx: null, shares: 10 });
    expect(refs.proceedsDisplay.textContent).toBe('—');
    expect(refs.proceedsDisplay.className).toBe('');
  });

  it('writes Est. Proceeds "—" + drops c-grn className when shares is 0', () => {
    writeOrderEntryCells(refs, { curPx: 50, shares: 0 });
    expect(refs.proceedsDisplay.textContent).toBe('—');
    expect(refs.proceedsDisplay.className).toBe('');
  });
});

describe('writeOrderEntryCells — partial refs (tab-unmounted sites)', () => {
  it('silently skips null refs (only priceDisplay mounted, no placeholders)', () => {
    const refs = {
      priceDisplay:        mockCell(),
      proceedsDisplay:     null,
      addMktPlaceholder:   null,
      addLmtPlaceholder:   null,
      trimLmtPlaceholder:  null,
      closeLmtPlaceholder: null,
    };
    expect(() => writeOrderEntryCells(refs, { curPx: 99.99, shares: 5 })).not.toThrow();
    expect(refs.priceDisplay.textContent).toBe('$99.99');
  });
});

describe('writePosSelectOptions — option label writes', () => {
  it('writes ticker + shares + price per option', () => {
    const optionRefs = new Map();
    optionRefs.set(1, mockCell());
    optionRefs.set(2, mockCell());
    const positions = [
      { _id: 1, ticker: 'AAPL', shares: 100, entryPrice: 150 },
      { _id: 2, ticker: 'MSFT', shares:  50, entryPrice: 300 },
    ];
    writePosSelectOptions(optionRefs, { prices: [175.25, 320.10], positions });
    expect(optionRefs.get(1).textContent).toBe('AAPL — 100 sh @ $175.25');
    expect(optionRefs.get(2).textContent).toBe('MSFT — 50 sh @ $320.10');
  });

  it('falls back to entryPrice when prices is null (pre-sim)', () => {
    const optionRefs = new Map();
    optionRefs.set(1, mockCell());
    const positions = [{ _id: 1, ticker: 'AAPL', shares: 100, entryPrice: 150 }];
    writePosSelectOptions(optionRefs, { prices: null, positions });
    expect(optionRefs.get(1).textContent).toBe('AAPL — 100 sh @ $150.00');
  });

  it('skips per-position when ref is missing or null (mid-mount race)', () => {
    const optionRefs = new Map();
    optionRefs.set(1, mockCell());      // populated
    optionRefs.set(2, null);            // mid-mount race; should skip
    // posId 3 has no entry in the map at all → should skip
    const positions = [
      { _id: 1, ticker: 'AAPL', shares: 10, entryPrice: 150 },
      { _id: 2, ticker: 'MSFT', shares: 20, entryPrice: 300 },
      { _id: 3, ticker: 'GOOG', shares: 30, entryPrice: 200 },
    ];
    expect(() => writePosSelectOptions(optionRefs, {
      prices: [151, 301, 201], positions,
    })).not.toThrow();
    expect(optionRefs.get(1).textContent).toBe('AAPL — 10 sh @ $151.00');
  });
});

// ── Slice 22b-ii — LmtQueue per-row "Current" column writer ───────────────

describe('writeLmtQueueRowCells — buy/add-onto branch', () => {
  it('writes ghostPrice for buy orders', () => {
    const refs = new Map();
    refs.set('o1', mockCell());
    const orders = [{ id: 'o1', action: 'buy', ghostPrice: 49.25 }];
    writeLmtQueueRowCells(refs, { orders, prices: [], positions: [] });
    expect(refs.get('o1').textContent).toBe('$49.25');
  });

  it('writes ghostPrice for add-onto orders', () => {
    const refs = new Map();
    refs.set('o1', mockCell());
    const orders = [{ id: 'o1', action: 'add-onto', ghostPrice: 102.75 }];
    writeLmtQueueRowCells(refs, { orders, prices: [], positions: [] });
    expect(refs.get('o1').textContent).toBe('$102.75');
  });

  it('writes "—" when ghostPrice is null on buy/add-onto', () => {
    const refs = new Map();
    refs.set('o1', mockCell());
    const orders = [{ id: 'o1', action: 'buy', ghostPrice: null }];
    writeLmtQueueRowCells(refs, { orders, prices: [], positions: [] });
    expect(refs.get('o1').textContent).toBe('—');
  });
});

describe('writeLmtQueueRowCells — trim/close branch', () => {
  const positions = [
    { _id: 1, ticker: 'AAPL' },
    { _id: 2, ticker: 'MSFT' },
  ];

  it('writes live prices[posIdx] for trim orders', () => {
    const refs = new Map();
    refs.set('o1', mockCell());
    const orders = [{ id: 'o1', action: 'trim', posId: 2 }];
    writeLmtQueueRowCells(refs, {
      orders,
      prices: [150.10, 305.50],
      positions,
    });
    expect(refs.get('o1').textContent).toBe('$305.50');
  });

  it('writes live prices[posIdx] for close orders', () => {
    const refs = new Map();
    refs.set('o1', mockCell());
    const orders = [{ id: 'o1', action: 'close', posId: 1 }];
    writeLmtQueueRowCells(refs, {
      orders,
      prices: [175.25, 305.50],
      positions,
    });
    expect(refs.get('o1').textContent).toBe('$175.25');
  });

  it('writes "—" for trim/close when posId not found in positions', () => {
    const refs = new Map();
    refs.set('o1', mockCell());
    const orders = [{ id: 'o1', action: 'trim', posId: 99 }];
    writeLmtQueueRowCells(refs, {
      orders, prices: [175.25, 305.50], positions,
    });
    expect(refs.get('o1').textContent).toBe('—');
  });

  it('writes "—" when prices is null (pre-sim)', () => {
    const refs = new Map();
    refs.set('o1', mockCell());
    const orders = [{ id: 'o1', action: 'close', posId: 1 }];
    writeLmtQueueRowCells(refs, { orders, prices: null, positions });
    expect(refs.get('o1').textContent).toBe('—');
  });
});

describe('writeLmtQueueRowCells — partial refs / multi-order', () => {
  it('writes all populated refs in one pass; skips missing/null', () => {
    const refs = new Map();
    refs.set('o1', mockCell());
    refs.set('o2', mockCell());
    refs.set('o3', null);  // mid-mount race
    // o4 has no entry → should skip
    const positions = [{ _id: 1, ticker: 'AAPL' }];
    const orders = [
      { id: 'o1', action: 'buy',   ghostPrice: 50 },
      { id: 'o2', action: 'close', posId: 1 },
      { id: 'o3', action: 'buy',   ghostPrice: 60 },
      { id: 'o4', action: 'buy',   ghostPrice: 70 },
    ];
    expect(() => writeLmtQueueRowCells(refs, {
      orders, prices: [123.45], positions,
    })).not.toThrow();
    expect(refs.get('o1').textContent).toBe('$50.00');
    expect(refs.get('o2').textContent).toBe('$123.45');
  });
});

describe('writePositionPathCells — Fix 3 (2026-06-17) position-paths header writer', () => {
  // Build NBSP (U+00A0) + Unicode-minus (U+2212) from char codes so the
  // expected strings are robust against editor/encoding normalization of
  // invisible glyphs. The writer emits the same literals (Beta-6 line 5731).
  const NB = String.fromCharCode(0x00a0);
  const MI = String.fromCharCode(0x2212);
  // Detail line: "$px" + 2 NBSP + shares + 1 NBSP + "sh" + 2 NBSP + "P&L: <pnl>"
  const detail = (pxStr, sharesStr, pnlStr) =>
    `$${pxStr}${NB}${NB}${sharesStr}${NB}sh${NB}${NB}P&L: ${pnlStr}`;

  function mockPathRefs() {
    return { chg: { textContent: '', style: {} }, vol: { textContent: '' }, details: { textContent: '' } };
  }

  it('writes day-change %, green color, vol label, and the $px N sh P&L detail line', () => {
    const refs = mockPathRefs();
    // px=110, openPx=100 -> dayChg = +10.00%; cumPnl = (110-100)*100 = 1000
    writePositionPathCells(refs, { px: 110, openPx: 100, entryPrice: 100, shares: 100, blendedVol: 0.234 });
    expect(refs.chg.textContent).toBe('+10.00%');
    expect(refs.chg.style.color).toBe('var(--grn)');
    expect(refs.vol.textContent).toBe('Vol: 23.4%');
    // detail line: $110.00 + 2 NBSP + 100 + 1 NBSP + sh + 2 NBSP + P&L: +$1,000.00
    expect(refs.details.textContent).toBe(detail('110.00', '100', '+$1,000.00'));
  });

  it('writes negative day-change with red color and Unicode-minus P&L', () => {
    const refs = mockPathRefs();
    // px=90, openPx=100 -> dayChg = -10.00%; cumPnl = (90-100)*50 = -500
    writePositionPathCells(refs, { px: 90, openPx: 100, entryPrice: 100, shares: 50, blendedVol: 0 });
    expect(refs.chg.textContent).toBe('-10.00%');
    expect(refs.chg.style.color).toBe('var(--red)');
    // blendedVol 0 -> empty vol label
    expect(refs.vol.textContent).toBe('');
    // cumPnl = -500 -> Unicode minus (U+2212) + fmt$
    expect(refs.details.textContent).toBe(detail('90.00', '50', MI + '$500.00'));
  });

  it('treats openPx <= 0 as 0% day change (no divide-by-zero)', () => {
    const refs = mockPathRefs();
    writePositionPathCells(refs, { px: 120, openPx: 0, entryPrice: 100, shares: 10, blendedVol: 0.1 });
    expect(refs.chg.textContent).toBe('+0.00%');
    expect(refs.chg.style.color).toBe('var(--grn)');
  });

  it('bails out when px is null (mid-mount / pre-price race) — no writes', () => {
    const refs = mockPathRefs();
    writePositionPathCells(refs, { px: null, openPx: 100, entryPrice: 100, shares: 10, blendedVol: 0.1 });
    expect(refs.chg.textContent).toBe('');
    expect(refs.details.textContent).toBe('');
  });

  it('skips a cell whose ref is absent (partial mid-mount)', () => {
    // Only details mounted; chg + vol not yet wired.
    const refs = { details: { textContent: '' } };
    expect(() => writePositionPathCells(refs, { px: 110, openPx: 100, entryPrice: 100, shares: 100, blendedVol: 0.2 })).not.toThrow();
    expect(refs.details.textContent).toContain('P&L: +$1,000.00');
  });
});

