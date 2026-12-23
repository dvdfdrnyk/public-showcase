// Sample-portfolio library + load helper.
// Beta 6 source: PORTFOLIO_LIBRARY (lines 2419-2605), applyPreset (line 3960).
//
// Beta 6 indexed the array 1..26 with index 0 = null so the <select> values
// could be 1-based. The React port iterates the array directly, so we drop
// the leading null and use 0-based indexing.

import { useStore } from '../../store/index.js';

/** @type {Array<{ name: string, sector: string, volRange: string, p: Array<{ticker:string, price:number, shares:number}> }>} */
export const PORTFOLIO_LIBRARY = [
  { name: 'Tech Mega-Cap',           sector: 'Technology',                   volRange: '22–35%',  p: [
    { ticker: 'AAPL',  price: 172.00, shares: 50  },
    { ticker: 'MSFT',  price: 417.00, shares: 30  },
    { ticker: 'NVDA',  price: 875.00, shares: 20  },
    { ticker: 'GOOGL', price: 175.00, shares: 40  },
    { ticker: 'META',  price: 505.00, shares: 15  },
  ]},
  { name: 'Tech Growth',             sector: 'Technology / Growth',          volRange: '35–55%',  p: [
    { ticker: 'PLTR',  price: 22.50,  shares: 400 },
    { ticker: 'NET',   price: 79.00,  shares: 100 },
    { ticker: 'SNOW',  price: 135.00, shares: 60  },
    { ticker: 'DDOG',  price: 119.00, shares: 70  },
    { ticker: 'CRWD',  price: 280.00, shares: 25  },
  ]},
  { name: 'Bank Financials',         sector: 'Financials',                   volRange: '18–28%',  p: [
    { ticker: 'JPM',   price: 198.00, shares: 60  },
    { ticker: 'GS',    price: 445.00, shares: 20  },
    { ticker: 'BAC',   price: 38.00,  shares: 200 },
    { ticker: 'WFC',   price: 57.00,  shares: 150 },
    { ticker: 'MS',    price: 98.00,  shares: 80  },
  ]},
  { name: 'Pharma',                  sector: 'Healthcare / Pharma',          volRange: '20–35%',  p: [
    { ticker: 'LLY',   price: 780.00, shares: 15  },
    { ticker: 'PFE',   price: 27.00,  shares: 300 },
    { ticker: 'MRK',   price: 110.00, shares: 80  },
    { ticker: 'ABBV',  price: 165.00, shares: 60  },
    { ticker: 'BMY',   price: 53.00,  shares: 150 },
  ]},
  { name: 'Large Cap Biotech',       sector: 'Healthcare / Biotech',         volRange: '28–45%',  p: [
    { ticker: 'AMGN',  price: 315.00, shares: 30  },
    { ticker: 'GILD',  price: 85.00,  shares: 100 },
    { ticker: 'REGN',  price: 715.00, shares: 15  },
    { ticker: 'VRTX',  price: 480.00, shares: 20  },
    { ticker: 'BIIB',  price: 205.00, shares: 35  },
  ]},
  { name: 'Large Cap MedTech',       sector: 'Healthcare / MedTech',         volRange: '18–28%',  p: [
    { ticker: 'MDT',   price: 82.00,  shares: 100 },
    { ticker: 'ABT',   price: 114.00, shares: 80  },
    { ticker: 'BSX',   price: 78.00,  shares: 120 },
    { ticker: 'SYK',   price: 340.00, shares: 25  },
    { ticker: 'EW',    price: 73.00,  shares: 100 },
  ]},
  { name: 'O&G Upstream',            sector: 'Energy / E&P',                 volRange: '22–35%',  p: [
    { ticker: 'XOM',   price: 112.00, shares: 80  },
    { ticker: 'CVX',   price: 153.00, shares: 60  },
    { ticker: 'COP',   price: 108.00, shares: 80  },
    { ticker: 'EOG',   price: 122.00, shares: 70  },
    { ticker: 'PXD',   price: 235.00, shares: 35  },
  ]},
  { name: 'O&G Midstream',           sector: 'Energy / Midstream',           volRange: '18–28%',  p: [
    { ticker: 'ET',    price: 17.00,  shares: 500 },
    { ticker: 'EPD',   price: 28.00,  shares: 300 },
    { ticker: 'KMI',   price: 22.00,  shares: 400 },
    { ticker: 'WMB',   price: 38.00,  shares: 200 },
    { ticker: 'MPLX',  price: 43.00,  shares: 200 },
  ]},
  { name: 'O&G Downstream',          sector: 'Energy / Refining',            volRange: '20–32%',  p: [
    { ticker: 'PSX',   price: 138.00, shares: 60  },
    { ticker: 'VLO',   price: 135.00, shares: 60  },
    { ticker: 'MPC',   price: 157.00, shares: 50  },
    { ticker: 'HES',   price: 147.00, shares: 50  },
    { ticker: 'DK',    price: 20.00,  shares: 300 },
  ]},
  { name: 'IPPs',                    sector: 'Utilities / Power',            volRange: '25–45%',  p: [
    { ticker: 'VST',   price: 66.00,  shares: 120 },
    { ticker: 'NRG',   price: 85.00,  shares: 100 },
    { ticker: 'AES',   price: 13.00,  shares: 600 },
    { ticker: 'CEG',   price: 200.00, shares: 40  },
    { ticker: 'GEV',   price: 180.00, shares: 50  },
  ]},
  { name: 'Precious Metal Drilling', sector: 'Materials / Mining',           volRange: '28–42%',  p: [
    { ticker: 'NEM',   price: 42.00,  shares: 200 },
    { ticker: 'GOLD',  price: 17.00,  shares: 500 },
    { ticker: 'AEM',   price: 47.00,  shares: 200 },
    { ticker: 'WPM',   price: 48.00,  shares: 200 },
    { ticker: 'FNV',   price: 107.00, shares: 80  },
  ]},
  { name: 'Uranium',                 sector: 'Materials / Uranium',          volRange: '45–70%',  p: [
    { ticker: 'CCJ',   price: 42.00,  shares: 200 },
    { ticker: 'UEC',   price: 7.00,   shares: 1000},
    { ticker: 'DNN',   price: 1.80,   shares: 2000},
    { ticker: 'UUUU',  price: 6.50,   shares: 1000},
    { ticker: 'NXE',   price: 6.00,   shares: 1000},
  ]},
  { name: 'Electric Companies',      sector: 'Utilities / Electric',         volRange: '14–22%',  p: [
    { ticker: 'NEE',   price: 62.00,  shares: 150 },
    { ticker: 'DUK',   price: 100.00, shares: 80  },
    { ticker: 'SO',    price: 67.00,  shares: 120 },
    { ticker: 'AEP',   price: 90.00,  shares: 100 },
    { ticker: 'D',     price: 48.00,  shares: 180 },
  ]},
  { name: 'Consumer Staples',        sector: 'Consumer Staples',             volRange: '14–22%',  p: [
    { ticker: 'PG',    price: 163.00, shares: 60  },
    { ticker: 'KO',    price: 63.00,  shares: 150 },
    { ticker: 'PEP',   price: 148.00, shares: 60  },
    { ticker: 'WMT',   price: 90.00,  shares: 100 },
    { ticker: 'COST',  price: 870.00, shares: 10  },
  ]},
  { name: 'Consumer Discretionary',  sector: 'Consumer Discretionary',       volRange: '22–38%',  p: [
    { ticker: 'AMZN',  price: 178.00, shares: 50  },
    { ticker: 'HD',    price: 355.00, shares: 25  },
    { ticker: 'NKE',   price: 72.00,  shares: 120 },
    { ticker: 'MCD',   price: 295.00, shares: 30  },
    { ticker: 'SBUX',  price: 78.00,  shares: 100 },
  ]},
  { name: 'Military Industrials',    sector: 'Industrials / Defense',        volRange: '18–28%',  p: [
    { ticker: 'LMT',   price: 445.00, shares: 20  },
    { ticker: 'RTX',   price: 120.00, shares: 70  },
    { ticker: 'NOC',   price: 475.00, shares: 20  },
    { ticker: 'GD',    price: 256.00, shares: 35  },
    { ticker: 'BA',    price: 158.00, shares: 50  },
  ]},
  { name: 'Building Industrials',    sector: 'Industrials / Capital Goods',  volRange: '18–28%',  p: [
    { ticker: 'CAT',   price: 327.00, shares: 25  },
    { ticker: 'DE',    price: 378.00, shares: 20  },
    { ticker: 'EMR',   price: 100.00, shares: 80  },
    { ticker: 'HON',   price: 207.00, shares: 40  },
    { ticker: 'ITW',   price: 244.00, shares: 35  },
  ]},
  { name: 'ETF-based',               sector: 'Multi-Asset / ETFs',           volRange: '12–28%',  p: [
    { ticker: 'SPY',   price: 524.00, shares: 20  },
    { ticker: 'QQQ',   price: 448.00, shares: 20  },
    { ticker: 'IWM',   price: 200.00, shares: 40  },
    { ticker: 'GLD',   price: 220.00, shares: 40  },
    { ticker: 'TLT',   price: 93.00,  shares: 80  },
  ]},
  { name: 'Dividend Income',         sector: 'Multi-Sector / Income',        volRange: '14–25%',  p: [
    { ticker: 'JNJ',   price: 157.00, shares: 60  },
    { ticker: 'VZ',    price: 42.00,  shares: 200 },
    { ticker: 'T',     price: 17.00,  shares: 500 },
    { ticker: 'O',     price: 56.00,  shares: 160 },
    { ticker: 'MO',    price: 45.00,  shares: 200 },
  ]},
  { name: 'Small-Cap',               sector: 'Small-Cap / Space Tech',       volRange: '55–90%',  p: [
    { ticker: 'IONQ',  price: 12.00,  shares: 800 },
    { ticker: 'LUNR',  price: 10.00,  shares: 900 },
    { ticker: 'RKLB',  price: 17.00,  shares: 700 },
    { ticker: 'ACHR',  price: 8.00,   shares: 1000},
    { ticker: 'JOBY',  price: 6.00,   shares: 1000},
  ]},
  { name: 'REITs',                   sector: 'Real Estate',                  volRange: '18–30%',  p: [
    { ticker: 'AMT',   price: 188.00, shares: 50  },
    { ticker: 'PLD',   price: 106.00, shares: 80  },
    { ticker: 'EQIX',  price: 680.00, shares: 15  },
    { ticker: 'SPG',   price: 155.00, shares: 60  },
    { ticker: 'PSA',   price: 290.00, shares: 30  },
  ]},
  { name: 'Crypto-adjacent',         sector: 'Crypto / Digital Assets',      volRange: '65–120%', p: [
    { ticker: 'MSTR',  price: 320.00, shares: 30  },
    { ticker: 'COIN',  price: 185.00, shares: 50  },
    { ticker: 'RIOT',  price: 8.00,   shares: 1000},
    { ticker: 'MARA',  price: 15.00,  shares: 600 },
    { ticker: 'CLSK',  price: 11.00,  shares: 800 },
  ]},
  { name: 'Ultra-Diversified',       sector: 'Multi-Sector',                 volRange: '12–20%',  p: [
    { ticker: 'AAPL',  price: 172.00, shares: 30  },
    { ticker: 'JPM',   price: 198.00, shares: 25  },
    { ticker: 'XOM',   price: 112.00, shares: 30  },
    { ticker: 'JNJ',   price: 157.00, shares: 25  },
    { ticker: 'PG',    price: 163.00, shares: 25  },
    { ticker: 'AMZN',  price: 178.00, shares: 25  },
    { ticker: 'NEE',   price: 62.00,  shares: 50  },
    { ticker: 'GLD',   price: 220.00, shares: 20  },
    { ticker: 'WMT',   price: 90.00,  shares: 40  },
    { ticker: 'SPY',   price: 524.00, shares: 10  },
  ]},
  { name: 'Concentrated Single-Stock', sector: 'Technology',                 volRange: '35–55%',  p: [
    { ticker: 'NVDA',  price: 875.00, shares: 100 },
  ]},
  { name: 'Balanced 60-40',          sector: 'Multi-Asset / Balanced',       volRange: '10–16%',  p: [
    { ticker: 'SPY',   price: 524.00, shares: 40  },
    { ticker: 'QQQ',   price: 448.00, shares: 20  },
    { ticker: 'IWM',   price: 200.00, shares: 30  },
    { ticker: 'AGG',   price: 96.00,  shares: 80  },
    { ticker: 'TLT',   price: 93.00,  shares: 60  },
    { ticker: 'BND',   price: 73.00,  shares: 80  },
  ]},
  { name: 'Commodities-linked',      sector: 'Commodities / Energy',         volRange: '20–35%',  p: [
    { ticker: 'XOM',   price: 112.00, shares: 80  },
    { ticker: 'GLD',   price: 220.00, shares: 40  },
    { ticker: 'SLV',   price: 27.00,  shares: 300 },
    { ticker: 'FCX',   price: 41.00,  shares: 200 },
    { ticker: 'NUE',   price: 130.00, shares: 60  },
  ]},
];

// ── METADATA + LOADER ────────────────────────────────────────────────────

/**
 * Compute the metadata pill values shown above the load buttons in the
 * preset popup — Beta 6 line 3942.
 *
 * `prices` (upper-cased ticker → price, from fetchLivePrices) values the
 * portfolio the way loading it will: the load fetches every ticker and writes
 * its live price over the stored one, so pricing at the stored (Beta 6
 * snapshot) prices overstated Tech Mega-Cap as $53,185 when $40,470 loaded. A
 * ticker missing from `prices` keeps its stored price, as it does on load.
 * The rows are summed the way the setup tab totals the loaded table
 * (selectEntryPortfolioValue): a row with no usable price or share count adds
 * nothing. A saved portfolio can hold such a row (no stored price, for a ticker
 * the feed refuses); it used to turn the whole Value into "—".
 * `totalValue` is null while `prices` is still loading (null).
 */
export function presetMetadata(lib, prices) {
  const priceOf = (p) => prices[(p.ticker || '').toUpperCase()] ?? p.price;
  const totalValue = prices
    ? lib.p.reduce((s, p) => {
        const px = Number(priceOf(p));
        const sh = Number(p.shares);
        return Number.isFinite(px) && Number.isFinite(sh) ? s + px * sh : s;
      }, 0)
    : null;
  return {
    name:       lib.name,
    sector:     lib.sector ?? 'Mixed',
    count:      lib.p.length,
    totalValue,
    volRange:   lib.volRange ?? 'N/A',
  };
}

/**
 * Apply a preset (or any compatible {name, p:[…]} library entry — the
 * eventual saved-portfolio loader will use the same shape) to the store.
 *
 * Beta 6 applyPreset (line 3960) — translated to React/store actions.
 *
 * Modes:
 *   'overwrite' — replace all positions with the preset's; sets the
 *                 portfolio name to the preset's name.
 *   'append'    — add the preset's positions to the existing list,
 *                 skipping tickers that already exist (case-insensitive
 *                 match). Portfolio name unchanged.
 *
 * Mid-sim append routes through the order-panel sequential flow in
 * Beta 6 (line 3973). That UX requires the order-entry modal which
 * isn't ported yet — for now, mid-sim append is rejected.
 *
 * @param {{ name:string, p:Array<{ticker:string,price:number,shares:number}> }} lib
 * @param {'overwrite'|'append'} mode
 * @returns {{ ok:true, loaded:number, skipped:string[], loadedIds:number[] }
 *           | { ok:false, error:string }}
 */
export function loadPreset(lib, mode) {
  const store = useStore.getState();
  if (!lib || !Array.isArray(lib.p) || lib.p.length === 0) {
    return { ok: false, error: 'EMPTY_PRESET' };
  }

  const isActive = store.sim.running || store.sim.paused;
  if (mode === 'append' && isActive) {
    return { ok: false, error: 'MID_SIM_APPEND_NOT_SUPPORTED' };
  }
  if (mode === 'overwrite' && isActive) {
    return { ok: false, error: 'MID_SIM_OVERWRITE_NOT_SUPPORTED' };
  }

  if (mode === 'overwrite') {
    store.replaceAllPositions(
      lib.p.map(p => ({ ticker: p.ticker, entryPrice: p.price, shares: p.shares })),
    );
    store.setParam('portfolioName', lib.name);
    // Beta 6 line 3991 — saved portfolios (which carry an `id` field from
    // the backend) lock the name input + show the header lock icon; presets
    // and JSON imports clear the lock by setting null.
    store.setParam('loadedSavedPortfolioId', lib.id ?? null);
    // After replaceAllPositions, the freshly minted IDs are the entire
    // store.positions array — we read them back so the caller can fetch
    // historical data for each.
    const loadedIds = useStore.getState().positions.map(p => p._id);
    return { ok: true, loaded: lib.p.length, skipped: [], loadedIds };
  }

  // append
  const existing = new Set(store.positions.map(p => (p.ticker || '').toUpperCase()));
  const skipped  = [];
  const loadedIds = [];
  for (const p of lib.p) {
    const t = p.ticker.toUpperCase();
    if (existing.has(t)) {
      skipped.push(p.ticker);
      continue;
    }
    existing.add(t);
    const id = store.addPosition({ ticker: p.ticker, entryPrice: p.price, shares: p.shares });
    loadedIds.push(id);
  }
  return { ok: true, loaded: loadedIds.length, skipped, loadedIds };
}
