import { useState } from 'react';
import type { DragEvent } from 'react';
import type { ApiKeyView } from '../api/types';
import { Badge, Mono } from '../ui/primitives';
import { theme } from '../ui/theme';

/**
 * ActiveKeyDnd — the drag-to-activate active-set.
 *
 * Two columns: the ACTIVE set (capped at `cap`) and the GRAYED (disabled) set.
 * Drag a grayed key onto the active set → calls onPromote(apiKeyId), which the
 * page wires to POST /subscriber/keys/active-set; the backend promotes the
 * grayed key and bumps the OLDEST active one out (respecting the cap). Disabled
 * keys are reactivatable within the cap; revoked keys are terminal (not shown
 * as draggable). The drag uses native HTML5 DnD (no dependency added).
 */
export function ActiveKeyDnd({
  keys,
  cap,
  onPromote,
}: {
  keys: ApiKeyView[];
  cap: number;
  onPromote: (apiKeyId: string) => void;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  const active = keys.filter((k) => k.status === 'active');
  // Grayed = disabled keys (revoked are terminal and not promotable).
  const grayed = keys.filter((k) => k.status === 'disabled');

  function handleDragStart(e: DragEvent, id: string) {
    setDragId(id);
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain') || dragId;
    setOver(false);
    setDragId(null);
    if (id) onPromote(id);
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
      <div
        data-testid="active-set-dropzone"
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={handleDrop}
        style={{
          border: `2px dashed ${over ? theme.color.accent : theme.color.border}`,
          borderRadius: theme.radius,
          padding: 12,
          minHeight: 120,
          background: over ? theme.color.surfaceAlt : 'transparent',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
          <span className="standard-label" style={{ color: theme.color.textMuted }}>Active set</span>
          <Badge tone={active.length >= cap ? 'warn' : 'success'}>
            {active.length} / {cap}
          </Badge>
        </div>
        {active.length === 0 && (
          <p style={{ color: theme.color.textMuted, fontSize: 13 }}>No active keys.</p>
        )}
        {active.map((k) => (
          <div
            key={k.apiKeyId}
            data-testid={`active-key-${k.apiKeyId}`}
            style={{
              border: `1px solid ${theme.color.border}`,
              borderRadius: theme.radius,
              padding: '8px 10px',
              marginBottom: 6,
              background: theme.color.surface,
            }}
          >
            <Mono>{k.displayPrefix}…</Mono> <Badge tone="success">{k.env}</Badge>
          </div>
        ))}
      </div>

      <div>
        <span className="standard-label" style={{ color: theme.color.textMuted, display: 'block', marginBottom: 8 }}>Grayed (disabled)</span>
        {grayed.length === 0 && (
          <p style={{ color: theme.color.textMuted, fontSize: 13 }}>No disabled keys.</p>
        )}
        {grayed.map((k) => (
          <div
            key={k.apiKeyId}
            data-testid={`grayed-key-${k.apiKeyId}`}
            draggable
            onDragStart={(e) => handleDragStart(e, k.apiKeyId)}
            onDragEnd={() => setDragId(null)}
            title="Drag into the active set to promote (bumps the oldest active key out)"
            style={{
              border: `1px dashed ${theme.color.border}`,
              borderRadius: theme.radius,
              padding: '8px 10px',
              marginBottom: 6,
              background: theme.color.grayedBg,
              color: theme.color.grayedText,
              cursor: 'grab',
            }}
          >
            <Mono>{k.displayPrefix}…</Mono> <Badge tone="muted">{k.env}</Badge>
          </div>
        ))}
      </div>
    </div>
  );
}
