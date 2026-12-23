// Beta 6 lines 1557-1562 (markup) + _showStickyAlert/_clearStickyAlert
// (lines 7630-7659). Renders only when there's at least one active alert
// flag. Level (red/yellow) derives from the highest tier across flags.

import { useStore } from '../../store/index.js';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';

export default function VarStickyBar() {
  const flags          = useStore(s => s.sim.alertFlags);
  const triggers       = useStore(s => s.sim.currentTriggers);
  const positions      = useStore(s => s.positions);
  const openAlterModal = useStore(s => s.openAlterModal);

  const activeIds = Object.entries(flags || {}).filter(([, lvl]) => lvl != null);
  if (activeIds.length === 0) return null;

  const level = activeIds.some(([, lvl]) => lvl === 'red') ? 'red' : 'yellow';

  const posTriggers = (triggers || []).filter(t => t.type === 'position');
  const portTrigger = (triggers || []).find(t  => t.type === 'portfolio');
  let msg;
  if (posTriggers.length > 0) {
    msg = 'Risk signal active: ' + posTriggers.map(t => t.ticker).join(', ');
    if (portTrigger) msg += ' — portfolio-level alert also active';
  } else if (portTrigger) {
    msg = 'Portfolio-level risk signal active';
  } else {
    // Flags exist without triggers (the popup was dismissed). List tickers
    // with non-null flags.
    const names = activeIds
      .map(([id]) => id === '_portfolio' ? 'Portfolio' : positions.find(p => String(p._id) === id)?.ticker)
      .filter(Boolean);
    msg = names.length ? `Risk signal active: ${names.join(', ')}` : 'Risk signal active';
  }

  const onAlter = () => {
    // Beta 6 line 7661 — sticky-bar click feeds the live trigger snapshot
    // to the modal. The store action snapshots it so the modal stays
    // stable across subsequent ticks.
    openAlterModal(triggers);
  };

  return (
    <ProfilerWrap id="VarStickyBar">
    <div className={`var-sticky-bar level-${level}`} style={{ display: 'flex' }}>
      <div className="sticky-dot" />
      <span className="sticky-alert-msg">{msg}</span>
      <button
        type="button"
        className={`btn-sticky-alter${level === 'red' ? ' solid-red' : ''}`}
        onClick={onAlter}
      >Alter Risky Positions</button>
    </div>
    </ProfilerWrap>
  );
}
