/*
  Standard Underwriting System — shared design primitives.
  Ported verbatim from the design handoff (app/shared.jsx) to TypeScript,
  preserving the exact inline styles so the app renders pixel-identical to the design.

  These replace the earlier ad-hoc shadcn-based primitives. Color/typography all flow
  from the 23 STREET tokens in index.css. No icon library — marks are hand-drawn 1px SVGs.
*/
import React from "react";

/* ── Status chip tones ──────────────────────────────────── */
export const CHIP_TONES: Record<string, { color: string; border: string }> = {
  Processing: { color: "var(--stone)", border: "var(--ash)" },
  "Needs Review": { color: "var(--warning)", border: "rgba(217, 165, 91, 0.4)" },
  Matched: { color: "var(--silver)", border: "var(--ash)" },
  Sent: { color: "var(--stone)", border: "var(--ash)" },
  Funded: { color: "var(--positive)", border: "rgba(95, 182, 130, 0.4)" },
  Declined: { color: "var(--error)", border: "rgba(248, 113, 113, 0.4)" },
  Responded: { color: "var(--positive)", border: "rgba(95, 182, 130, 0.4)" },
  Opened: { color: "var(--stone)", border: "var(--ash)" },
  Flagged: { color: "var(--warning)", border: "rgba(217, 165, 91, 0.4)" },
  Pending: { color: "var(--stone)", border: "var(--ash)" },
  Active: { color: "var(--positive)", border: "rgba(95, 182, 130, 0.4)" },
  Paused: { color: "var(--stone)", border: "var(--ash)" },
  Complete: { color: "var(--positive)", border: "rgba(95, 182, 130, 0.4)" },
  Validating: { color: "var(--stone)", border: "var(--ash)" },
  Delivered: { color: "var(--positive)", border: "rgba(95, 182, 130, 0.4)" },
  Locked: { color: "var(--stone)", border: "var(--ash)" },
  Fail: { color: "var(--error)", border: "rgba(248, 113, 113, 0.4)" },
  Pass: { color: "var(--positive)", border: "rgba(95, 182, 130, 0.4)" },
  Received: { color: "var(--positive)", border: "rgba(95, 182, 130, 0.4)" },
  Invoiced: { color: "var(--silver)", border: "var(--ash)" },
};

export function Chip({ status, children }: { status?: string; children?: React.ReactNode }) {
  const tone = CHIP_TONES[status ?? ""] || CHIP_TONES.Pending;
  return (
    <span className="chip" style={{ color: tone.color, borderColor: tone.border }}>
      {children || status}
    </span>
  );
}

/* ── Card / container ───────────────────────────────────── */
export function Card({
  title,
  aside,
  children,
  style,
  pad = 24,
}: {
  title?: React.ReactNode;
  aside?: React.ReactNode;
  children?: React.ReactNode;
  style?: React.CSSProperties;
  pad?: number;
}) {
  return (
    <section
      style={{
        background: "var(--charcoal)",
        border: "1px solid var(--ash)",
        borderRadius: "4px",
        padding: pad,
        ...style,
      }}
    >
      {(title || aside) && (
        <header
          style={{
            display: "flex",
            alignItems: "baseline",
            justifyContent: "space-between",
            gap: 16,
            marginBottom: 20,
            padding: pad === 0 ? "24px 24px 0" : 0,
          }}
        >
          {title && (
            <h2 className="eyebrow" style={{ margin: 0 }}>
              {title}
            </h2>
          )}
          {aside && <div>{aside}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/* ── Screen header ──────────────────────────────────────── */
export function ScreenHeader({
  title,
  sub,
  actions,
  eyebrow,
}: {
  title: React.ReactNode;
  sub?: React.ReactNode;
  actions?: React.ReactNode;
  eyebrow?: React.ReactNode;
}) {
  return (
    <header
      style={{
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "space-between",
        gap: 24,
        paddingBottom: 24,
        borderBottom: "1px solid var(--smoke)",
        marginBottom: 32,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1 className="screen-title">{title}</h1>
        {sub && <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>{sub}</p>}
      </div>
      {actions && <div style={{ display: "flex", gap: 12, flexShrink: 0 }}>{actions}</div>}
    </header>
  );
}

/* ── Stat tile ──────────────────────────────────────────── */
export function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: string;
}) {
  return (
    <div
      style={{
        background: "var(--charcoal)",
        border: "1px solid var(--ash)",
        borderRadius: 4,
        padding: "24px 28px",
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <span className="eyebrow">{label}</span>
      <span className="stat-figure" style={tone ? { color: tone } : undefined}>
        {value}
      </span>
      {sub && <span style={{ fontSize: 12, color: "var(--stone)" }}>{sub}</span>}
    </div>
  );
}

/* ── Banner ─────────────────────────────────────────────── */
export function Banner({
  tone = "warning",
  children,
  action,
}: {
  tone?: "warning" | "error" | "positive";
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const color =
    tone === "error" ? "var(--error)" : tone === "positive" ? "var(--positive)" : "var(--warning)";
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 24,
        border: "1px solid",
        borderColor:
          tone === "error"
            ? "rgba(248,113,113,0.4)"
            : tone === "positive"
              ? "rgba(95,182,130,0.4)"
              : "rgba(217,165,91,0.4)",
        borderRadius: 4,
        padding: "14px 20px",
        background: "transparent",
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", gap: 12, fontSize: 13, color: "var(--silver)" }}>
        <span
          style={{
            color,
            fontSize: 11,
            textTransform: "uppercase",
            letterSpacing: "0.14em",
            whiteSpace: "nowrap",
          }}
        >
          {tone === "error" ? "Failed" : tone === "positive" ? "Confirmed" : "Notice"}
        </span>
        <span>{children}</span>
      </div>
      {action && <div style={{ flexShrink: 0 }}>{action}</div>}
    </div>
  );
}

/* ── Expandable "How this is calculated" note ───────────── */
export function CalcNote({ text, forceOpen }: { text: React.ReactNode; forceOpen?: boolean }) {
  const [open, setOpen] = React.useState(false);
  const isOpen = forceOpen || open;
  return (
    <div style={{ marginTop: 10 }}>
      <button className="expand-toggle" onClick={() => setOpen(!open)}>
        How this is calculated {isOpen ? "−" : "+"}
      </button>
      {isOpen && (
        <p style={{ margin: "8px 0 0", fontSize: 12, lineHeight: 1.6, color: "var(--stone)", maxWidth: "52ch" }}>
          {text}
        </p>
      )}
    </div>
  );
}

/* ── Hover info tooltip behind a small 1px glyph ────────── */
export function InfoTip({
  text,
  align,
  label = "How this is calculated",
}: {
  text: React.ReactNode;
  align?: "left" | "right";
  /** Accessible label for the glyph button (override for non-calculation contexts, e.g. uploads). */
  label?: string;
}) {
  // Hover previews the note; a click PINS it open (so it stays, and so it works where there is no
  // hover, e.g. touch). A pinned tip dismisses on outside-click or Escape.
  const [hovered, setHovered] = React.useState(false);
  const [pinned, setPinned] = React.useState(false);
  const open = hovered || pinned;
  const wrapRef = React.useRef<HTMLSpanElement>(null);

  React.useEffect(() => {
    if (!pinned) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setPinned(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPinned(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [pinned]);

  return (
    <span
      ref={wrapRef}
      style={{ position: "relative", display: "inline-flex" }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        aria-label={label}
        aria-expanded={open}
        onClick={() => setPinned((p) => !p)}
        style={{
          background: "none",
          border: "none",
          padding: 0,
          cursor: "help",
          display: "inline-flex",
          color: open ? "var(--silver)" : "var(--stone)",
          transition: "color 300ms",
        }}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1" />
          <path d="M7 6.2 V10" stroke="currentColor" strokeWidth="1" />
          <path d="M7 4 V4.2" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
      {open && (
        <span
          role="tooltip"
          style={{
            position: "absolute",
            top: "calc(100% + 8px)",
            zIndex: 50,
            ...(align === "right" ? { right: -8 } : { left: -8 }),
            width: 250,
            background: "var(--charcoal)",
            border: "1px solid var(--ash)",
            borderRadius: 2,
            padding: "10px 12px",
            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.5)",
            fontFamily: "var(--font-ui)",
            fontSize: 12,
            lineHeight: 1.6,
            color: "var(--stone)",
            textTransform: "none",
            letterSpacing: "normal",
            whiteSpace: "normal",
            textAlign: "left",
            fontVariantNumeric: "normal",
          }}
        >
          {text}
        </span>
      )}
    </span>
  );
}

/* ── 1px-line marks (replace icon library) ──────────────── */
export function MarkCheck({ color = "var(--positive)", size = 12 }: { color?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2 6.5 L4.8 9.2 L10 2.8" stroke={color} strokeWidth="1.2" />
    </svg>
  );
}
export function MarkCross({ color = "var(--error)", size = 12 }: { color?: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2.5 2.5 L9.5 9.5 M9.5 2.5 L2.5 9.5" stroke={color} strokeWidth="1.2" />
    </svg>
  );
}

/* ── Square checkbox in the 1px vocabulary (controlled) ── */
export function SquareCheck({
  checked,
  onChange,
  disabled,
}: {
  checked?: boolean;
  onChange?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onChange}
      disabled={disabled}
      aria-pressed={checked}
      style={{
        width: 16,
        height: 16,
        flexShrink: 0,
        background: checked ? "var(--ivory)" : "transparent",
        border: "1px solid",
        borderColor: checked ? "var(--ivory)" : "var(--smoke)",
        borderRadius: 2,
        cursor: disabled ? "not-allowed" : "pointer",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 0,
        transition: "background-color 300ms, border-color 300ms",
        opacity: disabled ? 0.4 : 1,
      }}
    >
      {checked && <MarkCheck color="var(--midnight)" size={10} />}
    </button>
  );
}

/* ── Toggle switch (Settings; rendered disabled when gated) ── */
export function ToggleSwitch({
  on,
  disabled,
  onClick,
  label,
}: {
  on?: boolean;
  disabled?: boolean;
  /** When provided (and not disabled), the toggle becomes an interactive switch (click + keyboard). */
  onClick?: () => void;
  /** Accessible name for the interactive switch. */
  label?: string;
}) {
  const interactive = Boolean(onClick) && !disabled;
  return (
    <span
      role={interactive ? "switch" : undefined}
      aria-checked={interactive ? Boolean(on) : undefined}
      aria-label={interactive ? label : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={interactive ? onClick : undefined}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      style={{
        display: "inline-flex",
        alignItems: "center",
        width: 34,
        height: 18,
        borderRadius: 9999,
        border: "1px solid var(--smoke)",
        background: on ? "var(--smoke)" : "transparent",
        padding: 2,
        opacity: disabled ? 0.45 : 1,
        cursor: disabled ? "not-allowed" : "pointer",
      }}
    >
      <span
        style={{
          width: 12,
          height: 12,
          borderRadius: 9999,
          background: "var(--stone)",
          marginLeft: on ? 16 : 0,
          transition: "margin 300ms",
        }}
      />
    </span>
  );
}

/* ── Empty state ────────────────────────────────────────── */
export function EmptyState({ children, action }: { children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div
      style={{
        padding: "48px 24px",
        textAlign: "center",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 16,
      }}
    >
      <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>{children}</p>
      {action}
    </div>
  );
}

/* ── Loading spinner ────────────────────────────────────── */
export function Spinner({ size = 14, label = "Loading" }: { size?: number; label?: string }) {
  return (
    <span
      className="spinner"
      role="status"
      aria-label={label}
      style={{ width: size, height: size, borderWidth: Math.max(2, Math.round(size / 7)) }}
    />
  );
}

/* ── Confirmation dialog (destructive-aware modal) ──────── */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={() => {
        if (!busy) onCancel();
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.62)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
        padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(440px, 100%)",
          background: "var(--charcoal)",
          border: "1px solid var(--ash)",
          borderRadius: 6,
          padding: 24,
        }}
      >
        <h2 style={{ margin: "0 0 10px", fontSize: 16, fontWeight: 500, color: "var(--ivory)" }}>
          {title}
        </h2>
        <div style={{ margin: "0 0 22px", fontSize: 13, lineHeight: 1.5, color: "var(--stone)" }}>
          {message}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
          <button type="button" className="btn secondary small" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className="btn secondary small"
            onClick={onConfirm}
            disabled={busy}
            style={
              destructive
                ? { borderColor: "var(--error)", color: "var(--error)" }
                : { borderColor: "var(--silver)", color: "var(--ivory)" }
            }
          >
            {busy ? "Working" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
