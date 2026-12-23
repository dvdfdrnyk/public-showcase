// Beta 6 lines 8652-8821 (exportPDF). The refactor's port adds:
//   - Pre-flight popup when charts aren't mounted OR sim is running
//   - Auto-pause / auto-resume around the capture window
//   - Blocking progress overlay with substates + Cancel button
//   - `Promise.allSettled`-based parallel capture with per-chart retry
//   - Pagination across multiple `.pr-page` divs (12 charts/page)
//   - Store-driven values via selectPdfReportData (decision 5)
//   - All values re-derived from the store using fmt$/fmtPct (decisions 5b/11)
//
// The Beta 6 path uses the browser's "Save as PDF" via window.print(); see
// DEVIATIONS.md "Export PDF — pre-flight popup + auto-pause + blocking
// progress overlay" + "Export PDF — Page 2 pagination" + "Export PDF —
// parallel toImage with per-chart retry + placeholders" for the deviations.

import { useStore } from '../../store/index.js';
import { selectPdfReportData } from '../../store/selectors.js';
import { loadPlotly } from '../utils/plotly-loader.js';
import * as simApi from '../api/sim.js';

// ── Tunables ────────────────────────────────────────────────────────────────

// Decision 10: null = unlimited retries (user can always Cancel). Set to an
// integer N to cap retries at N; after the Nth retry the popup hides the
// Retry button and forces a Save-with-placeholders / Cancel choice. The
// retry-count tracking + popup body text adapt automatically.
const MAX_PDF_CAPTURE_RETRIES = null;

// Decision 8: pagination — Page 2's per-position grid is chunked into pages
// (5 rows × 2 columns = 10 charts per page). Originally 12; reduced to 10
// after a 12-ticker test split the bottom row across pages — at 400×150 PNGs
// stretched into a 2-col grid on A4 with 18mm/15mm margins, six rows of
// cells overflow the ~261mm content height. Five rows leaves ~75mm of
// headroom for the page header and prevents the row-split. Tracked under
// TODO "Review Export PDF Page 2 chart sizing during testing."
const POS_CHARTS_PER_PAGE = 10;

// Mount-wait timeout for the registry-poll loop. Charts re-mount when the
// user is switched to Dashboard from Setup; Plotly's dynamic import + draw
// can take a few seconds on first load (~5 MB chunk), so the timeout has
// to be generous. Chart cells register their ids in cache.chartIds AFTER
// Plotly.newPlot returns, so a present id is a real ready signal.
const MOUNT_WAIT_TIMEOUT_MS = 8000;
const MOUNT_WAIT_POLL_MS    = 50;

// Plotly toImage dimensions. Beta 6 used 860x220 for the portfolio chart and
// 400x150 for per-position cells.
const PORTFOLIO_IMG_OPTS = { format: 'png', width: 860, height: 220 };
const POS_IMG_OPTS       = { format: 'png', width: 400, height: 150 };

// ── Pipeline state ──────────────────────────────────────────────────────────
//
// One export at a time. State lives at module scope because the precheck
// confirm + retry / save-with-placeholders / cancel callbacks all need to
// reach into the same in-flight pipeline.

let pipeline = null;
// pipeline shape when active:
// {
//   cancelled: false,
//   wasRunningBeforeExport: bool,
//   capturedImages: { [key]: 'data:image/png;base64,…' | null },
//   reportData: <selectPdfReportData output>,
//   retryCount: 0,
//   prevTitle: string,
// }

const isExporting = () => pipeline != null;

// ── Public API ──────────────────────────────────────────────────────────────

export function triggerExportPDF() {
  if (isExporting()) return;

  const state = useStore.getState();
  const onDashboard      = state.ui.activeTab === 'dashboard';
  const portfolioMounted = !!state.cache.chartIds.portfolio;
  const positions        = state.positions || [];
  const activePositions  = positions.filter(p => !state.sim.closedIds.includes(p._id));
  const anyPosMounted    = activePositions.some(p => !!state.cache.chartIds[p._id]);
  const allPosMounted    = activePositions.every(p => !!state.cache.chartIds[p._id]);

  const needsTabSwitch = !onDashboard;
  const needsExpand    = !state.ui.posPathsExpanded || !allPosMounted;
  const needsPause     = !!state.sim.running;

  // No popup needed: charts already mounted on the Dashboard with the grid
  // expanded, AND sim isn't running. Proceed straight to the export pipeline.
  const popupNeeded = needsTabSwitch || needsExpand || !portfolioMounted || needsPause;
  if (!popupNeeded) {
    runExport({ wasRunningBeforeExport: false });
    return;
  }

  state.openPdfPrecheck({ needsTabSwitch, needsExpand, needsPause });
}

export function confirmPrecheckAndExport() {
  const state = useStore.getState();
  const ctx   = state.ui.pdfPrecheckContext || {};
  state.closePdfPrecheck();

  if (ctx.needsTabSwitch) state.setActiveTab('dashboard');
  if (ctx.needsExpand)    state.setPosPathsExpanded(true);

  runExport({ wasRunningBeforeExport: !!ctx.needsPause });
}

export function dismissPrecheck() {
  useStore.getState().closePdfPrecheck();
}

// Overlay's Cancel button. Sets the cancelled flag; the pipeline's await
// boundaries pick it up and clean up. In-flight Plotly.toImage promises
// finish in the background and their results get discarded (Plotly doesn't
// accept an AbortSignal).
export function cancelExport() {
  if (!pipeline) return;
  pipeline.cancelled = true;
}

// Retry popup → "Retry failed charts."
export async function retryFailedCharts() {
  if (!pipeline) return;
  const failureKeys = useStore.getState().ui.pdfExportFailures.map(f => f.key);
  if (failureKeys.length === 0) {
    proceedToPrint();
    return;
  }

  pipeline.retryCount++;
  useStore.getState().setPdfExportPhase('retrying');
  useStore.getState().setPdfExportProgress(0, failureKeys.length);

  const Plotly = await loadPlotly();
  if (pipeline.cancelled) return;
  await captureChartImages(Plotly, failureKeys);
  if (!pipeline || pipeline.cancelled) return;

  const nowFailed = listFailedAfterCapture();
  if (nowFailed.length === 0) {
    // All retries succeeded — proceed silently to print.
    proceedToPrint();
  } else {
    // Re-show failure popup with updated count.
    useStore.getState().setPdfExportFailures(nowFailed);
    useStore.getState().setPdfExportPhase('failure');
  }
}

// Retry popup → "Save with placeholders."
export function saveWithPlaceholders() {
  if (!pipeline) return;
  proceedToPrint();
}

// ── Pipeline ────────────────────────────────────────────────────────────────

async function runExport({ wasRunningBeforeExport }) {
  pipeline = {
    cancelled: false,
    wasRunningBeforeExport,
    capturedImages: {},
    reportData: null,
    retryCount: 0,
    prevTitle: document.title,
  };

  const store = useStore.getState();

  try {
    // Pause if the sim is running (decision 7).
    // C.4: pause is a backend roundtrip (POST /api/sim/:id/pause). The
    // returned snapshot reconciles `sim.running=false` + driver-stopped
    // state. If the session id is missing (refresh-race or eviction), fall
    // back to the legacy local-only flag flip so the capture window still
    // sees a consistent "not running" store — better than refusing to
    // export.
    if (wasRunningBeforeExport) {
      store.setPdfExportPhase('pausing');
      const sid = useStore.getState().sessionId;
      if (sid) {
        try {
          const snap = await simApi.pause(sid);
          useStore.getState().applySimSnapshot(snap);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn('[Export PDF] backend pause failed; capture may include intra-tick frames:', err);
        }
      }
      // Yield once so any in-flight EventSource tick frames flush + listeners settle.
      await microtaskTick();
      if (pipeline.cancelled) return cleanupAndAbort();
    }

    // Wait for charts to mount on the Dashboard (decision 3 — only relevant
    // when the precheck flipped the tab or expanded the grid; if we were
    // already on Dashboard with the grid open this resolves immediately).
    store.setPdfExportPhase('loading');
    await waitForChartMount();
    if (pipeline.cancelled) return cleanupAndAbort();

    // Snapshot the report data AFTER pausing — values are now consistent
    // with the chart PNGs we're about to capture (decision 7).
    pipeline.reportData = selectPdfReportData(useStore.getState());

    // Capture all chart images in parallel (decision 10).
    store.setPdfExportPhase('capturing');
    const allKeys = chartKeysToCapture();
    store.setPdfExportProgress(0, allKeys.length);
    store.setPdfExportTotalCharts(allKeys.length);

    const Plotly = await loadPlotly();
    if (pipeline.cancelled) return cleanupAndAbort();

    await captureChartImages(Plotly, allKeys);
    if (!pipeline || pipeline.cancelled) return cleanupAndAbort();

    const failed = listFailedAfterCapture();
    if (failed.length === 0) {
      proceedToPrint();
    } else {
      // Show failure popup. The user picks Retry / Save-with-placeholders /
      // Cancel. retryFailedCharts / saveWithPlaceholders / cancelExport
      // resume the pipeline from there.
      useStore.getState().setPdfExportFailures(failed);
      useStore.getState().setPdfExportPhase('failure');
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[Export PDF] Pipeline error:', err);
    cleanupAndAbort();
  }
}

function proceedToPrint() {
  if (!pipeline) return;
  if (pipeline.cancelled) return cleanupAndAbort();

  useStore.getState().setPdfExportPhase('opening');

  const html = buildPrintHtml(pipeline.reportData, pipeline.capturedImages);
  const printRoot = document.getElementById('print-root');
  if (printRoot) printRoot.innerHTML = html;

  // Decision 9: swap document.title so the browser's Save-as-PDF dialog
  // suggests "<portfolioName> - Risk Report.pdf" as the filename.
  const portName = (pipeline.reportData?.portfolioName || '').trim();
  document.title = portName ? `${portName} - Risk Report` : 'Risk Report';

  // Yield one microtask so the overlay's "Opening print dialog…" substate
  // has a chance to render before window.print() blocks the main thread.
  setTimeout(() => {
    if (!pipeline) return;
    if (pipeline.cancelled) return cleanupAndAbort();

    try {
      window.print();
    } finally {
      // Restore title + clean up regardless of Save / Cancel in the dialog.
      document.title = pipeline.prevTitle;
      if (printRoot) printRoot.innerHTML = '';
      finishPipeline();
    }
  }, 50);
}

function cleanupAndAbort() {
  const printRoot = document.getElementById('print-root');
  if (printRoot) printRoot.innerHTML = '';
  if (pipeline) document.title = pipeline.prevTitle;
  finishPipeline();
}

function finishPipeline() {
  const store = useStore.getState();
  const shouldResume = !!pipeline?.wasRunningBeforeExport;
  store.resetPdfExport();
  pipeline = null;
  // C.4: resume is a backend roundtrip. Fire-and-forget — finishPipeline
  // runs from synchronous teardown paths (window.print return, cleanup-and-
  // abort) and we don't want to surface a network error to the user at the
  // tail end of a successful Save dialog. Failure case is benign — the user
  // can manually hit Resume from the gear popup if the auto-resume drops.
  if (shouldResume) {
    const sid = useStore.getState().sessionId;
    if (sid) {
      simApi.resume(sid)
        .then((snap) => { useStore.getState().applySimSnapshot(snap); })
        .catch((err) => {
          // eslint-disable-next-line no-console
          console.warn('[Export PDF] backend resume after print failed:', err);
        });
    }
  }
}

// ── Capture helpers ─────────────────────────────────────────────────────────

function chartKeysToCapture() {
  const data = pipeline?.reportData ?? selectPdfReportData(useStore.getState());
  return ['portfolio', ...data.positions.map(p => p.id)];
}

async function captureChartImages(Plotly, keys) {
  const chartIds = useStore.getState().cache.chartIds;
  const promises = keys.map(async (key) => {
    const domId = chartIds[key];
    if (!domId) {
      // Chart not mounted (e.g. position closed mid-export, or Dashboard
      // re-rendered between steps). Mark as failure.
      return { key, ok: false, reason: 'not-mounted' };
    }
    try {
      const el = document.getElementById(domId);
      if (!el) return { key, ok: false, reason: 'not-mounted' };
      const opts = key === 'portfolio' ? PORTFOLIO_IMG_OPTS : POS_IMG_OPTS;
      const src = await Plotly.toImage(el, opts);
      return { key, ok: true, src };
    } catch (err) {
      return { key, ok: false, reason: err?.message || 'capture-failed' };
    }
  });

  // Update the progress counter as promises resolve out of order.
  let done = 0;
  const wrappedPromises = promises.map(p => p.then(result => {
    done++;
    if (pipeline) {
      useStore.getState().setPdfExportProgress(done, keys.length);
    }
    return result;
  }));

  const results = await Promise.allSettled(wrappedPromises);
  if (!pipeline || pipeline.cancelled) return;

  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    const { key, ok, src } = r.value;
    pipeline.capturedImages[key] = ok ? src : null;
  }
}

function listFailedAfterCapture() {
  if (!pipeline) return [];
  const data = pipeline.reportData;
  const out  = [];
  for (const key of chartKeysToCapture()) {
    if (pipeline.capturedImages[key]) continue;
    const ticker = key === 'portfolio'
      ? 'Portfolio'
      : (data?.positions.find(p => p.id === key)?.ticker || key);
    out.push({ key, ticker });
  }
  return out;
}

async function waitForChartMount() {
  const expectedKeys = chartKeysToCapture();
  const start = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (pipeline?.cancelled) return;
    const chartIds = useStore.getState().cache.chartIds;
    const missing  = expectedKeys.filter(k => !chartIds[k]);
    // Portfolio chart must always exist; per-position charts are best-effort
    // (a closed position legitimately may not have a mounted cell).
    if (chartIds.portfolio && missing.length <= 0) return;
    if (Date.now() - start > MOUNT_WAIT_TIMEOUT_MS) return;  // proceed with what we have
    await sleep(MOUNT_WAIT_POLL_MS);
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function microtaskTick() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

// ── HTML template ───────────────────────────────────────────────────────────
//
// Static strings (brand block, disclaimer, section headings) live inline
// here per decision 5b. If they ever become volatile (legal / i18n / A-B
// copy testing) the deferred TODO "Future: extract Export PDF static strings
// to a constants file" tracks the move to lib/export/pdfReportCopy.js.

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function todayWallClockStr() {
  return new Date().toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  });
}

function buildPrintHtml(data, images) {
  const portName = escapeHtml(data.portfolioName);
  const dateStr  = todayWallClockStr();
  const failures = listFailedAfterCapture();

  // ── Snapshot table rows (Beta 6 line 8687) ────────────────────────────────
  const snapRows = data.snapshot.map(row => `
    <tr>
      <td>${escapeHtml(row.ticker)}</td>
      <td>${escapeHtml(row.entry)}</td>
      <td>${escapeHtml(row.current)}</td>
      <td>${escapeHtml(row.shares)}</td>
      <td>${escapeHtml(row.mktValue)}</td>
      <td>${escapeHtml(row.weight)}</td>
      <td style="color:${row.pnlPositive ? '#16a34a' : '#dc2626'}">${escapeHtml(row.pnlUsd)}</td>
      <td style="color:${row.pnlPositive ? '#16a34a' : '#dc2626'}">${escapeHtml(row.pnlPct)}</td>
    </tr>`).join('');

  const cashRowHtml = data.cashRow ? `
    <tr>
      <td>${escapeHtml(data.cashRow.ticker)}</td>
      <td>—</td><td>—</td><td>—</td>
      <td>${escapeHtml(data.cashRow.mktValue)}</td>
      <td>${escapeHtml(data.cashRow.weight)}</td>
      <td>—</td><td>—</td>
    </tr>` : '';

  const totalRowHtml = `
    <tr class="pr-total">
      <td>TOTAL</td><td></td><td></td><td></td>
      <td>${escapeHtml(data.totalRow.mktValue)}</td>
      <td>${escapeHtml(data.totalRow.weight)}</td>
      <td></td><td></td>
    </tr>`;

  // ── VaR cards (Beta 6 line 8748) ──────────────────────────────────────────
  const varCardHtml = (title, c) => `
    <div class="pr-card">
      <div class="pr-card-title">${escapeHtml(title)}</div>
      <div class="pr-card-row"><span class="pr-card-lbl">VaR 95%</span><span class="pr-card-val">${escapeHtml(c.v95)}</span></div>
      <div class="pr-card-row"><span class="pr-card-lbl">VaR 99%</span><span class="pr-card-val">${escapeHtml(c.v99)}</span></div>
      <div class="pr-card-row"><span class="pr-card-lbl">VaR 99.5%</span><span class="pr-card-val">${escapeHtml(c.v995)}</span></div>
      <div class="pr-card-row"><span class="pr-card-lbl">ES 99%</span><span class="pr-card-val">${escapeHtml(c.es99)}</span></div>
    </div>`;

  // ── Portfolio chart image (decision 6 / Beta 6 line 8796) ─────────────────
  const portChartImg = images.portfolio
    ? `<div class="pr-section-title">Portfolio Value</div><img class="pr-chart-img" src="${images.portfolio}">`
    : `<div class="pr-section-title">Portfolio Value</div>
       <div style="border:1px dashed #ccc;padding:14px;text-align:center;font-style:italic;color:#888;font-size:8pt">
         Chart capture failed — Portfolio
       </div>`;

  // ── Page 1 ────────────────────────────────────────────────────────────────
  const page1 = `
    <div class="pr-page">
      <div class="pr-header">
        <div>
          <div class="pr-brand">23 STREET Sample Co.</div>
          <div class="pr-subtitle">SBLOC Portfolio Risk Engine &middot; ${portName}</div>
        </div>
        <div class="pr-meta">
          ${escapeHtml(dateStr)}<br>
          <span style="font-style:italic">For internal / pitch use only</span>
        </div>
      </div>

      <div class="pr-section-title">Portfolio Snapshot</div>
      <table class="pr-table">
        <thead><tr>
          <th style="text-align:left">Ticker</th><th>Entry</th><th>Current</th>
          <th>Shares</th><th>Mkt Value</th><th>Weight</th><th>P&amp;L ($)</th><th>P&amp;L (%)</th>
        </tr></thead>
        <tbody>${snapRows}${cashRowHtml}${totalRowHtml}</tbody>
      </table>

      <div class="pr-section-title">Value at Risk — 1-Day Horizon</div>
      <div class="pr-three-col">
        ${varCardHtml('Parametric',     data.varCards.parametric)}
        ${varCardHtml('Monte Carlo',    data.varCards.monteCarlo)}
        ${varCardHtml('Historical Sim', data.varCards.historical)}
      </div>

      <div class="pr-two-col">
        <div>
          <div class="pr-section-title">SBLOC Credit Dashboard</div>
          <div class="pr-card">
            <div class="pr-card-row"><span class="pr-card-lbl">Gross Portfolio Value</span><span class="pr-card-val">${escapeHtml(data.credit.grossMV)}</span></div>
            <div class="pr-card-row"><span class="pr-card-lbl">10d CVaR(99%) (%)</span><span class="pr-card-val">${escapeHtml(data.credit.cvarPct)}</span></div>
            <div class="pr-card-row"><span class="pr-card-lbl">10d CVaR(99%) Haircut ($)</span><span class="pr-card-val">${escapeHtml(data.credit.haircutUsd)}</span></div>
            <div class="pr-card-row"><span class="pr-card-lbl">Effective Collateral</span><span class="pr-card-val">${escapeHtml(data.credit.effColl)}</span></div>
            <div class="pr-card-row"><span class="pr-card-lbl">× Adj. LTV Rate</span><span class="pr-card-val">${escapeHtml(data.credit.adjLtv)}</span></div>
            <div class="pr-card-row"><span class="pr-card-lbl" style="font-weight:700">= Credit Limit</span><span class="pr-card-val" style="font-weight:700">${escapeHtml(data.credit.creditLimit)}</span></div>
          </div>
        </div>
        <div>
          <div class="pr-section-title">Key Metrics</div>
          <div class="pr-card">
            <div class="pr-card-row"><span class="pr-card-lbl">Portfolio Value</span><span class="pr-card-val">${escapeHtml(data.keyMetrics.portfolioValue)}</span></div>
            <div class="pr-card-row"><span class="pr-card-lbl">P&amp;L ($)</span><span class="pr-card-val">${escapeHtml(data.keyMetrics.pnlUsd)}</span></div>
            <div class="pr-card-row"><span class="pr-card-lbl">Portfolio Vol (ann.)</span><span class="pr-card-val">${escapeHtml(data.keyMetrics.portfolioVol)}</span></div>
            <div class="pr-card-row"><span class="pr-card-lbl">Max Drawdown</span><span class="pr-card-val">${escapeHtml(data.keyMetrics.maxDrawdown)}</span></div>
            <div class="pr-card-row"><span class="pr-card-lbl">Sim Day</span><span class="pr-card-val">${escapeHtml(data.keyMetrics.simDay)}</span></div>
          </div>
        </div>
      </div>

      ${portChartImg}

      <div class="pr-disclaimer">
        This report is generated from a simulation model for internal use and pitch
        purposes only. All figures are model outputs and do not constitute financial
        advice or represent actual portfolio performance.${
          failures.length > 0
            ? ` <br><span style="color:#b91c1c">${failures.length} of ${chartKeysToCapture().length} charts could not be captured.</span>`
            : ''
        }
      </div>
    </div>`;

  // ── Page 2 — paginated per-position grid (decision 8) ─────────────────────
  // Each .pr-page chunk holds up to POS_CHARTS_PER_PAGE cells. Failed charts
  // render a fixed-size placeholder block (decision 10).
  const allPosChartItems = data.positions.map(p => {
    const src = images[p.id];
    return src
      ? `<div class="pr-pos-cell">
           <div class="pr-pos-ticker">${escapeHtml(p.ticker)}</div>
           <img class="pr-pos-img" src="${src}">
         </div>`
      : `<div class="pr-pos-cell">
           <div class="pr-pos-ticker">${escapeHtml(p.ticker)}</div>
           <div style="height:150px;display:flex;align-items:center;justify-content:center;
                       border:1px dashed #ccc;font-style:italic;color:#888;font-size:8pt">
             Chart capture failed — ${escapeHtml(p.ticker)}
           </div>
         </div>`;
  });

  const renderable = data.positions.length > 0;
  const pageChunks = [];
  for (let i = 0; i < allPosChartItems.length; i += POS_CHARTS_PER_PAGE) {
    pageChunks.push(allPosChartItems.slice(i, i + POS_CHARTS_PER_PAGE));
  }

  const totalPages = pageChunks.length;
  const page2 = (renderable && totalPages > 0) ? pageChunks.map((chunk, idx) => `
    <div class="pr-page">
      <div class="pr-header">
        <div>
          <div class="pr-brand">23 STREET Sample Co. — Per-Position Charts</div>
          <div class="pr-subtitle">${portName} &middot; ${escapeHtml(dateStr)}${
            totalPages > 1 ? ` &middot; Page ${idx + 1} of ${totalPages}` : ''
          }</div>
        </div>
      </div>
      <div class="pr-pos-grid">${chunk.join('')}</div>
    </div>`).join('') : '';

  return page1 + page2;
}
