import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import type { KeyEnv, ReportView, ReportDetail } from '../api/types';
import { Badge, Button, Card, Mono } from '../ui/primitives';
import { theme } from '../ui/theme';

/**
 * ReportsPage (Req 10/11) — the env-isolated report browser. The backend
 * returns ONLY this subscriber's reports (ownership in the WHERE clause); the
 * env tab filters sandbox vs live client-side over that already-scoped set. No
 * other tenant's reports ever appear.
 */
export function ReportsPage() {
  const [reports, setReports] = useState<ReportView[]>([]);
  const [env, setEnv] = useState<KeyEnv>('sandbox');
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<ReportDetail | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  useEffect(() => {
    api
      .listReports()
      .then(setReports)
      .catch((e) => setError((e as Error).message));
  }, []);

  const filtered = useMemo(() => reports.filter((r) => r.env === env), [reports, env]);

  async function openDetail(id: string) {
    setError(null);
    try {
      setDetail(await api.getReport(id)); // server masks subject_ref before returning (F-9)
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function removeReport(id: string) {
    setPendingDelete(null);
    setError(null);
    try {
      await api.deleteReport(id);
      setReports((rs) => rs.filter((r) => r.id !== id));
      if (detail?.report_id === id) setDetail(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0, fontFamily: theme.display, fontWeight: 400, fontSize: 20, letterSpacing: '0.01em', color: theme.color.text }}>Reports</h2>
        <div style={{ display: 'flex', gap: 6 }}>
          {(['sandbox', 'live'] as KeyEnv[]).map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => setEnv(e)}
              style={{
                fontFamily: theme.ui,
                fontSize: 11,
                textTransform: 'uppercase',
                letterSpacing: '0.1em',
                padding: '4px 2px',
                background: 'none',
                border: 0,
                cursor: 'pointer',
                color: env === e ? theme.color.text : theme.color.textMuted,
                borderBottom: `1px solid ${env === e ? theme.color.text : 'transparent'}`,
                transition: 'color 150ms ease',
              }}
            >
              {e}
            </button>
          ))}
        </div>
      </div>
      <p style={{ color: theme.color.textMuted, marginTop: 6, fontSize: 13 }}>
        Env-isolated — you only ever see your own account's reports. Click a row to view its JSON
        (subject reference masked).
      </p>
      {error && <p style={{ color: theme.color.danger }}>{error}</p>}
      {filtered.length === 0 ? (
        <p style={{ color: theme.color.textMuted }}>No {env} reports yet.</p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontFamily: theme.sans }}>
          <thead>
            <tr style={{ textAlign: 'left', color: theme.color.textMuted, fontFamily: theme.ui, fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.12em' }}>
              <th style={{ padding: '6px 4px', fontWeight: 500 }}>Report</th>
              <th>Subject</th>
              <th>Decision</th>
              <th>APR tier</th>
              <th style={{ textAlign: 'right' }}>Credit limit</th>
              <th style={{ textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr
                key={r.id}
                data-testid={`report-row-${r.id}`}
                onClick={() => openDetail(r.id)}
                title="View report JSON"
                style={{ borderTop: `1px solid ${theme.color.border}`, color: theme.color.text, cursor: 'pointer' }}
              >
                <td style={{ padding: '8px 4px' }}>
                  <Mono>{r.id.slice(0, 8)}…</Mono>
                </td>
                <td>{r.subjectRef}</td>
                <td>
                  <Badge tone={r.decisionStatus === 'approved' ? 'success' : 'muted'}>{r.decisionStatus}</Badge>
                </td>
                <td>{r.aprTier}</td>
                <td style={{ textAlign: 'right' }}>${r.creditLimit.toLocaleString()}</td>
                <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                  <Button variant="danger" onClick={() => setPendingDelete(r.id)}>
                    Remove
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* Remove-report confirm (F-10). */}
      {pendingDelete && (
        <div
          role="dialog"
          data-testid="report-delete-confirm"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Card style={{ maxWidth: 420 }}>
            <h3 style={{ marginTop: 0, color: theme.color.text }}>Remove report</h3>
            <p style={{ color: theme.color.textMuted, fontSize: 14 }}>
              Removes this report from your list. This cannot be undone. The access-log audit entry
              for the original request is retained.
            </p>
            <p style={{ color: theme.color.textMuted, fontSize: 13 }}>
              Report: <Mono>{pendingDelete.slice(0, 8)}…</Mono>
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Button variant="ghost" onClick={() => setPendingDelete(null)}>
                Cancel
              </Button>
              <Button variant="danger" onClick={() => void removeReport(pendingDelete)}>
                Remove
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* Report detail JSON (F-9) — subject_ref masked server-side; no raw PII shown. */}
      {detail && (
        <div
          role="dialog"
          data-testid="report-detail"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Card style={{ maxWidth: 560, width: '90%' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, color: theme.color.text }}>Report JSON</h3>
              <Button variant="ghost" onClick={() => setDetail(null)}>
                Close
              </Button>
            </div>
            <p style={{ color: theme.color.textMuted, fontSize: 12, marginTop: 6 }}>
              <Badge tone="muted">masked</Badge> subject reference is redacted server-side — no raw
              PII is returned.
            </p>
            <pre
              style={{
                margin: 0,
                marginTop: 8,
                fontFamily: theme.mono,
                fontSize: 12,
                lineHeight: 1.5,
                color: theme.color.text,
                background: theme.color.bg,
                border: `1px solid ${theme.color.border}`,
                borderRadius: theme.radius,
                padding: 12,
                whiteSpace: 'pre',
                overflow: 'auto',
                maxHeight: 360,
              }}
            >
              {JSON.stringify(detail, null, 2)}
            </pre>
          </Card>
        </div>
      )}
    </Card>
  );
}
