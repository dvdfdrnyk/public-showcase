'use client';

import { useEffect, useState, useCallback } from 'react';
import { TEXT } from '@/lib/limits';
import { bodyErrorText, logRefusal } from '@/components/error-text';

/** Approved by David (2026-12-21). */
export const EMAIL_FAILURES_TEXT = {
  notLoaded: 'Could not load email failures. Try again.',
  notUnsuppressed: 'Could not remove the suppression. Try again.',
} as const;

/** How long the recipient filter waits after the last keystroke before it asks the server. */
export const RECIPIENT_DEBOUNCE_MS = 300;

/**
 * Phase 14 Plan 14-07 Task 07-5. Admin Settings "Recent email failures" panel (D-16).
 *
 * Host-only access enforced at the API layer (/api/admin/email-events returns 403
 * for non-host). The panel itself is statically navigable; non-hosts see the
 * "Forbidden" error in the response state.
 *
 * Filters:
 *   - event_type: 'all' | 'bounce' | 'complaint'
 *   - recipient: free-text email filter
 *   - days: 7 | 30 | 90
 *
 * Per-recipient un-suppression: a "Remove suppression" button posts to
 * /api/admin/email-events/{recipient}/unsuppress and refreshes the list.
 *
 * No pagination for v2.0 (D-16) — low volume expected.
 */

interface EmailEventRow {
  _id: string;
  event_type: 'send' | 'delivery' | 'bounce' | 'complaint';
  recipient: string;
  timestamp: string;
  template_name?: string;
  bounce_type?: string;
  bounce_subtype?: string;
  complaint_feedback_type?: string;
  diagnostic_code?: string;
}

interface EmailEventsResponse {
  events: EmailEventRow[];
  suppression_by_recipient: Record<string, boolean>;
}

export function EmailFailuresPanel() {
  const [events, setEvents] = useState<EmailEventRow[]>([]);
  const [suppressionMap, setSuppressionMap] = useState<Record<string, boolean>>({});
  const [eventType, setEventType] = useState<'all' | 'bounce' | 'complaint'>('all');
  const [recipient, setRecipient] = useState('');
  // What the list is filtered by: the typed recipient, trimmed, once typing
  // pauses (one request per pause, not one per keystroke).
  const [recipientQuery, setRecipientQuery] = useState('');
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [unsuppressing, setUnsuppressing] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setRecipientQuery(recipient.trim()), RECIPIENT_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [recipient]);

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (eventType !== 'all') params.set('event_type', eventType);
      if (recipientQuery) params.set('recipient', recipientQuery);
      params.set('days', String(days));

      const res = await fetch(`/api/admin/email-events?${params.toString()}`);
      if (!res.ok) {
        // Never `Request failed (500)` or the route's code (David, 2026-12-20).
        const body = await res.json().catch(() => null);
        setError(bodyErrorText(body, res.status, EMAIL_FAILURES_TEXT.notLoaded, 'email events'));
        return;
      }
      const body = (await res.json()) as EmailEventsResponse;
      setEvents(body.events);
      setSuppressionMap(body.suppression_by_recipient);
    } catch (err) {
      logRefusal('email events', 'network', err instanceof Error ? err.message : String(err));
      setError(EMAIL_FAILURES_TEXT.notLoaded);
    } finally {
      setLoading(false);
    }
  }, [eventType, recipientQuery, days]);

  // Refresh uses what is typed now, without waiting for the pause.
  function refresh() {
    const typed = recipient.trim();
    if (typed !== recipientQuery) setRecipientQuery(typed);
    else void fetchEvents();
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch email-failure events on mount/filter change (async data load); genuine effect
    void fetchEvents();
  }, [fetchEvents]);

  async function handleUnsuppress(email: string) {
    if (unsuppressing) return;
    setActionMessage(null);
    setUnsuppressing(email);
    try {
      const res = await fetch(
        `/api/admin/email-events/${encodeURIComponent(email)}/unsuppress`,
        { method: 'POST' },
      );
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setActionMessage(bodyErrorText(body, res.status, EMAIL_FAILURES_TEXT.notUnsuppressed, 'email unsuppress'));
        return;
      }
      setActionMessage(`Suppression removed for ${email}`);
      await fetchEvents();
    } catch (err) {
      logRefusal('email unsuppress', 'network', err instanceof Error ? err.message : String(err));
      setActionMessage(EMAIL_FAILURES_TEXT.notUnsuppressed);
    } finally {
      setUnsuppressing(null);
    }
  }

  return (
    <div style={{ padding: 24, fontFamily: 'system-ui, sans-serif' }}>
      <h1 style={{ marginBottom: 16 }}>Recent email failures</h1>

      {/* Filter controls */}
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 16, flexWrap: 'wrap' }}>
        <label>
          Event type:&nbsp;
          <select
            value={eventType}
            onChange={(e) => setEventType(e.target.value as typeof eventType)}
          >
            <option value="all">bounce + complaint</option>
            <option value="bounce">bounce only</option>
            <option value="complaint">complaint only</option>
          </select>
        </label>

        <label>
          Recipient:&nbsp;
          <input
            type="text"
            placeholder="user@example.com"
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            maxLength={TEXT.email}
            style={{ padding: '4px 8px' }}
          />
        </label>

        <label>
          Window:&nbsp;
          <select value={days} onChange={(e) => setDays(Number(e.target.value) as typeof days)}>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
        </label>

        <button onClick={refresh} disabled={loading}>
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      {error && (
        <p style={{ color: '#b00020', marginBottom: 12 }}>
          Error: {error}
        </p>
      )}
      {actionMessage && (
        <p style={{ color: '#2d7a2d', marginBottom: 12 }}>{actionMessage}</p>
      )}

      {events.length === 0 && !loading && !error ? (
        <p style={{ color: '#666' }}>No email events in selected window.</p>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: '#f5f5f5' }}>
              <th style={{ textAlign: 'left', padding: 8, borderBottom: '1px solid #ddd' }}>Timestamp</th>
              <th style={{ textAlign: 'left', padding: 8, borderBottom: '1px solid #ddd' }}>Event</th>
              <th style={{ textAlign: 'left', padding: 8, borderBottom: '1px solid #ddd' }}>Recipient</th>
              <th style={{ textAlign: 'left', padding: 8, borderBottom: '1px solid #ddd' }}>Template</th>
              <th style={{ textAlign: 'left', padding: 8, borderBottom: '1px solid #ddd' }}>Detail</th>
              <th style={{ textAlign: 'left', padding: 8, borderBottom: '1px solid #ddd' }}>Diagnostic</th>
              <th style={{ textAlign: 'left', padding: 8, borderBottom: '1px solid #ddd' }}>Suppressed?</th>
            </tr>
          </thead>
          <tbody>
            {events.map((event) => {
              const isSuppressed = suppressionMap[event.recipient] === true;
              const detail =
                event.event_type === 'bounce'
                  ? `${event.bounce_type ?? '?'} / ${event.bounce_subtype ?? '?'}`
                  : event.event_type === 'complaint'
                    ? event.complaint_feedback_type ?? '?'
                    : '';
              return (
                <tr key={event._id} style={{ borderBottom: '1px solid #eee' }}>
                  <td style={{ padding: 8, fontSize: 13, lineHeight: '18px' }}>
                    {new Date(event.timestamp).toISOString().slice(0, 19).replace('T', ' ')}
                  </td>
                  <td style={{ padding: 8 }}>{event.event_type}</td>
                  <td style={{ padding: 8 }}>{event.recipient}</td>
                  <td style={{ padding: 8 }}>{event.template_name ?? '-'}</td>
                  <td style={{ padding: 8 }}>{detail}</td>
                  <td style={{ padding: 8, fontSize: 12, lineHeight: '16px', color: '#666' }}>
                    {event.diagnostic_code ?? '-'}
                  </td>
                  <td style={{ padding: 8 }}>
                    {isSuppressed ? (
                      <button
                        onClick={() => void handleUnsuppress(event.recipient)}
                        disabled={unsuppressing === event.recipient}
                        style={{
                          padding: '4px 12px',
                          background: '#fee',
                          border: '1px solid #b00020',
                          color: '#b00020',
                          cursor: unsuppressing === event.recipient ? 'default' : 'pointer',
                          opacity: unsuppressing === event.recipient ? 0.6 : 1,
                          borderRadius: 4,
                        }}
                      >
                        {unsuppressing === event.recipient ? 'Removing…' : 'Remove suppression'}
                      </button>
                    ) : (
                      <span style={{ color: '#666' }}>no</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
