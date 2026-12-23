// Beta 6 lines 8387-8403 (_showDupPopup / _closeDupPopup) + 2229-2241 (markup) +
// 8210-8219 (blur trigger).
//
// Controlled popup — render with `open={true}` and the parent owns the
// open/close lifecycle. Lives at z-index 1100 (modals.css line 568) so it
// sits above the order panel's slide-in.
//
// Add onto current position routes through openOrderPanel({posId, tab:'add'})
// from the parent, which re-resets the panel form to the add-onto-existing
// shape via OrderEntryPanel's useEffect on request. Cancel just dismisses
// — the user is expected to correct the ticker (matches Beta 6 line 8217).

export default function DuplicatePositionPopup({ open, ticker, pos, onAddOnto, onCancel }) {
  if (!open) return null;

  return (
    <div className="dup-popup-overlay" onMouseDown={(e) => e.target === e.currentTarget && onCancel?.()}>
      <div className="dup-popup-box">
        <div className="dup-popup-hd">
          <div className="dup-popup-dot" />
          <span className="dup-popup-title">Duplicate Position</span>
        </div>

        <div className="dup-popup-body">
          {pos ? (
            <>
              <strong>{ticker}</strong> is already in your portfolio<br />
              ({pos.shares} shares @ ${(pos.entryPrice ?? 0).toFixed(2)} entry).
            </>
          ) : (
            <><strong>{ticker}</strong> is already in your portfolio.</>
          )}
        </div>

        <div className="dup-popup-ft">
          <button className="btn-dup-add" type="button" onClick={onAddOnto}>
            Add onto current position
          </button>
          <button className="btn-dup-cancel" type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
