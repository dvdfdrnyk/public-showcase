'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import Overlay, { OVERLAY_EXIT_MS } from '@/components/ui/Overlay';
import { useDiscardGuard } from '@/components/useDiscardGuard';
import { useLinger } from '@/hooks/usePresence';
import { drawAccessCodeInBrowser } from '@/lib/access-code';
import { TEXT } from '@/lib/limits';
import { Collapsible, SectionHeader } from './SettingsSection';
import { DEMO_ACCESS_LABELS as P, DEMO_ACCESS_TEXT as T, demoTimeAgo } from './demo-access-text';

/**
 * Settings → Demo access (spec step 4, the prototype's flow A), host only and
 * in the real copy only: the server answers 404 in the demo copy, 403 to a
 * member and 503 where the demo cluster isn't configured, and the section
 * then stays hidden.
 *
 * A new code (New code, Swap, Reactivate's "Issue a new code") is drawn here,
 * shown to the host to copy, and checked again by the server when it is saved.
 */

interface Row {
  codeId: string;
  code: string | null;
  label: string;
  status: 'active' | 'suspended';
  lastUsedAt: string | null;
  saveCount: number;
  suspendedAt: string | null;
  archive: { saves: number; archivedAt: string } | null;
}

interface Overview {
  lastUse: string | null;
  active: number;
  suspended: number;
  cap: number;
  free: number;
  codes: Row[];
}

type Modal =
  | { kind: 'new'; code: string; label: string }
  | { kind: 'swap'; row: Row; code: string }
  | { kind: 'suspend'; row: Row }
  | { kind: 'reactivate'; row: Row; data: 'restore' | 'fresh'; codeChoice: 'keep' | 'new'; code: string };

/** Reactivate's choices as the dialog opens with them. */
function reactivateDefaults(row: Row): { data: 'restore' | 'fresh'; codeChoice: 'keep' | 'new' } {
  return { data: row.archive ? 'restore' : 'fresh', codeChoice: row.code ? 'keep' : 'new' };
}

/** Whether the open dialog holds the host's input (A1): a typed label, or a changed Reactivate choice. */
function modalHasInput(modal: Modal | null): boolean {
  if (modal?.kind === 'new') return modal.label.trim() !== '';
  if (modal?.kind === 'reactivate') {
    const opened = reactivateDefaults(modal.row);
    return modal.data !== opened.data || modal.codeChoice !== opened.codeChoice;
  }
  return false;
}

const ERROR_TOASTS: Record<string, string> = {
  slots_full: P.slotsFull,
  code_taken: P.codeTaken,
  busy: P.busy,
  no_archive: P.noArchive,
};

const codeText = (row: Row) => row.code ?? P.unreadableCode;

type LoadResult = { kind: 'ok'; data: Overview } | { kind: 'hidden' } | { kind: 'error' };

/** The section's data; `hidden` where there is no section (not this copy, not a host, no demo cluster). */
async function fetchOverview(): Promise<LoadResult> {
  try {
    const res = await fetch('/api/admin/demo-access');
    if (res.ok) return { kind: 'ok', data: (await res.json()) as Overview };
    return [401, 403, 404, 503].includes(res.status) ? { kind: 'hidden' } : { kind: 'error' };
  } catch {
    return { kind: 'error' };
  }
}

const plainButton = {
  color: '#A39C8F',
  border: '1px solid #2E2E2E',
  backgroundColor: 'transparent',
} as const;
const dangerButton = { color: '#EF4444', border: '1px solid #EF4444', backgroundColor: 'transparent' } as const;
const primaryButton = { color: '#121212', border: '1px solid #EFECE7', backgroundColor: '#EFECE7' } as const;
const goButton = { color: '#22C55E', border: '1px solid #16A34A', backgroundColor: 'transparent' } as const;

function CopyButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(code).then(() => setCopied(true), () => undefined);
      }}
      className="btn-trim btn-pad-1 text-xs uppercase tracking-widest cursor-pointer"
      style={plainButton}
    >
      {copied ? P.copied : P.copy}
    </button>
  );
}

export default function DemoAccessSection({ showToast }: { showToast: (message: string) => void }) {
  const [available, setAvailable] = useState(false);
  const [data, setData] = useState<Overview | null>(null);
  const [now, setNow] = useState(0);
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const [tab, setTab] = useState<'active' | 'suspended'>('active');
  const [modal, setModal] = useState<Modal | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback(
    (result: LoadResult) => {
      if (result.kind === 'ok') {
        setData(result.data);
        setNow(Date.now());
        setAvailable(true);
      } else if (result.kind === 'hidden') {
        setAvailable(false);
      } else {
        showToast(P.loadFailed);
      }
    },
    [showToast],
  );
  const load = useCallback(() => fetchOverview().then(apply), [apply]);

  useEffect(() => {
    let live = true;
    void fetchOverview().then((result) => {
      if (live) apply(result);
    });
    return () => {
      live = false;
    };
  }, [apply]);

  // The dialog's content stays as it was while it fades out (v2.0.10
  // overlays); Escape and the backdrop close it, not while busy.
  const view = useLinger(modal, OVERLAY_EXIT_MS).value;

  // A1 (v2.0.11): a typed label (New code) or a changed choice (Reactivate)
  // isn't lost to one key: Escape, the backdrop and Cancel ask to discard it
  // first. Swap and Suspend hold no input and close at once.
  const { requestClose, discardDialog } = useDiscardGuard(modalHasInput(modal), () => setModal(null));

  if (!available || !data) return null;

  const active = data.codes.filter((c) => c.status === 'active');
  const suspended = data.codes.filter((c) => c.status === 'suspended');
  const rows = tab === 'active' ? active : suspended;

  async function send(path: string, body?: unknown): Promise<{ ok: boolean; json: Record<string, unknown> }> {
    const res = await fetch(path, {
      method: 'POST',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, json };
  }

  function fail(json: Record<string, unknown>) {
    showToast(ERROR_TOASTS[String(json.error)] ?? P.failed);
  }

  function openNew() {
    if (data && data.free <= 0) {
      showToast(P.slotsFull);
      return;
    }
    setModal({ kind: 'new', code: drawAccessCodeInBrowser(), label: '' });
  }

  async function confirm() {
    if (!modal || busy) return;
    setBusy(true);
    try {
      if (modal.kind === 'new') {
        const label = modal.label.trim();
        const { ok, json } = await send('/api/admin/demo-access', { label, code: modal.code });
        if (ok) {
          showToast(T.toastCreated(modal.code, label));
          setModal(null);
          setTab('active');
        } else if (json.error === 'code_taken') {
          showToast(P.codeTaken);
          setModal({ ...modal, code: drawAccessCodeInBrowser() });
        } else {
          fail(json);
          if (json.error === 'slots_full') setModal(null);
        }
      } else if (modal.kind === 'swap') {
        const { ok, json } = await send(`/api/admin/demo-access/${modal.row.codeId}/swap`, { code: modal.code });
        if (ok) {
          showToast(T.toastSwapped(modal.row.label, modal.code, codeText(modal.row)));
          setModal(null);
        } else if (json.error === 'code_taken') {
          showToast(P.codeTaken);
          setModal({ ...modal, code: drawAccessCodeInBrowser() });
        } else {
          fail(json);
          setModal(null);
        }
      } else if (modal.kind === 'suspend') {
        const { ok, json } = await send(`/api/admin/demo-access/${modal.row.codeId}/suspend`);
        if (ok) showToast(T.toastSuspended(codeText(modal.row)));
        else fail(json);
        setModal(null);
      } else {
        const newCode = modal.codeChoice === 'new' ? modal.code : undefined;
        const { ok, json } = await send(`/api/admin/demo-access/${modal.row.codeId}/reactivate`, {
          data: modal.data,
          ...(newCode ? { code: newCode } : {}),
        });
        if (ok) {
          const code = newCode ?? codeText(modal.row);
          showToast(modal.data === 'restore' ? T.toastRestored(modal.row.label, code) : T.toastFresh(modal.row.label, code));
          setModal(null);
          setTab('active');
        } else if (json.error === 'code_taken') {
          showToast(P.codeTaken);
          setModal({ ...modal, code: drawAccessCodeInBrowser() });
        } else {
          fail(json);
          setModal(null);
        }
      }
    } catch {
      showToast(P.failed);
    } finally {
      setBusy(false);
      void load();
    }
  }

  const confirmLabel = !view
    ? ''
    : busy
      ? view.kind === 'suspend'
        ? P.archiving
        : view.kind === 'reactivate' && view.data === 'restore'
          ? P.restoring
          : P.working
      : view.kind === 'new'
        ? T.create
        : view.kind === 'swap'
          ? T.swap
          : view.kind === 'suspend'
            ? T.suspend
            : T.reactivate;
  const confirmDisabled = busy || (view?.kind === 'new' && !view.label.trim());

  return (
    <>
      <div style={{ borderTop: '1px solid #2E2E2E' }} />
      <section className="mt-4" aria-label={T.title}>
        <SectionHeader
          title={T.title}
          open={open}
          controls={bodyId}
          onToggle={() => {
            if (!open) void load();
            setOpen(!open);
          }}
        />
        <Collapsible open={open} id={bodyId}>
          <div className="mt-4 flex flex-col gap-4">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={openNew}
                className="btn-trim btn-pad-1.5 text-xs font-semibold uppercase tracking-widest cursor-pointer"
                style={primaryButton}
              >
                {T.newCode}
              </button>
            </div>
            <p className="text-xs px-3 py-3" style={{ color: '#A39C8F', border: '1px solid #2E2E2E', backgroundColor: '#1a1a1a', lineHeight: '19px' }}>
              {T.note}
            </p>
            <p className="text-xs" style={{ color: '#A39C8F' }} data-testid="demo-access-summary">
              {T.summary(demoTimeAgo(data.lastUse, now), data.active, data.free, data.cap)}
            </p>

            <div className="flex gap-1" role="tablist">
              {(['active', 'suspended'] as const).map((name) => {
                const selected = tab === name;
                const count = name === 'active' ? active.length : suspended.length;
                return (
                  <button
                    key={name}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setTab(name)}
                    className="btn-trim btn-pad-1 text-xs uppercase tracking-widest cursor-pointer"
                    style={{
                      backgroundColor: selected ? '#EFECE7' : 'transparent',
                      color: selected ? '#121212' : '#A39C8F',
                      border: '1px solid #2E2E2E',
                    }}
                  >
                    {P.tabCount(name === 'active' ? T.tabActive : T.tabSuspended, count)}
                  </button>
                );
              })}
            </div>

            <div style={{ border: '1px solid #2E2E2E' }}>
              {rows.map((row, idx) => (
                <div
                  key={row.codeId}
                  className="flex flex-wrap items-center justify-between gap-3 px-3 py-3"
                  style={{ borderTop: idx > 0 ? '1px solid #2E2E2E' : undefined }}
                >
                  <div className="flex flex-col gap-1 min-w-0">
                    <span
                      className="text-sm tracking-wider"
                      style={{
                        color: row.status === 'active' ? '#EFECE7' : '#A39C8F',
                        fontVariantNumeric: 'tabular-nums',
                        textDecoration: row.status === 'suspended' ? 'line-through' : undefined,
                      }}
                    >
                      {codeText(row)}
                    </span>
                    <span className="text-xs" style={{ color: '#A39C8F' }}>
                      {row.label}
                    </span>
                    <span className="text-xs" style={{ color: '#6B6560' }}>
                      {row.status === 'active'
                        ? P.activeRow(demoTimeAgo(row.lastUsedAt, now), row.saveCount)
                        : row.archive
                          ? P.suspendedRow(demoTimeAgo(row.suspendedAt, now), row.archive.saves)
                          : P.suspendedNoArchive(demoTimeAgo(row.suspendedAt, now))}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {row.status === 'active' ? (
                      <>
                        {row.code && <CopyButton code={row.code} />}
                        <button
                          type="button"
                          onClick={() => setModal({ kind: 'swap', row, code: drawAccessCodeInBrowser() })}
                          className="btn-trim btn-pad-1 text-xs uppercase tracking-widest cursor-pointer"
                          style={plainButton}
                        >
                          {T.swap}
                        </button>
                        <button
                          type="button"
                          onClick={() => setModal({ kind: 'suspend', row })}
                          className="btn-trim btn-pad-1 text-xs uppercase tracking-widest cursor-pointer"
                          style={dangerButton}
                        >
                          {T.suspend}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setModal({
                            kind: 'reactivate',
                            row,
                            ...reactivateDefaults(row),
                            code: drawAccessCodeInBrowser(),
                          })
                        }
                        className="btn-trim btn-pad-1 text-xs uppercase tracking-widest cursor-pointer"
                        style={goButton}
                      >
                        {T.reactivate}
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {rows.length === 0 && (
                <p className="px-3 py-4 text-xs" style={{ color: '#A39C8F' }}>
                  {tab === 'active' ? P.emptyActive : P.emptySuspended}
                </p>
              )}
            </div>
          </div>
        </Collapsible>
      </section>

      {view && (
        <Overlay
          open={modal !== null}
          onClose={requestClose}
          dismissible={!busy}
          labelledBy="demo-access-modal-title"
          className="w-full max-w-md"
          style={{ backgroundColor: '#1a1a1a', border: '1px solid #2E2E2E' }}
          bodyClassName="p-6 flex flex-col gap-4"
        >
        {view.kind === 'new' && (
          <>
            <p id="demo-access-modal-title" className="text-sm" style={{ color: '#EFECE7' }}>
              {T.newTitle}
            </p>
            <label htmlFor="demo-access-label" className="text-xs uppercase tracking-widest" style={{ color: '#A39C8F' }}>
              {T.newLabelField}
            </label>
            <input
              id="demo-access-label"
              value={view.label}
              maxLength={TEXT.demoLabel}
              autoFocus
              onChange={(e) => setModal({ ...view, label: e.target.value })}
              placeholder={P.labelExample}
              className="px-3 py-2 text-sm"
              style={{ backgroundColor: '#121212', color: '#EFECE7', border: '1px solid #2E2E2E' }}
            />
            <div className="p-3 flex flex-col gap-1" style={{ border: '1px solid #2E2E2E' }}>
              <span className="text-xs uppercase tracking-widest" style={{ color: '#A39C8F' }}>
                {T.newCodeBox}
              </span>
              <span className="flex items-center justify-between gap-3">
                <span className="text-xl tracking-wider" style={{ color: '#EFECE7' }} data-testid="demo-access-new-code">
                  {view.code}
                </span>
                <CopyButton code={view.code} />
              </span>
              <span className="text-xs" style={{ color: '#A39C8F', lineHeight: '18px' }}>
                {T.newCodeHint}
              </span>
            </div>
          </>
        )}

        {view.kind === 'suspend' && (
          <>
            <p id="demo-access-modal-title" className="text-sm" style={{ color: '#EFECE7' }}>
              {T.suspendTitle(codeText(view.row), view.row.label)}
            </p>
            <p className="text-xs" style={{ color: '#A39C8F', lineHeight: '19px' }}>
              {T.suspendBody}
            </p>
          </>
        )}

        {view.kind === 'swap' && (
          <>
            <p id="demo-access-modal-title" className="text-sm" style={{ color: '#EFECE7' }}>
              {T.swapTitle(view.row.label)}
            </p>
            <p className="text-xs" style={{ color: '#A39C8F', lineHeight: '19px' }}>
              {T.swapBody(codeText(view.row))}
            </p>
            <p className="text-xs flex items-center gap-2 flex-wrap" style={{ color: '#A39C8F' }}>
              {T.swapNewCode}{' '}
              <span className="text-base tracking-wider" style={{ color: '#EFECE7' }} data-testid="demo-access-new-code">
                {view.code}
              </span>
              <CopyButton code={view.code} />
            </p>
          </>
        )}

        {view.kind === 'reactivate' && (
          <>
            <p id="demo-access-modal-title" className="text-sm" style={{ color: '#EFECE7' }}>
              {T.reactivateTitle(view.row.label)}
            </p>
            <fieldset className="flex flex-col gap-2">
              <legend className="text-xs uppercase tracking-widest mb-2" style={{ color: '#A39C8F' }}>
                {T.reactivateData}
              </legend>
              <label className="flex items-center gap-2 text-sm" style={{ color: view.row.archive ? '#EFECE7' : '#6B6560' }}>
                <input
                  type="radio"
                  name="demo-access-data"
                  disabled={!view.row.archive}
                  checked={view.data === 'restore'}
                  onChange={() => setModal({ ...view, data: 'restore' })}
                />
                {T.reactivateRestore(view.row.archive?.saves ?? 0)}
              </label>
              <label className="flex items-center gap-2 text-sm" style={{ color: '#EFECE7' }}>
                <input
                  type="radio"
                  name="demo-access-data"
                  checked={view.data === 'fresh'}
                  onChange={() => setModal({ ...view, data: 'fresh' })}
                />
                {T.reactivateFresh}
              </label>
            </fieldset>
            <fieldset className="flex flex-col gap-2">
              <legend className="text-xs uppercase tracking-widest mb-2" style={{ color: '#A39C8F' }}>
                {T.reactivateCode}
              </legend>
              {view.row.code && (
                <label className="flex items-center gap-2 text-sm" style={{ color: '#EFECE7' }}>
                  <input
                    type="radio"
                    name="demo-access-code"
                    checked={view.codeChoice === 'keep'}
                    onChange={() => setModal({ ...view, codeChoice: 'keep' })}
                  />
                  {T.reactivateKeep(view.row.code)}
                </label>
              )}
              <label className="flex items-center gap-2 text-sm" style={{ color: '#EFECE7' }}>
                <input
                  type="radio"
                  name="demo-access-code"
                  checked={view.codeChoice === 'new' || !view.row.code}
                  onChange={() => setModal({ ...view, codeChoice: 'new' })}
                />
                {T.reactivateNew(view.code)}
              </label>
            </fieldset>
          </>
        )}

        <div className="flex gap-2 justify-end flex-wrap">
          <button
            type="button"
            onClick={requestClose}
            disabled={busy}
            className="btn-trim btn-pad-1.5 text-xs uppercase tracking-widest cursor-pointer disabled:opacity-50"
            style={plainButton}
          >
            {P.cancel}
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={confirmDisabled}
            aria-busy={busy}
            className="btn-trim btn-pad-1.5 text-xs font-semibold uppercase tracking-widest cursor-pointer disabled:opacity-50"
            style={view.kind === 'suspend' ? dangerButton : primaryButton}
          >
            {confirmLabel}
          </button>
        </div>
        </Overlay>
      )}
      {discardDialog}
    </>
  );
}
