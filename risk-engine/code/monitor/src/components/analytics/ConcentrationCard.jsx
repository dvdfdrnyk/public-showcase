// Beta 6 lines 1942-1963 (markup) + updateConcentrationCard (line 8853).
// 4 concentration cells: Largest Position, HHI, Effective N, Largest
// Component VaR. Pure cache reader post-D.3a — backend's analytics listener
// writes cache.{hhi, effectiveN, componentVaR, maxTicker, maxWeight,
// maxComponentVaR} per varCadence tick (or whenever the sim's running);
// pre-sim shows "—" placeholders until the sim runs and populates the cache.

import { useStore } from '../../store/index.js';
import { fmt$ } from '../../lib/utils/format.js';
import { ProfilerWrap } from '../../lib/profile/reconcilerAttribution.jsx';

export default function ConcentrationCard() {
  const hhi             = useStore(s => s.cache.hhi);
  const effectiveN      = useStore(s => s.cache.effectiveN);
  const maxTicker       = useStore(s => s.cache.maxTicker);
  const maxWeight       = useStore(s => s.cache.maxWeight);
  const maxComponentVaR = useStore(s => s.cache.maxComponentVaR);

  const largestLabel = maxTicker && maxWeight != null
    ? `${maxTicker} ${(maxWeight * 100).toFixed(1)}%`
    : '—';

  const compVarLabel = maxComponentVaR
    ? `${maxComponentVaR.ticker} ${fmt$(maxComponentVaR.value)}` +
      (maxComponentVaR.pctOfVaR != null
        ? ` (${maxComponentVaR.pctOfVaR.toFixed(0)}% of VaR)`
        : '')
    : '—';

  return (
    <ProfilerWrap id="ConcentrationCard">
    <div className="section-card">
      <div className="section-title">Portfolio Concentration</div>
      <div className="conc-grid">
        <div className="conc-cell">
          <span className="conc-lbl">Largest Position</span>
          <span className="conc-val">{largestLabel}</span>
        </div>
        <div className="conc-cell">
          <span className="conc-lbl">HHI</span>
          <span className="conc-val">{hhi != null ? hhi.toFixed(3) : '—'}</span>
        </div>
        <div className="conc-cell">
          <span className="conc-lbl">Effective N</span>
          <span className="conc-val">{effectiveN != null ? `${effectiveN.toFixed(1)} pos.` : '—'}</span>
        </div>
        <div className="conc-cell">
          <span className="conc-lbl">Largest Component VaR</span>
          <span className="conc-val">{compVarLabel}</span>
        </div>
      </div>
    </div>
    </ProfilerWrap>
  );
}
