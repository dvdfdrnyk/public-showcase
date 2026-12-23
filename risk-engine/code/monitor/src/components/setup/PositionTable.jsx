// Beta 6 lines 1203-1260. Position-entry table + control row + cash row +
// total-portfolio-value display. Generate Portfolio + Manage Saved Portfolios
// remain stubbed (their modals are pending — see TODO.md).

import { useRef, useState } from 'react';
import { useStore } from '../../store/index.js';
import { selectEntryPortfolioValue } from '../../store/selectors.js';
import { exportAllTickersCsv } from '../../lib/export/csv.js';
import { exportPortfolioJson, importPortfolioJsonFile } from '../../lib/export/persistence.js';
import { createSavedPortfolio } from '../../lib/api/portfolios.js';
import PositionRow from './PositionRow.jsx';
import CashRow from './CashRow.jsx';
import ManageSavedPortfoliosModal from '../modals/ManageSavedPortfoliosModal.jsx';
import GeneratePortfolioModal from '../modals/GeneratePortfolioModal.jsx';

const fmt$ = (v) => '$' + Number(v ?? 0).toLocaleString('en-US', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});

const IMPORT_ERR_COPY = {
  NO_FILE:        'No file selected.',
  READ_FAILED:    'Could not read file.',
  BAD_JSON:       'File is not valid JSON.',
  INVALID_FORMAT: 'JSON must match { name, p: [{ticker, price, shares}, …] }.',
};

export default function PositionTable() {
  const positions         = useStore(s => s.positions);
  const addPosition       = useStore(s => s.addPosition);
  const openRemoveConfirm = useStore(s => s.openRemoveConfirm);
  const totalEntry        = useStore(selectEntryPortfolioValue);
  const cash              = useStore(s => s.params.cash);
  const portfolioName     = useStore(s => s.params.portfolioName);

  const fileInputRef = useRef(null);
  const [importMsg, setImportMsg] = useState(null);
  const [saving, setSaving]       = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [genOpen, setGenOpen]       = useState(false);
  const isSimActive = useStore(s => s.sim.running || s.sim.paused);

  const onImportChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';                 // allow re-import of the same file
    if (!file) return;
    const result = await importPortfolioJsonFile(file);
    if (result.ok) {
      setImportMsg({ kind: 'ok', text: `Loaded ${result.loaded} position${result.loaded === 1 ? '' : 's'}.` });
    } else {
      setImportMsg({ kind: 'err', text: IMPORT_ERR_COPY[result.error] || result.error });
    }
    setTimeout(() => setImportMsg(null), 4000);
  };

  const onExportAllCsv = () => {
    const r = exportAllTickersCsv();
    if (!r.ok) {
      setImportMsg({
        kind: 'err',
        text: 'No historical data loaded. Fetch ticker data first (blur the ticker fields).',
      });
      setTimeout(() => setImportMsg(null), 4000);
    }
  };

  // Save the current portfolio to the backend's saved-portfolio store —
  // shows up in QuickLoadCard's Saved Portfolios optgroup on refresh.
  // Beta 6 _addToSavedPortfolios (line 2710) used localStorage.
  const onSavePortfolio = async () => {
    setSaving(true);
    try {
      const row = await createSavedPortfolio({
        name: (portfolioName || '').trim() || 'Untitled Portfolio',
        p: positions.map(pos => ({
          ticker: pos.ticker,
          price:  pos.entryPrice,
          shares: pos.shares,
        })),
      });
      setImportMsg({ kind: 'ok', text: `Saved "${row.name}" to library.` });
    } catch (err) {
      setImportMsg({
        kind: 'err',
        text: err?.code === 'NETWORK'
          ? 'Backend unreachable — start the backend server.'
          : `Save failed: ${err?.message || 'unknown error'}`,
      });
    } finally {
      setSaving(false);
      setTimeout(() => setImportMsg(null), 4000);
    }
  };

  return (
    <div className="section-card">
      <div className="section-title">
        Portfolio Positions
        <span className="section-title-count">{positions.length}</span>
      </div>

      {/* Column headers */}
      <div className="pos-tbl-header">
        <span>Ticker</span>
        <span style={{ textAlign: 'right' }}>Entry Price</span>
        <span style={{ textAlign: 'right' }}>Shares</span>
        <span style={{ textAlign: 'center' }} title="Upload historical returns CSV">CSV</span>
        <span style={{ textAlign: 'center' }} title="Download historical data CSV">CSV</span>
        <span></span>
      </div>

      {/* Position rows */}
      <div id="positions-container">
        {positions.map(p => <PositionRow key={p._id} pos={p} />)}
      </div>

      {/* Row 1: Add / Generate / Remove All */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: '.4rem' }}>
        <button className="btn-add" type="button" onClick={() => addPosition()}>
          + Add Position
        </button>
        <button
          className="btn-sm"
          type="button"
          onClick={() => setGenOpen(true)}
          disabled={isSimActive}
          title={isSimActive ? 'Reset simulation to generate a portfolio' : 'Generate a randomised portfolio across selected sectors'}
        >
          Generate Portfolio
        </button>
        <button
          className="btn-sm"
          type="button"
          onClick={() => openRemoveConfirm({ mode: 'all' })}
          disabled={positions.length === 0 || isSimActive}
          title={
            isSimActive ? 'Reset simulation before clearing positions'
              : positions.length === 0 ? 'No positions to remove'
              : 'Clear every position from the portfolio (with confirmation)'
          }
        >
          Remove All
        </button>
      </div>

      {/* Row 2: Export / Import / Manage Saved */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 5 }}>
        <button
          className="btn-sm"
          type="button"
          disabled={positions.length === 0}
          title="Download portfolio definition as JSON"
          onClick={exportPortfolioJson}
        >
          Export JSON
        </button>
        <label
          className="btn-sm"
          style={{ cursor: 'pointer' }}
          title="Import portfolio JSON"
        >
          Import JSON
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={onImportChange}
          />
        </label>
        <button
          className="btn-sm"
          type="button"
          disabled={positions.length === 0}
          title="Download all tickers' historical data in one CSV"
          onClick={onExportAllCsv}
        >
          Export All CSV
        </button>
        <button
          className="btn-sm"
          type="button"
          disabled={positions.length === 0 || saving}
          title="Save the current portfolio to the saved-portfolio library"
          onClick={onSavePortfolio}
        >
          {saving ? 'Saving…' : 'Save Portfolio'}
        </button>
        <button
          className="btn-sm"
          type="button"
          title="View, delete, and reload saved portfolios"
          onClick={() => setManageOpen(true)}
        >
          Manage Saved Portfolios
        </button>
      </div>

      {/* Status / error feedback */}
      {importMsg && (
        <div style={{
          fontFamily: 'var(--serif)', fontSize: 9, fontStyle: 'italic',
          color: importMsg.kind === 'err' ? '#f87171' : '#4ade80',
          marginTop: 3,
        }}>
          {importMsg.text}
        </div>
      )}

      {/* Cash row + add capital + trade entry */}
      <CashRow />

      <div className="divider" />

      <div className="pv-row">
        <span className="pv-label">Total Portfolio Value</span>
        <span className="pv-value">{fmt$(totalEntry + cash)}</span>
      </div>
      <div className="pv-row" style={{ marginTop: '.1rem' }}>
        <span style={{ fontFamily: 'var(--serif)', fontSize: 10, color: 'var(--faint)' }}>Positions</span>
        <span style={{ fontSize: 11, color: 'var(--muted)' }}>{positions.length}</span>
      </div>

      <ManageSavedPortfoliosModal open={manageOpen} onClose={() => setManageOpen(false)} />
      <GeneratePortfolioModal open={genOpen} onClose={() => setGenOpen(false)} />
    </div>
  );
}
