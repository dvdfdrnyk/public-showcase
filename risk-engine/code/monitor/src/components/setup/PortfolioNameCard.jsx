// Beta 6 lines 1196-1200. Portfolio name input — bound to params.portfolioName
// so chart titles, port-log headings, and export filenames stay synced.
//
// Locks read-only when a saved portfolio is loaded (Beta 6 line 3992):
// users go through the Edit Portfolio modal to rename a saved record so
// in-memory + on-disk names can't drift accidentally.
import { useStore } from '../../store/index.js';

export default function PortfolioNameCard() {
  const name     = useStore(s => s.params.portfolioName);
  const locked   = useStore(s => s.params.loadedSavedPortfolioId != null);
  const setParam = useStore(s => s.setParam);
  return (
    <div className="section-card" style={{ padding: '.65rem 1.1rem' }}>
      <div className="section-title" style={{ marginBottom: '.5rem' }}>Portfolio Name</div>
      <input
        type="text"
        className="portfolio-name-input"
        value={name}
        maxLength={48}
        placeholder="e.g. My Tech Portfolio"
        readOnly={locked}
        title={locked ? 'Saved portfolio loaded — use Manage Saved → Edit to rename' : undefined}
        style={locked ? { opacity: 0.7, cursor: 'not-allowed' } : undefined}
        onChange={e => setParam('portfolioName', e.target.value)}
      />
    </div>
  );
}
