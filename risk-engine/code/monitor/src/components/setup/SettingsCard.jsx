// Beta 6 lines 1457-1470. Single setting today: auto-pause on tab hide.
// useSimulation already wires the visibilitychange handler off this flag.

import { useStore } from '../../store/index.js';

export default function SettingsCard() {
  const pauseOnHide = useStore(s => s.params.pauseOnHide);
  const setParam    = useStore(s => s.setParam);

  return (
    <div className="section-card">
      <div className="section-title">Settings</div>
      <div className="setting-row">
        <div>
          <span className="setting-label">Auto-pause on tab switch</span>
          <span className="setting-sublabel">Pauses simulation when you switch browser tabs</span>
        </div>
        <label className="toggle-switch">
          <input
            type="checkbox"
            checked={pauseOnHide}
            onChange={(e) => setParam('pauseOnHide', e.target.checked)}
          />
          <span className="toggle-track" />
        </label>
      </div>
    </div>
  );
}
