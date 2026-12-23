// Beta 6 lines 1446-1455. Static info card describing the historical-returns
// CSV format expected by the per-row CSV upload button.

export default function CsvFormatNote() {
  return (
    <div className="section-card">
      <div className="section-title">Historical Returns — CSV Upload</div>
      <p className="info-note" style={{ lineHeight: 1.75 }}>
        Click the <strong style={{ color: 'var(--muted)' }}>CSV</strong> icon on any position row to upload that ticker's historical daily returns.<br />
        <strong style={{ color: 'var(--muted)' }}>Format:</strong> single column of decimal returns
        (e.g.&nbsp;<code style={{ background: 'var(--surface2)', padding: '.05rem .3rem', borderRadius: 2 }}>0.0123, -0.0045, 0.0201…</code>), no header row.<br />
        If no file is provided, an embedded S&amp;P-scaled empirical fat-tail distribution is used automatically.
      </p>
    </div>
  );
}
