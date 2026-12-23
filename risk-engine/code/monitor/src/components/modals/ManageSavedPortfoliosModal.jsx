// Beta 6 lines 4054-4120 (_openManageSavedModal + _rebuildManageSavedBody).
// Lists saved portfolios with per-row Delete. Edit is deferred to its own
// TODO (Edit Portfolio modal); the column is left out until that ships
// rather than rendering an inert button.
//
// Reactive: subscribes to the saved-portfolio cache via useSavedPortfolios,
// so a delete here also refreshes QuickLoadCard's Saved Portfolios optgroup
// (and any future consumer) without any cross-component plumbing.

import { useState } from 'react';
import { useSavedPortfolios } from '../../hooks/useSavedPortfolios.js';
import { removeSavedPortfolio } from '../../lib/api/portfolios.js';
import { fmt$ } from '../../lib/utils/format.js';
import EditPortfolioModal from './EditPortfolioModal.jsx';

function rowTotalValue(p) {
  return (p.p ?? []).reduce((s, x) => s + (x.price || 0) * (x.shares || 0), 0);
}

export default function ManageSavedPortfoliosModal({ open, onClose }) {
  const { list, loading, error } = useSavedPortfolios();
  const [busyId, setBusyId] = useState(null);
  const [actionErr, setActionErr] = useState(null);
  const [editingRow, setEditingRow] = useState(null);

  if (!open) return null;

  const onDelete = async (row) => {
    if (!window.confirm(`Delete "${row.name}"? This cannot be undone.`)) return;
    setBusyId(row.id);
    setActionErr(null);
    try {
      await removeSavedPortfolio(row.id);
    } catch (err) {
      setActionErr(`Delete failed: ${err?.message || 'unknown error'}`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
    <div className="manage-modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="manage-modal-box">
        <div className="alter-modal-header">
          <span className="alter-modal-title">Manage Saved Portfolios</span>
          <button className="btn-alter-modal-x" type="button" onClick={onClose}>×</button>
        </div>

        <div style={{ padding: '.75rem 1rem' }}>
          {loading && (
            <p style={{
              fontFamily: 'var(--serif)', fontSize: 10, color: 'var(--faint)', fontStyle: 'italic',
            }}>
              Loading…
            </p>
          )}

          {error && !loading && (
            <p style={{
              fontFamily: 'var(--serif)', fontSize: 10, color: '#f87171', fontStyle: 'italic',
            }}>
              Could not reach the backend. Saved portfolios are unavailable.
            </p>
          )}

          {!loading && !error && list.length === 0 && (
            <p style={{
              fontFamily: 'var(--serif)', fontSize: 10, color: 'var(--faint)', fontStyle: 'italic',
            }}>
              No saved portfolios yet. Use the Save Portfolio button to add one.
            </p>
          )}

          {!loading && !error && list.length > 0 && (
            <table style={{
              width: '100%', borderCollapse: 'collapse',
              fontSize: 10, fontFamily: 'var(--serif)',
            }}>
              <thead>
                <tr style={{ color: 'var(--muted)', borderBottom: '1px solid var(--border)' }}>
                  <th style={{ textAlign: 'left',  padding: '3px 6px', fontWeight: 'normal' }}>Name</th>
                  <th style={{ textAlign: 'right', padding: '3px 6px', fontWeight: 'normal' }}>Positions</th>
                  <th style={{ textAlign: 'right', padding: '3px 6px', fontWeight: 'normal' }}>Value</th>
                  <th style={{ textAlign: 'right', padding: '3px 6px', fontWeight: 'normal' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {list.map(row => (
                  <tr key={row.id} style={{ borderBottom: '1px solid rgba(255,255,255,.04)' }}>
                    <td style={{ padding: '4px 6px', color: 'var(--fg)' }}>{row.name}</td>
                    <td style={{ padding: '4px 6px', textAlign: 'right', color: 'var(--muted)' }}>
                      {row.p?.length ?? 0}
                    </td>
                    <td style={{ padding: '4px 6px', textAlign: 'right', color: 'var(--muted)' }}>
                      {fmt$(rowTotalValue(row))}
                    </td>
                    <td style={{ padding: '4px 6px', textAlign: 'right' }}>
                      <button
                        className="btn-sm"
                        type="button"
                        disabled={busyId === row.id}
                        onClick={() => setEditingRow(row)}
                        style={{ marginRight: 4 }}
                      >
                        Edit
                      </button>
                      <button
                        className="btn-sm danger"
                        type="button"
                        disabled={busyId === row.id}
                        onClick={() => onDelete(row)}
                      >
                        {busyId === row.id ? 'Deleting…' : 'Delete'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {actionErr && (
            <p style={{
              fontFamily: 'var(--serif)', fontSize: 10, color: '#f87171',
              fontStyle: 'italic', marginTop: '.5rem',
            }}>
              {actionErr}
            </p>
          )}
        </div>

        <div className="alter-modal-footer">
          <button className="btn-sm" type="button" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>

    <EditPortfolioModal row={editingRow} onClose={() => setEditingRow(null)} />
    </>
  );
}
