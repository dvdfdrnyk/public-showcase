'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { COULD_NOT_SAVE, LOAD_FAILED, bodyErrorText, logRefusal } from '@/components/error-text';

/**
 * Phase 15 Plan 15-07 — Cron Status admin Settings tab (D-08).
 *
 * Host-only access enforced at the API layer (/api/admin/cron-status returns
 * 403 for non-host; the panel itself doesn't gate visibility).
 *
 * For each of 3 crons (auto-detect / morning-digest / reset-today):
 *   - last-fired timestamp + success indicator
 *   - View History toggle: expands a 7-row recent firings table
 *   - Dry Run button: POST {cron, dry_run: true} → run cron with side effects skipped
 *   - Fire Now button: POST {cron, dry_run: false} → real cron invocation
 *
 * Top of panel shows current instanceId + leaseHolder + warning banner if
 * this instance is NOT the lease holder.
 *
 * No auto-poll; manual Refresh button. No BroadcastChannel (admin operations
 * are infrequent + single-operator). Visual polish deferred to Design audit.
 */

interface CronHistoryEntry {
  at: string;
  success: boolean;
  dry_run: boolean;
  manually_triggered: boolean;
}

interface CronStatus {
  name: 'auto-detect' | 'morning-digest' | 'reset-today';
  scheduledCron: string;
  lastFired: { at: string; success: boolean; error_message?: string } | null;
  recentHistory: CronHistoryEntry[];
}

interface CronStatusPayload {
  instanceId: string;
  leaseHolder: string | null;
  leaseExpiresAt: string | null;
  crons: CronStatus[];
}

export default function CronStatusPanel() {
  const [data, setData] = useState<CronStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  // inFlightCron is `${cronName}_${dry|fire}` so only one button shows
  // "Running..." at a time and others are disabled while in-flight.
  const [inFlightCron, setInFlightCron] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/cron-status', { credentials: 'include' });
      if (!res.ok) {
        // The status is for the console, never the screen (David, 2026-12-20).
        logRefusal('cron status', res.status);
        setError(LOAD_FAILED);
        return;
      }
      const json = (await res.json()) as CronStatusPayload;
      setData(json);
    } catch (e) {
      logRefusal('cron status', 'network', e instanceof Error ? e.message : String(e));
      setError(LOAD_FAILED);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch cron status on mount (async data load); genuine effect
    fetchStatus();
  }, [fetchStatus]);

  const triggerCron = useCallback(
    async (cron: CronStatus['name'], dryRun: boolean) => {
      const confirmMsg = dryRun
        ? `Run a dry-run of ${cron}? No external side effects will occur.`
        : `Manually fire ${cron} now? This WILL trigger external side effects (emails, git commits, etc.). Continue?`;
      if (!window.confirm(confirmMsg)) return;

      const key = `${cron}_${dryRun ? 'dry' : 'fire'}`;
      setInFlightCron(key);
      try {
        const res = await fetch('/api/admin/cron-fire', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cron, dry_run: dryRun }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          window.alert(bodyErrorText(json, res.status, COULD_NOT_SAVE, 'cron fire'));
        } else {
          window.alert(`${dryRun ? 'Dry-run' : 'Cron'} completed in ${json.duration_ms ?? '?'}ms`);
        }
      } catch (e) {
        logRefusal('cron fire', 'network', e instanceof Error ? e.message : String(e));
        window.alert(COULD_NOT_SAVE);
      } finally {
        setInFlightCron(null);
        fetchStatus();
      }
    },
    [fetchStatus],
  );

  const toggleExpand = (name: string) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  if (loading) return <div>Loading cron status...</div>;
  if (error)
    return (
      <div style={{ color: 'red' }}>
        Error: {error} <button onClick={fetchStatus}>Retry</button>
      </div>
    );
  if (!data) return <div>No data</div>;

  const isLeaseHolder = data.instanceId === data.leaseHolder;

  return (
    <div data-testid="cron-status-panel">
      <h2>Cron Status</h2>
      <p>
        <strong>Instance:</strong> <code>{data.instanceId}</code>
        <br />
        <strong>Lease holder:</strong> <code>{data.leaseHolder ?? 'none'}</code>
        {data.leaseExpiresAt && (
          <>
            <br />
            <strong>Lease expires:</strong> {new Date(data.leaseExpiresAt).toLocaleString()}
          </>
        )}
      </p>
      {!isLeaseHolder && (
        <p
          style={{
            background: '#fff4e5',
            padding: '0.5rem',
            border: '1px solid #ffa500',
          }}
        >
          This instance is NOT currently the lease holder. Fire Now buttons may fail with
          lease_unavailable.
        </p>
      )}
      <button onClick={fetchStatus}>Refresh</button>
      <table style={{ marginTop: '1rem', width: '100%' }}>
        <thead>
          <tr>
            <th>Cron</th>
            <th>Scheduled</th>
            <th>Last fired</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {data.crons.map((cron) => {
            const dryKey = `${cron.name}_dry`;
            const fireKey = `${cron.name}_fire`;
            const expanded = expandedRows.has(cron.name);
            return (
              <React.Fragment key={cron.name}>
                <tr>
                  <td>{cron.name}</td>
                  <td>{cron.scheduledCron}</td>
                  <td>
                    {cron.lastFired ? (
                      <>
                        {new Date(cron.lastFired.at).toLocaleString()}{' '}
                        {cron.lastFired.success ? 'ok' : 'fail'}
                      </>
                    ) : (
                      'never'
                    )}
                  </td>
                  <td>
                    <button onClick={() => toggleExpand(cron.name)}>
                      {expanded ? 'Hide History' : 'View History'}
                    </button>{' '}
                    <button
                      onClick={() => triggerCron(cron.name, true)}
                      disabled={inFlightCron !== null}
                    >
                      {inFlightCron === dryKey ? 'Running...' : 'Dry Run'}
                    </button>{' '}
                    <button
                      onClick={() => triggerCron(cron.name, false)}
                      disabled={inFlightCron !== null}
                    >
                      {inFlightCron === fireKey ? 'Running...' : 'Fire Now'}
                    </button>
                  </td>
                </tr>
                {expanded && (
                  <tr>
                    <td colSpan={4}>
                      <table style={{ width: '100%', background: '#f9f9f9' }}>
                        <thead>
                          <tr>
                            <th>At</th>
                            <th>Success</th>
                            <th>Dry-run</th>
                            <th>Manual</th>
                          </tr>
                        </thead>
                        <tbody>
                          {cron.recentHistory.map((h, i) => (
                            <tr key={i}>
                              <td>{new Date(h.at).toLocaleString()}</td>
                              <td>{h.success ? 'yes' : 'no'}</td>
                              <td>{h.dry_run ? 'yes' : 'no'}</td>
                              <td>{h.manually_triggered ? 'yes' : 'no'}</td>
                            </tr>
                          ))}
                          {cron.recentHistory.length === 0 && (
                            <tr>
                              <td colSpan={4}>No history</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
