// Sim ZIP export. Beta 6 source: lines 9229-9600 (12a section).
//
// Three CSVs in one ZIP:
//   CSV1  price_paths_<resolution>.csv  — per-tick portfolio + position
//                                          values, filtered by resolution
//   CSV2  event_logs.csv                 — risk + closed + port log sections
//   CSV3  risk_metrics.csv               — params + settings + VaR / risk
//                                          time series + correlation matrix
//
// JSZip is loaded on demand so the (~100 KB gzipped) library doesn't ship
// in the main bundle. The Plotly loader uses the same pattern.

import { useStore } from '../../store/index.js';
import {
  calDateStr, simTickToISO, tickToHHMM, todayDateStr,
} from '../time/calendar.js';
import { csvQuote, sanitiseFilename } from './csv.js';

let jszipPromise = null;
function loadJSZip() {
  if (!jszipPromise) {
    jszipPromise = import('jszip').then(m => m.default || m);
  }
  return jszipPromise;
}

// ── SNAPSHOT ─────────────────────────────────────────────────────────────

/**
 * Capture the bits of state needed to build all three CSVs. Mirrors Beta 6
 * line 9304 (_snapshotSimData) — taking copies up front means the export
 * keeps a consistent view even if the sim ticks during ZIP generation.
 *
 * Includes `dailyRows` (not in Beta 6's snapshot) because the React port
 * stores daily P&L there rather than on portLog entries, so CSV2's port
 * log section joins against it.
 */
export function snapshotSimData() {
  const state = useStore.getState();
  return {
    tickLog:        state.sim.tickLog.slice(),
    varDayLog:      state.sim.varDayLog.slice(),
    riskDayLog:     state.sim.riskDayLog.slice(),
    portLog:        state.sim.portLog.slice(),
    riskLog:        state.sim.riskLog.slice(),
    closedLog:      state.sim.closedLog.slice(),
    dailyRows:      state.sim.dailyRows.slice(),
    positions:      state.positions.slice(),
    params:         { ...state.params },
    corrMatrix:     state.params.corrMatrix
                      ? state.params.corrMatrix.map(r => r.slice())
                      : null,
    smoothedCredit: state.sim.smoothedCredit,
    week:           state.sim.week,
    dayInWeek:      state.sim.dayInWeek,
    smoothedLoanUtil: state.sim.loanUtil ?? 0,
  };
}

// ── HELPERS ──────────────────────────────────────────────────────────────

function exportNowIso() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function dayCal(snap, week, dayInWeek) {
  return calDateStr(week, dayInWeek, {
    simMode: snap.params.simMode,
    btDates: snap.params.btDates,        // backtest mode passes btDates via params shim if used
  });
}

// Beta 6 line 9410: parse `Wk{w}·D{d}` (or hyphen variant) from log entries.
function parseDayLbl(lbl) {
  const m = (lbl || '').match(/Wk(\d+)[·-]D(\d+)/);
  return m ? { w: +m[1], d: +m[2] } : null;
}

// ── CSV 1 — PRICE PATHS ──────────────────────────────────────────────────

const THIRTY_MIN_MINUTES = new Set([1, 31, 61, 91, 121, 151, 181, 211, 241, 271, 301, 331, 361, 390]);

const RES_LABEL = { minute: 'Minute', '30min': '30 Min', day: 'Day', week: 'Week' };

/** Beta 6 line 9322 _buildCSV1. */
export function buildCsv1PricePaths(snap, resolution) {
  const tpd    = snap.params.tickSize === 5 ? 4680 : 390;
  const mScale = tpd / 390;     // ticks per displayed minute (1 or 12)

  // Don't export ticks past the last day-close — VaR carry-forward would
  // otherwise reference values from before any computation ran.
  const lastClosed = snap.varDayLog.length > 0
    ? snap.varDayLog[snap.varDayLog.length - 1]
    : null;
  const lastClosedDay = lastClosed
    ? (lastClosed.week - 1) * 5 + lastClosed.dayInWeek
    : Infinity;

  let entries = snap.tickLog;
  if (resolution === 'minute') {
    if (mScale > 1) {
      entries = entries.filter(e => (e.tick - 1) % mScale === 0 || e.tick === tpd);
    }
    entries = entries.filter(e => (e.week - 1) * 5 + e.day <= lastClosedDay);
  } else if (resolution === '30min') {
    entries = entries.filter(e => {
      const mt = mScale > 1 ? Math.ceil(e.tick / mScale) : e.tick;
      return THIRTY_MIN_MINUTES.has(mt) || e.tick === tpd;
    });
    entries = entries.filter(e => (e.week - 1) * 5 + e.day <= lastClosedDay);
  } else if (resolution === 'day') {
    entries = entries.filter(e => e.varUpdated);
  } else if (resolution === 'week') {
    entries = entries.filter(e => e.varUpdated && e.day === 5);
  }

  const allIds     = snap.positions.map(p => p._id);
  const idToTicker = Object.fromEntries(snap.positions.map(p => [p._id, p.ticker]));
  const portName   = snap.params.portfolioName || 'portfolio';
  const first = snap.tickLog[0];
  const last  = snap.tickLog[snap.tickLog.length - 1];

  const lines = [
    `# SBLOC Portfolio Risk Engine — Simulation Price Paths`,
    `# Portfolio: ${portName}`,
    `# Export Time: ${exportNowIso()}`,
    `# Sim Range: ${first ? `Wk${first.week}-D${first.day}` : '-'} -> ${last ? `Wk${last.week}-D${last.day}` : '-'}  |  ${first ? dayCal(snap, first.week, first.day) : '-'} -> ${last ? dayCal(snap, last.week, last.day) : '-'}`,
    `# Resolution: ${RES_LABEL[resolution] || resolution}`,
    `# NOTE: Effective_Collateral_Smoothed is derived as smoothedCreditLimit / LTV(portfolioMV). VaR_99pct_Parametric carries forward the last day-close computed value expressed as a percentage (e.g. 2.150 = 2.150% of equity MV). VaR_Updated=TRUE marks day-close rows (Minute/30-Min only).`,
  ];

  const showVarUpdated = resolution === 'minute' || resolution === '30min';
  const posHeaders = allIds.flatMap(id => [`${idToTicker[id]}_Price`, `${idToTicker[id]}_MV`]);
  const metaHeaders = [
    'Portfolio_MV',
    'Effective_Collateral_Raw', 'Effective_Collateral_Smoothed',
    'Credit_Limit_Raw', 'Credit_Limit_Smoothed',
    'VaR_99pct_Parametric',
  ];
  if (showVarUpdated) metaHeaders.push('VaR_Updated');
  lines.push(['Sim_Time', 'Calendar_DateTime', ...posHeaders, ...metaHeaders].join(','));

  for (const e of entries) {
    const mt = mScale > 1 ? Math.ceil(e.tick / mScale) : e.tick;
    let simTime, calDT;
    if (resolution === 'minute') {
      simTime = `Wk${e.week}-D${e.day}-M${mt}`;
      calDT   = simTickToISO(e.week, e.day, mt);
    } else if (resolution === '30min') {
      simTime = `Wk${e.week}-D${e.day}-H${tickToHHMM(mt)}`;
      calDT   = mt >= 390
        ? `${dayCal(snap, e.week, e.day)} 16:00:00`
        : simTickToISO(e.week, e.day, mt);
    } else if (resolution === 'day') {
      simTime = `Wk${e.week}-D${e.day}`;
      calDT   = dayCal(snap, e.week, e.day);
    } else {
      simTime = `Wk${e.week}`;
      calDT   = dayCal(snap, e.week, 5);
    }
    const posCols = allIds.flatMap(id => {
      const px = e.prices[id], sh = e.shares[id];
      return (px != null && sh != null) ? [px.toFixed(2), (px * sh).toFixed(2)] : ['', ''];
    });
    const row = [
      simTime, calDT, ...posCols,
      e.portfolioMV     != null ? e.portfolioMV.toFixed(2)    : '',
      e.effCollRaw      != null ? e.effCollRaw.toFixed(2)     : '',
      e.effCollSmoothed != null ? e.effCollSmoothed.toFixed(2): '',
      e.creditRaw       != null ? e.creditRaw.toFixed(2)      : '',
      e.creditSmoothed  != null ? e.creditSmoothed.toFixed(2) : '',
      e.varP99          != null ? (e.varP99 * 100).toFixed(3) : '',
    ];
    if (showVarUpdated) row.push(e.varUpdated ? 'TRUE' : '');
    lines.push(row.join(','));
  }

  return lines.join('\n');
}

// ── CSV 2 — EVENT LOGS ───────────────────────────────────────────────────

/** Beta 6 line 9407 _buildCSV2. */
export function buildCsv2EventLogs(snap) {
  const portName = snap.params.portfolioName || 'portfolio';
  const lines = [
    `# SBLOC Portfolio Risk Engine — Event Logs & Port Log`,
    `# Portfolio: ${portName}`,
    `# Export Time: ${exportNowIso()}`,
    '', '# SECTION: RISK SIGNAL LOG',
    'Day,Calendar_Date,Type,Ticker,Level,Trigger,Addressed',
  ];
  for (const entry of snap.riskLog) {
    const pd  = parseDayLbl(entry.day);
    const cal = pd ? dayCal(snap, pd.w, pd.d) : '';
    lines.push([
      csvQuote(entry.day), cal, csvQuote(entry.type), csvQuote(entry.ticker),
      entry.level === 'red' ? 'RED ALERT' : 'ELEVATED',
      csvQuote(entry.trigger), csvQuote(entry.addressed || '—'),
    ].join(','));
  }

  lines.push('', '# SECTION: CLOSED/TRIMMED POSITIONS LOG',
    'Type,Ticker,Day,Calendar_Date,Entry_Price,Close_Price,Shares,Entry_MV,Close_MV,PnL_USD,PnL_Pct');
  for (const cl of snap.closedLog) {
    const pd  = parseDayLbl(cl.day);
    const cal = pd ? dayCal(snap, pd.w, pd.d) : '';
    const entMV = (cl.entryPx * cl.shares).toFixed(2);
    const clMV  = (cl.closePx * cl.shares).toFixed(2);
    const pnl   = ((cl.closePx - cl.entryPx) * cl.shares).toFixed(2);
    const pnlPct = cl.entryPx > 0
      ? (((cl.closePx - cl.entryPx) / cl.entryPx) * 100).toFixed(2) + '%'
      : '—';
    lines.push([
      cl.type === 'trimmed' ? 'Trim' : 'Close',
      csvQuote(cl.ticker), csvQuote(cl.day), cal,
      cl.entryPx.toFixed(2), cl.closePx.toFixed(2), cl.shares,
      entMV, clMV, pnl, pnlPct,
    ].join(','));
  }

  lines.push('', '# SECTION: PORT LOG (DAY-CLOSE SNAPSHOTS)',
    'Day,Calendar_Date,Week,Day_In_Week,Portfolio_MV,PnL_Day_USD,PnL_Cum_USD,Credit_Limit_Smoothed,Effective_Collateral_Raw,CVaR_99pct_Parametric');
  // portLog is newest-first; export wants oldest-first.
  const dailyByKey = new Map(snap.dailyRows.map(r => [`${r.week}|${r.day}`, r]));
  const ordered = snap.portLog.slice().reverse();
  for (const entry of ordered) {
    const pd = parseDayLbl(entry.dayLbl);
    if (!pd) continue;
    const cal  = dayCal(snap, pd.w, pd.d);
    const dr   = dailyByKey.get(`${pd.w}|${pd.d}`);
    const vdr  = snap.varDayLog.find(v => v.week === pd.w && v.dayInWeek === pd.d);
    const smCr = entry.smoothedCredit ?? entry.creditLim;
    lines.push([
      csvQuote(entry.dayLbl), cal, pd.w, pd.d,
      entry.portfolioMV != null ? entry.portfolioMV.toFixed(2) : '',
      dr?.pnlDayUSD     != null ? dr.pnlDayUSD.toFixed(2)      : '',
      dr?.pnlCumUSD     != null ? dr.pnlCumUSD.toFixed(2)      : '',
      smCr              != null ? smCr.toFixed(2)               : '',
      entry.effColl     != null ? entry.effColl.toFixed(2)      : '',
      vdr?.es99         != null ? (vdr.es99 * 100).toFixed(3)   : '',
    ].join(','));
  }

  return lines.join('\n');
}

// ── CSV 3 — RISK METRICS ─────────────────────────────────────────────────

/** Beta 6 line 9466 _buildCSV3. */
export function buildCsv3RiskMetrics(snap) {
  const portName = snap.params.portfolioName || 'portfolio';
  const lines = [
    `# SBLOC Portfolio Risk Engine — Risk Metrics & Parameters`,
    `# Portfolio: ${portName}`,
    `# Export Time: ${exportNowIso()}`,
    `# NOTE: All VaR/ES values are fractional (e.g. 0.0215 = 2.15% of equity MV). Multiply by Portfolio_MV from the Port Log to obtain USD equivalents.`,
    '', '# SECTION: POSITION PARAMETERS (snapshot at export time)',
    'Ticker,Shares,Entry_Price,Ann_Drift_Pct,Ann_Vol_Pct,Param_Source,Param_Locked,Lookback',
  ];
  for (const pos of snap.positions) {
    lines.push([
      csvQuote(pos.ticker), pos.shares, pos.entryPrice.toFixed(2),
      pos.drift != null ? (pos.drift * 100).toFixed(2) : '—',
      pos.vol   != null ? (pos.vol   * 100).toFixed(2) : '—',
      pos.paramLocked ? 'Historical' : 'Manual',
      pos.paramLocked ? 'true' : 'false',
      pos.paramLocked ? (snap.params.histLookback || '2y') : '—',
    ].join(','));
  }

  // Loan balance is computed from the smoothed credit + utilisation (no
  // user-editable input in this refactor — Beta 6's #sbloc-outstanding
  // doesn't have a React port equivalent).
  const loanBalance = (snap.smoothedCredit ?? 0) * (snap.smoothedLoanUtil ?? 0);

  lines.push('', '# SECTION: SBLOC & MODEL SETTINGS (snapshot at export time)', 'Parameter,Value');
  for (const [k, v] of [
    ['Loan_Balance_USD',         loanBalance.toFixed(2)],
    ['LTV_Tier_1_Threshold_USD','0'],         ['LTV_Tier_1_Rate_Pct','40'],
    ['LTV_Tier_2_Threshold_USD','100000'],    ['LTV_Tier_2_Rate_Pct','45'],
    ['LTV_Tier_3_Threshold_USD','250000'],    ['LTV_Tier_3_Rate_Pct','50'],
    ['LTV_Tier_4_Threshold_USD','500000'],    ['LTV_Tier_4_Rate_Pct','55'],
    ['LTV_Tier_5_Threshold_USD','1000000'],   ['LTV_Tier_5_Rate_Pct','60'],
    ['LTV_Tier_6_Threshold_USD','2000000'],   ['LTV_Tier_6_Rate_Pct','65'],
    ['LTV_Tier_7_Threshold_USD','5000000'],   ['LTV_Tier_7_Rate_Pct','70'],
    ['LTV_Tier_8_Threshold_USD','10000000'],  ['LTV_Tier_8_Rate_Pct','75'],
    ['Historical_Lookback',      snap.params.histLookback || '2y'],
    ['Equicorrelation_Rho',      snap.params.rho],
    ['Jump_Diffusion_Enabled',   snap.params.lambda > 0 ? 'true' : 'false'],
    ['Jump_Intensity_Lambda',    snap.params.lambda],
    ['Jump_Mean_Pct',            (snap.params.muJ * 100).toFixed(1)],
    ['Jump_Std_Pct',             (snap.params.sigJ * 100).toFixed(1)],
    ['MC_Paths',                 10000],
    ['Tick_Size_Sec',            snap.params.tickSize],
    ['Speed_Multiplier',         snap.params.speed],
    ['Risk_Free_Rate',           snap.params.rfr],
  ]) {
    lines.push(`${k},${v}`);
  }

  lines.push('', '# SECTION: VaR/ES TIME SERIES (day-close)',
    '# Values are fractional proportions of equity MV (not USD). See file header note.',
    'Day,Calendar_Date,Param_VaR_90,Param_VaR_95,Param_VaR_99,Param_VaR_99.5,Param_VaR_99.9,MC_VaR_90,MC_VaR_95,MC_VaR_99,MC_VaR_99.5,MC_VaR_99.9,Hist_VaR_90,Hist_VaR_95,Hist_VaR_99,Hist_VaR_99.5,Hist_VaR_99.9,CVaR_ES_99,Portfolio_Vol_Ann');
  const f6 = (x) => x != null ? x.toFixed(6) : '';
  for (const v of snap.varDayLog) {
    lines.push([
      `Wk${v.week}-D${v.dayInWeek}`, dayCal(snap, v.week, v.dayInWeek),
      f6(v.pVar90),    f6(v.pVar95),    f6(v.pVar99),    f6(v.pVar99_5),  f6(v.pVar99_9),
      f6(v.mcVar90),   f6(v.mcVar95),   f6(v.mcVar99),   f6(v.mcVar99_5), f6(v.mcVar99_9),
      f6(v.histVar90), f6(v.histVar95), f6(v.histVar99), f6(v.histVar99_5), f6(v.histVar99_9),
      f6(v.es99),      f6(v.portVolAnn),
    ].join(','));
  }

  // CompVaR columns sized to the unique-ticker set so duplicate tickers
  // don't create duplicate columns. Beta 6 line 9528.
  const allTickers = [...new Set(snap.positions.map(p => p.ticker))];
  lines.push('', '# SECTION: SECONDARY RISK METRICS TIME SERIES (day-close)',
    [
      'Day', 'Calendar_Date', 'HHI', 'Effective_N',
      'SBLOC_Utilization_Pct', 'Call_Threshold_USD',
      'VaR_Term_1d_99', 'VaR_Term_5d_99', 'VaR_Term_10d_99',
      ...allTickers.map(t => `CompVaR_${t}`),
    ].join(','),
  );
  const f4 = (x) => x != null ? x.toFixed(4) : '';
  const f2 = (x) => x != null ? x.toFixed(2) : '';
  for (const r of snap.riskDayLog) {
    const cvMap = Object.fromEntries((r.componentVaR || []).map(cv => [cv.ticker, cv.cvar]));
    lines.push([
      `Wk${r.week}-D${r.dayInWeek}`, dayCal(snap, r.week, r.dayInWeek),
      f4(r.hhi),
      r.effectiveN != null ? r.effectiveN.toFixed(2)        : '',
      r.sblocUtil  != null ? (r.sblocUtil * 100).toFixed(2) : '',
      f2(r.callThreshold),
      f6(r.varTerm1d), f6(r.varTerm5d), f6(r.varTerm10d),
      ...allTickers.map(t => f2(cvMap[t] ?? null)),
    ].join(','));
  }

  // Section E — correlation matrix or rho fallback
  const activePosns = snap.positions.filter(p => p.shares > 0);
  lines.push('', '# SECTION: CORRELATION MATRIX (snapshot at export time)');
  if (snap.corrMatrix && activePosns.length > 0) {
    lines.push(`# Source: pairwise historical log-returns (params.corrMatrix).`);
    const tks = activePosns.map(p => p.ticker);
    lines.push(',' + tks.join(','));
    activePosns.forEach((p, i) => {
      lines.push(`${p.ticker},${activePosns.map((_, j) => snap.corrMatrix[i][j].toFixed(4)).join(',')}`);
    });
  } else {
    lines.push(`# Source: equicorrelation fallback (rho = ${snap.params.rho}).`);
    lines.push(`Equicorrelation_Rho,${snap.params.rho}`);
  }

  return lines.join('\n');
}

// ── ZIP ASSEMBLY ─────────────────────────────────────────────────────────

/**
 * Build + download the Sim ZIP. Beta 6 line 9567 _exportSimCSV.
 *
 * @param {{resolution:'minute'|'30min'|'day'|'week', csv1:boolean, csv2:boolean, csv3:boolean}} opts
 */
export async function exportSimZip({ resolution = 'day', csv1, csv2, csv3 } = {}) {
  if (!csv1 && !csv2 && !csv3) {
    return { ok: false, error: 'NO_COMPONENTS' };
  }
  const snap = snapshotSimData();
  if (snap.tickLog.length === 0) {
    return { ok: false, error: 'NO_DATA' };
  }
  const portName = sanitiseFilename(snap.params.portfolioName || 'portfolio');

  const files = [];
  if (csv1) files.push({ name: `${portName}_price_paths_${resolution}.csv`, content: buildCsv1PricePaths(snap, resolution) });
  if (csv2) files.push({ name: `${portName}_event_logs.csv`,                content: buildCsv2EventLogs(snap)            });
  if (csv3) files.push({ name: `${portName}_risk_metrics.csv`,              content: buildCsv3RiskMetrics(snap)          });

  const JSZip = await loadJSZip();
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.content);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${portName}_sim_export_${todayDateStr()}.zip`;
  a.click();
  URL.revokeObjectURL(url);
  return { ok: true, files: files.length };
}
