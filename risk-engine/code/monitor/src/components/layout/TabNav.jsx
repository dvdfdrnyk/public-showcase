// Port: Beta 6 lines 1167–1181. Active underline + locked-tab styling lives in components.css.
export default function TabNav({ tabs, active, onSelect }) {
  return (
    <nav className="app-nav">
      <div style={{ display: 'flex', alignItems: 'center' }}>
        {tabs.map((t, i) => (
          <button
            key={t.id}
            type="button"
            className={`nav-link ${active === t.id ? 'active' : ''} ${t.locked ? 'locked' : ''}`}
            onClick={() => !t.locked && onSelect(t.id)}
          >
            {t.label} <span className="tab-badge">{i + 1}</span>
          </button>
        ))}
      </div>
    </nav>
  );
}
