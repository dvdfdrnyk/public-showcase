'use client';

/**
 * InlineDueDateEdit — click-to-edit due date, rendered inline on an inbox row
 * AND a timeline row (E-13).
 *
 * Closed state: the same "Due <date>" / "Overdue <date>" badge the rows showed
 * in E-08 (unchanged text + palette), now clickable. A row with no due date
 * shows a muted "+ due date" affordance so a date can be SET as well as
 * rescheduled. Open state: a NATIVE `<input type="date">` (no new dep) plus
 * Save / Clear / Cancel actions.
 *
 * This component is purely presentational — it never talks to the network. On
 * Save/Clear it calls `onSave(next)` where `next` is a `YYYY-MM-DD` string
 * (set / reschedule) or `null` (clear). The OWNER (InboxPanel / TimelineView)
 * performs the PATCH + optimistic update + (inbox) re-sort. This keeps the one
 * editor reusable across both surfaces and the network/optimistic logic next to
 * each surface's data hook.
 *
 * Permissions: rendered read-only (`editable={false}`) where the write path
 * isn't available — same gate as the rest of the inbox edit surface (repo
 * write access, enforced server-side by the shared PATCH route).
 *
 * DOM note: these rows are `<button>`s, so the editor uses `role="button"`
 * spans (not nested `<button>`s — those trip React's button-in-button warning)
 * and stops click/keydown propagation on every interactive element so a click
 * edits the date instead of selecting the row.
 */

import { useRef, useState, type CSSProperties } from 'react';
import { formatDueDate, isOverdue } from '@/lib/inbox/due-date';
import { DATE_MAX, DATE_MIN, isRealDate } from '@/lib/limits';
import { PILL_CLASS, PILL_TOKENS } from '@/components/ui/SurfaceCard';

interface InlineDueDateEditProps {
  /** Current due date (`YYYY-MM-DD`) or undefined when none is set. */
  dueDate?: string;
  /** Item state — overdue styling is only applied to open items. */
  state: 'open' | 'closed';
  /**
   * Persist handler. `next` is a `YYYY-MM-DD` string to set/reschedule, or
   * `null` to clear the due date.
   */
  onSave: (next: string | null) => void;
  /** When false, render a read-only badge (no editor). Defaults to true. */
  editable?: boolean;
  /**
   * Injected "today" for the overdue comparison — the rows compute it once per
   * render and pass it down so the badge and the row agree. Defaults to now.
   */
  now?: Date;
  /**
   * `text` (default): the plain colored badge, as on the timeline rows.
   * `pill`: the same text in the shared card pill (components/ui/SurfaceCard),
   * as on the inbox cards; there the muted grays (#5A5A5A) become stone
   * #A39C8F so they keep 4.5:1 on the card surface.
   */
  appearance?: 'text' | 'pill';
}

/** Pill styling for a badge in the `pill` appearance. */
function pillStyle(kind: keyof typeof PILL_TOKENS, dashed = false): CSSProperties {
  const t = PILL_TOKENS[kind];
  return {
    color: t.fg,
    backgroundColor: t.bg,
    borderColor: t.border,
    borderStyle: dashed ? 'dashed' : 'solid',
  };
}

/** A small `role="button"` action — avoids nesting a real <button> in the row button. */
function EditAction({
  label,
  onActivate,
  color,
  testid,
}: {
  label: string;
  onActivate: () => void;
  color: string;
  testid?: string;
}) {
  return (
    <span
      role="button"
      tabIndex={0}
      data-testid={testid}
      onClick={(e) => {
        e.stopPropagation();
        onActivate();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onActivate();
        }
      }}
      className="text-[10px]/[14px] uppercase tracking-widest cursor-pointer"
      style={{ color }}
    >
      {label}
    </span>
  );
}

export default function InlineDueDateEdit({
  dueDate,
  state,
  onSave,
  editable = true,
  now,
  appearance = 'text',
}: InlineDueDateEditProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string>(dueDate ?? '');
  const inputRef = useRef<HTMLInputElement>(null);

  const label = formatDueDate(dueDate);
  // Only flag overdue on still-open items — a closed item is done (E-08).
  const overdue = state === 'open' && isOverdue(dueDate, now ?? new Date());
  const pill = appearance === 'pill';
  const badgeClass = pill ? `${PILL_CLASS} text-[11px]/[16px]` : 'text-[11px]/[16px] whitespace-nowrap';
  const badgeStyle: CSSProperties = pill
    ? pillStyle(overdue ? 'overdue' : 'neutral')
    : { color: overdue ? '#D08770' : '#A39C8F' };
  // On a card the dim gray would fall under 4.5:1, so the pill uses stone.
  const dimColor = pill ? '#A39C8F' : '#5A5A5A';

  // Read-only surface (no write access): the E-08 badge verbatim, no affordance.
  if (!editable) {
    if (!label) return null;
    return (
      <span
        className={badgeClass}
        style={badgeStyle}
        title={overdue ? 'Overdue' : 'Due date'}
      >
        {overdue ? 'Overdue' : 'Due'} {label}
      </span>
    );
  }

  function openEditor() {
    setDraft(dueDate ?? '');
    setEditing(true);
  }

  function commit() {
    const trimmed = draft.trim();
    if (trimmed === '') {
      // Emptied the picker: treat as a clear when there was a date, else no-op.
      if (dueDate) onSave(null);
      setEditing(false);
      return;
    }
    // A date typed past the picker's min/max (a six-digit year, say) is not
    // saved: the editor stays open and the browser's own message on the field
    // says what it accepts.
    if (!isRealDate(trimmed)) {
      inputRef.current?.reportValidity();
      return;
    }
    onSave(trimmed);
    setEditing(false);
  }

  function clear() {
    onSave(null);
    setEditing(false);
  }

  function cancel() {
    setDraft(dueDate ?? '');
    setEditing(false);
  }

  if (!editing) {
    return (
      <span
        role="button"
        tabIndex={0}
        onClick={(e) => {
          e.stopPropagation();
          openEditor();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            openEditor();
          }
        }}
        className={`${badgeClass} cursor-pointer`}
        style={
          label
            ? badgeStyle
            : pill
              ? pillStyle('add', true)
              : { color: '#5A5A5A' }
        }
        title={label ? 'Edit due date' : 'Set due date'}
        aria-label={label ? `Edit due date (${label})` : 'Set due date'}
      >
        {label ? `${overdue ? 'Overdue' : 'Due'} ${label}` : '+ due date'}
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-2"
      onClick={(e) => e.stopPropagation()}
    >
      <input
        ref={inputRef}
        type="date"
        min={DATE_MIN}
        max={DATE_MAX}
        aria-label="Due date"
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            cancel();
          }
        }}
        className="bg-[#121212] border border-[#2E2E2E] text-[#EFECE7] text-xs px-1.5 py-0.5"
      />
      <EditAction label="Save" color="#EFECE7" onActivate={commit} />
      {dueDate && <EditAction label="Clear" color="#A39C8F" onActivate={clear} />}
      <EditAction label="Cancel" color={dimColor} onActivate={cancel} />
    </span>
  );
}
