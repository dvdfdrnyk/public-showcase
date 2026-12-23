// Beta 6 lines 4122-4222 (_openEditPortModal). Edit a saved portfolio's
// name and positions, then PUT the patch to /api/portfolios/:id. Shape on
// disk is { name, p: [{ticker, price, shares}, ...] } — Beta 6 line 4216.
//
// Rendered as a sibling of the Manage Saved overlay (not nested inside its
// DOM) so its own click-outside-to-close handler doesn't fight the parent
// overlay's. Returning null when `row` is falsy keeps the mount cheap.

import { useEffect, useState } from 'react';
import { updateSavedPortfolio } from '../../lib/api/portfolios.js';

const blankPos = () => ({ ticker: '', price: '', shares: '' });

function rowsFromSaved(row) {
  return (row?.p ?? []).map(pos => ({
    ticker: pos.ticker ?? '',
    price:  pos.price  ?? '',
    shares: pos.shares ?? '',
  }));
}

export default function EditPortfolioModal({ row, onClose }) {
  const [name, setName]   = useState('');
  const [rows, setRows]   = useState([]);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Reset local state every time we get a new row to edit. Mounting cost
  // stays low because the modal returns null when `row` is null.
  useEffect(() => {
    if (!row) return;
    setName(row.name ?? '');
    setRows(rowsFromSaved(row));
    setError(null);
    setSaving(false);
  }, [row]);

  if (!row) return null;

  const updateRow = (i, key, value) => {
    setRows(prev => prev.map((r, idx) => idx === i ? { ...r, [key]: value } : r));
  };
  const removeRow = (i) => setRows(prev => prev.filter((_, idx) => idx !== i));
  const addRow    = ()  => setRows(prev => [...prev, blankPos()]);

  const onSave = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Portfolio name cannot be empty.');
      return;
    }
    const cleanedPositions = [];
    for (const r of rows) {
      const ticker = (r.ticker || '').trim().toUpperCase();
      const price  = parseFloat(r.price);
      const shares = parseFloat(r.shares);
      if (ticker && Number.isFinite(price) && price > 0 && Number.isFinite(shares) && shares > 0) {
        cleanedPositions.push({ ticker, price, shares });
      }
    }
    if (cleanedPositions.length === 0) {
      setError('At least one valid position is required.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await updateSavedPortfolio(row.id, { name: trimmedName, p: cleanedPositions });
      onClose();
    } catch (err) {
      setError(`Save failed: ${err?.message || 'unknown error'}`);
      setSaving(false);
    }
  };

  const inputStyle = {
    background:  'var(--surface)',
    border:      '1px solid var(--border2)',
    color:       'var(--fg)',
    padding:     '2px 5px',
    fontSize:    10,
    fontFamily:  'var(--serif)',
    borderRadius: 2,
  };

  return (
    <div className="manage-modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="manage-modal-box" style={{ minWidth: 360, maxWidth: 480 }}>
        <div className="alter-modal-header">
          <span className="alter-modal-title">Edit Saved Portfolio</span>
          <button className="btn-alter-modal-x" type="button" onClick={onClose}>×</button>
        </div>

        <div style={{ padding: '.75rem 1rem' }}>
          <div style={{ marginBottom: '.7rem' }}>
            <label style={{
              fontSize: 9, color: 'var(--muted)', fontFamily: 'var(--serif)',
              display: 'block', marginBottom: 3,
            }}>
              Portfolio Name
            </label>
            <input
              value={name}
              onChange={(e) => { setName(e.target.value); setError(null); }}
              style={{ ...inputStyle, width: '100%', boxSizing: 'border-box', padding: '4px 6px' }}
            />
          </div>

          <div style={{
            fontSize: 9, color: 'var(--muted)', fontFamily: 'var(--serif)', marginBottom: 4,
          }}>
            Positions
          </div>
          <div style={{ overflowY: 'auto', maxHeight: 220 }}>
            <table style={{
              width: '100%', borderCollapse: 'collapse',
              fontSize: 10, fontFamily: 'var(--serif)',
            }}>
              <thead>
                <tr style={{ color: 'var(--muted)', borderBottom: '1px solid var(--border)' }}>
                  <th style={{ textAlign: 'left', padding: '2px 4px', fontWeight: 'normal' }}>Ticker</th>
                  <th style={{ textAlign: 'left', padding: '2px 4px', fontWeight: 'normal' }}>Price ($)</th>
                  <th style={{ textAlign: 'left', padding: '2px 4px', fontWeight: 'normal' }}>Shares</th>
                  <th style={{ padding: '2px 4px' }}></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} style={{ borderBottom: '1px solid rgba(255,255,255,.04)' }}>
                    <td style={{ padding: '3px 4px' }}>
                      <input
                        value={r.ticker}
                        maxLength={10}
                        onChange={(e) => { updateRow(i, 'ticker', e.target.value); setError(null); }}
                        style={{ ...inputStyle, width: 64 }}
                      />
                    </td>
                    <td style={{ padding: '3px 4px' }}>
                      <input
                        type="number" step="0.01" min="0"
                        value={r.price}
                        onChange={(e) => { updateRow(i, 'price', e.target.value); setError(null); }}
                        style={{ ...inputStyle, width: 68 }}
                      />
                    </td>
                    <td style={{ padding: '3px 4px' }}>
                      <input
                        type="number" step="1" min="0"
                        value={r.shares}
                        onChange={(e) => { updateRow(i, 'shares', e.target.value); setError(null); }}
                        style={{ ...inputStyle, width: 68 }}
                      />
                    </td>
                    <td style={{ padding: '3px 4px', textAlign: 'center' }}>
                      <button
                        className="btn-sm danger"
                        type="button"
                        style={{ padding: '1px 6px', fontSize: 9 }}
                        onClick={() => removeRow(i)}
                      >×</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <button
            className="btn-sm"
            type="button"
            onClick={addRow}
            style={{ marginTop: '.45rem', fontSize: 9 }}
          >
            + Add Position
          </button>

          {error && (
            <div style={{
              fontSize: 9, color: '#f87171', fontFamily: 'var(--serif)',
              fontStyle: 'italic', marginTop: '.35rem',
            }}>
              {error}
            </div>
          )}
        </div>

        <div className="alter-modal-footer">
          <button className="btn-sm" type="button" onClick={onClose} disabled={saving}>Cancel</button>
          <button
            className="btn-sm"
            type="button"
            onClick={onSave}
            disabled={saving}
            style={{ marginLeft: '.35rem', background: 'var(--accent, #4a7fa5)', color: '#fff' }}
          >
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
}
