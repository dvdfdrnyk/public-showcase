import React, { useEffect, useRef, useState } from "react";

import {
  BaseSelect,
  BaseTextField,
  FieldShell,
  useFieldError,
  type SelectOption,
} from "./BaseField";
import {
  ENTITY_DISPLAY_TO_VALUE,
  ENTITY_TYPE_DISPLAY,
  SUS_MONTHS,
  US_STATES,
  finalizeCurrency,
  formatDate,
  maskCurrency,
  maskDate,
  maskEin,
  maskNaics,
  maskPercent,
  maskPhone,
  maskSsn,
  maskZip,
  parseDate,
  validateDate,
  validateEin,
  validateEmail,
  validateNaics,
  validatePercent,
  validatePhone,
  validateSsn,
  validateText,
  validateUrl,
  validateZip,
  type ValidateOpts,
} from "@/lib/fieldFormats";

export {
  FieldShell,
  RequiredMark,
  useFieldFormController,
  type FieldFormController,
} from "./BaseField";

/*
  Wrapped, validated field components — the layer forms actually import. Each = a base primitive
  (BaseTextField / BaseSelect / FieldShell) + ONE mask + ONE validator + its attributes (inputMode,
  placeholder, allowed values). Drop one into a form and validation + masking come with it; inside a
  useFieldFormController() Provider it also self-registers so the form can block submit.

  Consolidation: the masks/validators live in src/lib/fieldFormats.ts and the calendar + industry
  pickers live HERE, so Merchant Profile, Lender Information, and New Deal share one implementation.
*/

/** Props common to every simple wrapped field. */
export interface FieldProps {
  label?: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  /** Unique registration key for block-submit (defaults to the label). */
  name?: string;
  span?: boolean;
  readOnly?: boolean;
  placeholder?: string;
}

/** Build a masked + validated text field bound to one mask + one validator. */
function makeTextField(
  mask: (v: string) => string,
  validate: (v: string, o?: ValidateOpts) => string | null,
  defaults: { inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"]; placeholder?: string; prefix?: string; suffix?: string } = {},
  finalize?: (v: string) => string,
) {
  return function WrappedField({ label, value, onChange, required, name, span, readOnly, placeholder }: FieldProps) {
    const error = validate(value, { required });
    const { show, onBlur } = useFieldError(name ?? label ?? "field", error);
    return (
      <BaseTextField
        label={label}
        value={value}
        required={required}
        span={span}
        readOnly={readOnly}
        name={name}
        inputMode={defaults.inputMode}
        placeholder={placeholder ?? defaults.placeholder}
        prefix={defaults.prefix}
        suffix={defaults.suffix}
        onChange={(v) => onChange(mask(v))}
        onBlur={() => {
          if (finalize) onChange(finalize(value));
          onBlur();
        }}
        error={show ? error : null}
      />
    );
  };
}

/* ── Simple masked + validated text fields ──────────────────────────────── */

export const PhoneField = makeTextField(maskPhone, validatePhone, { inputMode: "tel", placeholder: "(XXX) XXX-XXXX" });
export const SsnField = makeTextField(maskSsn, validateSsn, { inputMode: "numeric", placeholder: "XXX-XX-XXXX" });
export const EinField = makeTextField(maskEin, validateEin, { inputMode: "numeric", placeholder: "XX-XXXXXXX" });
export const ZipField = makeTextField(maskZip, validateZip, { inputMode: "numeric" });
export const NaicsField = makeTextField(maskNaics, validateNaics, { inputMode: "numeric" });
export const PercentField = makeTextField(maskPercent, validatePercent, { inputMode: "numeric", suffix: "%" });
export const CurrencyField = makeTextField(maskCurrency, validateText, { inputMode: "numeric" }, finalizeCurrency);

/** Email is not masked (free text), only validated. */
export function EmailField({ label, value, onChange, required, name, span, readOnly, placeholder }: FieldProps) {
  const error = validateEmail(value, { required });
  const { show, onBlur } = useFieldError(name ?? label ?? "email", error);
  return (
    <BaseTextField
      label={label}
      value={value}
      required={required}
      span={span}
      readOnly={readOnly}
      name={name}
      inputMode="email"
      placeholder={placeholder}
      onChange={onChange}
      onBlur={onBlur}
      error={show ? error : null}
    />
  );
}

/** Website / URL — free text, validated when present. */
export function UrlField({ label, value, onChange, required, name, span, readOnly, placeholder }: FieldProps) {
  const error = validateUrl(value, { required });
  const { show, onBlur } = useFieldError(name ?? label ?? "url", error);
  return (
    <BaseTextField
      label={label}
      value={value}
      required={required}
      span={span}
      readOnly={readOnly}
      name={name}
      inputMode="url"
      placeholder={placeholder}
      onChange={onChange}
      onBlur={onBlur}
      error={show ? error : null}
    />
  );
}

/** Plain text with optional required validation (e.g. Legal name, City, Business address). */
export function TextField({ label, value, onChange, required, name, span, readOnly, placeholder }: FieldProps) {
  const error = validateText(value, { required });
  const { show, onBlur } = useFieldError(name ?? label ?? "text", error);
  return (
    <BaseTextField
      label={label}
      value={value}
      required={required}
      span={span}
      readOnly={readOnly}
      name={name}
      placeholder={placeholder}
      onChange={onChange}
      onBlur={onBlur}
      error={show ? error : null}
    />
  );
}

/** Read-only display row for a parser-sourced / non-editable value (e.g. deferred PII). */
export function ReadonlyField({ label, value, span }: { label: string; value: string; span?: boolean }) {
  return (
    <FieldShell label={label} span={span}>
      <div
        className="input tnum"
        style={{
          display: "flex",
          alignItems: "center",
          background: "transparent",
          color: value ? "var(--silver)" : "var(--stone)",
        }}
      >
        {value || "Not on file"}
      </div>
    </FieldShell>
  );
}

/* ── Selects ────────────────────────────────────────────────────────────── */

const STATE_OPTIONS: SelectOption[] = US_STATES.map((s) => ({ value: s.code, label: s.label }));
const ENTITY_OPTIONS: SelectOption[] = ENTITY_TYPE_DISPLAY.map((d) => ({ value: ENTITY_DISPLAY_TO_VALUE[d], label: d }));

/** State picker (emits the USPS code; matches the api @IsIn(US_STATES)). */
export function StateField({ label, value, onChange, required, name, span }: FieldProps) {
  // A blank or valid code never errors here (the options are constrained); required catches blank.
  const error = required && (value == null || value.trim() === "") ? "Select a state." : null;
  const { show, onBlur } = useFieldError(name ?? label ?? "state", error);
  return (
    <BaseSelect
      label={label}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      options={STATE_OPTIONS}
      required={required}
      span={span}
      name={name}
      error={show ? error : null}
    />
  );
}

/** Entity-type picker (shows the friendly label, emits the API enum value). */
export function EntityTypeField({ label, value, onChange, required, name, span }: FieldProps) {
  const error = required && (value == null || value.trim() === "") ? "Select an entity type." : null;
  const { show, onBlur } = useFieldError(name ?? label ?? "entityType", error);
  return (
    <BaseSelect
      label={label}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      options={ENTITY_OPTIONS}
      required={required}
      span={span}
      name={name}
      error={show ? error : null}
    />
  );
}

/** Generic single-select over a string[] (e.g. Status: Active / Paused). */
export function SelectField({
  label,
  value,
  onChange,
  options,
  required,
  name,
  span,
  placeholder,
}: FieldProps & { options: string[] }) {
  const error = required && (value == null || value.trim() === "") ? "Select an option." : null;
  const { show, onBlur } = useFieldError(name ?? label ?? "select", error);
  return (
    <BaseSelect
      label={label}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      options={options.map((o) => ({ value: o, label: o }))}
      required={required}
      span={span}
      name={name}
      placeholder={placeholder}
      error={show ? error : null}
    />
  );
}

/* ── Date field (calendar + masked text), extracted from the New Deal intake ── */

function CalChevron({ dir = "left", double }: { dir?: "left" | "right"; double?: boolean }) {
  const flip = dir === "right" ? "scale(-1,1) translate(-12,0)" : undefined;
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true" style={{ display: "block" }}>
      <g transform={flip} stroke="currentColor" strokeWidth="1">
        {double ? (
          <>
            <path d="M6.5 2 L2.5 6 L6.5 10" />
            <path d="M10 2 L6 6 L10 10" />
          </>
        ) : (
          <path d="M8 2 L4 6 L8 10" />
        )}
      </g>
    </svg>
  );
}

function CalNavBtn({ onClick, label, children }: { onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      type="button"
      style={{
        background: "none",
        border: "1px solid transparent",
        borderRadius: 2,
        cursor: "pointer",
        color: "var(--stone)",
        padding: 4,
        display: "inline-flex",
        transition: "color 300ms",
      }}
      onMouseEnter={(e) => { e.currentTarget.style.color = "var(--silver)"; }}
      onMouseLeave={(e) => { e.currentTarget.style.color = "var(--stone)"; }}
    >
      {children}
    </button>
  );
}

function CalSelect({
  value,
  options,
  onChange,
  label,
}: {
  value: number;
  options: { value: number; label: string | number }[];
  onChange: (v: number) => void;
  label: string;
}) {
  return (
    <span style={{ position: "relative", display: "inline-flex" }}>
      <select
        value={value}
        aria-label={label}
        onChange={(e) => onChange(parseInt(e.target.value, 10))}
        className="tnum"
        style={{
          appearance: "none",
          WebkitAppearance: "none",
          cursor: "pointer",
          background: "transparent",
          border: "1px solid transparent",
          borderRadius: 2,
          color: "var(--ivory)",
          fontFamily: "var(--font-ui)",
          fontSize: 12,
          padding: "3px 18px 3px 6px",
          transition: "border-color 300ms",
        }}
        onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--smoke)"; }}
        onMouseLeave={(e) => { e.currentTarget.style.borderColor = "transparent"; }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} style={{ background: "var(--charcoal)", color: "var(--ivory)" }}>{o.label}</option>
        ))}
      </select>
      <svg
        width="8" height="5" viewBox="0 0 8 5" fill="none" aria-hidden="true"
        style={{ position: "absolute", right: 6, top: "50%", marginTop: -2, pointerEvents: "none", color: "var(--stone)" }}
      >
        <path d="M1 1 L4 4 L7 1" stroke="currentColor" strokeWidth="1" />
      </svg>
    </span>
  );
}

const DATE_CAL_STYLE = `.cal-nav:hover { color: var(--silver); }`;

/** Date field: a masked mm/dd/yyyy text input plus a calendar popover. Validates the date. */
export function DateField({ label, value, onChange, required, name, span }: FieldProps) {
  const error = validateDate(value, { required });
  const { show, onBlur } = useFieldError(name ?? label ?? "date", error);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => {
    const p = parseDate(value);
    return p ? { mo: p.mo - 1, y: p.y } : { mo: 5, y: 2026 };
  });
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const openCal = () => {
    const p = parseDate(value);
    if (p) setView({ mo: p.mo - 1, y: p.y });
    setOpen(!open);
  };
  const step = (months: number) => {
    const total = view.y * 12 + view.mo + months;
    setView({ y: Math.floor(total / 12), mo: ((total % 12) + 12) % 12 });
  };
  const sel = parseDate(value);
  const firstDay = new Date(view.y, view.mo, 1).getDay();
  const daysInMonth = new Date(view.y, view.mo + 1, 0).getDate();
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  const pick = (d: number) => {
    onChange(formatDate({ mo: view.mo + 1, d, y: view.y }));
    setOpen(false);
  };
  const invalid = show && !!error;
  return (
    <FieldShell label={label} required={required} error={show ? error : null} span={span} htmlFor={name}>
      <style>{DATE_CAL_STYLE}</style>
      <div ref={ref} style={{ position: "relative" }}>
        <div style={{ position: "relative" }}>
          <input
            className="input tnum"
            name={name}
            aria-invalid={invalid || undefined}
            placeholder="mm/dd/yyyy"
            value={value}
            inputMode="numeric"
            style={{ paddingRight: 38, ...(invalid ? { borderColor: "var(--error)" } : {}) }}
            onChange={(e) => onChange(maskDate(e.target.value))}
            onBlur={() => { const p = parseDate(value); if (p) onChange(formatDate(p)); onBlur(); }}
            onFocus={() => setOpen(false)}
          />
          <button
            type="button"
            onClick={openCal}
            aria-label="Open calendar"
            aria-expanded={open}
            style={{
              position: "absolute", right: 1, top: 1, bottom: 1, width: 34,
              background: "none", border: "none", borderLeft: "1px solid var(--ash)",
              cursor: "pointer", color: open ? "var(--silver)" : "var(--stone)",
              display: "flex", alignItems: "center", justifyContent: "center", transition: "color 300ms",
            }}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <rect x="1.5" y="2.5" width="11" height="10" rx="1" stroke="currentColor" strokeWidth="1" />
              <path d="M1.5 5.5 H12.5" stroke="currentColor" strokeWidth="1" />
              <path d="M4.5 1 V3.5 M9.5 1 V3.5" stroke="currentColor" strokeWidth="1" />
            </svg>
          </button>
        </div>
        {open && (
          <div style={{
            position: "absolute", zIndex: 40, top: "100%", left: 0, marginTop: 6, width: 252,
            background: "var(--charcoal)", border: "1px solid var(--ash)", borderRadius: 2,
            padding: 14, boxShadow: "0 12px 32px rgba(0, 0, 0, 0.5)",
          }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
              <CalNavBtn label="Previous month" onClick={() => step(-1)}><CalChevron /></CalNavBtn>
              <div style={{ display: "flex", alignItems: "center" }}>
                <CalSelect label="Month" value={view.mo} options={SUS_MONTHS.map((m, i) => ({ value: i, label: m }))} onChange={(mo) => setView({ ...view, mo })} />
                <CalSelect label="Year" value={view.y} options={Array.from({ length: 101 }, (_, i) => ({ value: 1930 + i, label: 1930 + i }))} onChange={(y) => setView({ ...view, y })} />
              </div>
              <CalNavBtn label="Next month" onClick={() => step(1)}><CalChevron dir="right" /></CalNavBtn>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2, marginBottom: 4 }}>
              {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                <span key={i} style={{ fontSize: 10, textTransform: "uppercase", letterSpacing: "0.1em", color: "var(--stone)", textAlign: "center", padding: "4px 0" }}>{d}</span>
              ))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2 }}>
              {cells.map((d, i) => d === null ? <span key={i}></span> : (
                <button
                  key={i}
                  type="button"
                  onClick={() => pick(d)}
                  className="tnum"
                  style={{
                    height: 28, border: "1px solid transparent", borderRadius: 2, cursor: "pointer",
                    fontFamily: "var(--font-ui)",
                    fontSize: 12,
                    background: sel && sel.d === d && sel.mo === view.mo + 1 && sel.y === view.y ? "var(--ivory)" : "transparent",
                    color: sel && sel.d === d && sel.mo === view.mo + 1 && sel.y === view.y ? "var(--midnight)" : "var(--silver)",
                    transition: "background-color 300ms, color 300ms",
                  }}
                  onMouseEnter={(e) => { if (e.currentTarget.style.background !== "var(--ivory)") e.currentTarget.style.borderColor = "var(--smoke)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = "transparent"; }}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </FieldShell>
  );
}

/* ── Industry picker (searchable taxonomy), extracted from the New Deal intake ── */

export interface IndustryGroup {
  cat: string;
  items: [string, string][];
}

/** Searchable industry picker over a taxonomy; reports the selected name + its NAICS code. */
export function IndustryField({
  label,
  value,
  required,
  name,
  span,
  taxonomy,
  onChange,
}: {
  label?: string;
  value: string;
  required?: boolean;
  name?: string;
  span?: boolean;
  taxonomy: IndustryGroup[];
  onChange: (name: string, naics: string | null) => void;
}) {
  const error = validateText(value, { required });
  const { show, onBlur } = useFieldError(name ?? label ?? "industry", error);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [anchorRight, setAnchorRight] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open && ref.current) {
      const rect = ref.current.getBoundingClientRect();
      setAnchorRight(rect.left + 420 > window.innerWidth - 16);
    }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) { setOpen(false); onBlur(); } };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open, onBlur]);
  const q = query.toLowerCase();
  const naicsFor = (n: string): string | null => {
    for (const g of taxonomy) {
      const hit = g.items.find(([name2]) => name2 === n);
      if (hit) return hit[1];
    }
    return null;
  };
  const invalid = show && !!error;
  return (
    <FieldShell label={label} required={required} error={show ? error : null} span={span} htmlFor={name}>
      <div ref={ref} style={{ position: "relative", minWidth: 0, maxWidth: "100%" }}>
        <button
          type="button"
          className="input"
          onClick={() => { setOpen(!open); setQuery(""); }}
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          style={{
            display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
            cursor: "pointer", textAlign: "left",
            color: value ? "var(--ivory)" : "var(--stone)",
            borderColor: invalid ? "var(--error)" : open ? "var(--silver)" : "var(--ash)",
          }}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {value || "Select industry"}
          </span>
          <svg width="10" height="6" viewBox="0 0 10 6" fill="none" aria-hidden="true" style={{ flexShrink: 0, color: "var(--stone)" }}>
            <path d="M1 1 L5 5 L9 1" stroke="currentColor" strokeWidth="1" />
          </svg>
        </button>
        {value && naicsFor(value) && (
          <div className="tnum" style={{ marginTop: 6, fontSize: 11, color: "var(--stone)" }}>NAICS {naicsFor(value)}</div>
        )}
        {open && (
          <div style={{
            position: "absolute", zIndex: 40, top: "calc(100% - 18px)", width: 420, marginTop: 6,
            ...(anchorRight ? { right: 0 } : { left: 0 }),
            background: "var(--charcoal)", border: "1px solid var(--ash)", borderRadius: 2,
            boxShadow: "0 12px 32px rgba(0, 0, 0, 0.5)",
          }}>
            <input
              autoFocus
              placeholder="Search industries or NAICS"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{
                display: "block", width: "100%", background: "transparent", border: "none",
                borderBottom: "1px solid var(--ash)", outline: "none",
                color: "var(--ivory)",
                fontFamily: "var(--font-ui)",
                fontSize: 13, padding: "10px 12px",
              }}
            />
            <div style={{ maxHeight: 290, overflowY: "auto", padding: "4px 0 8px" }}>
              {taxonomy.map((g) => {
                const items = g.items.filter(([n, code]) =>
                  q === "" || n.toLowerCase().includes(q) || g.cat.toLowerCase().includes(q) || code.includes(q),
                );
                if (items.length === 0) return null;
                return (
                  <div key={g.cat}>
                    <div style={{
                      padding: "10px 12px 4px", fontSize: 10, textTransform: "uppercase",
                      letterSpacing: "0.16em", color: "var(--stone)",
                    }}>{g.cat}</div>
                    {items.map(([n, code]) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => { onChange(n, code); setOpen(false); onBlur(); }}
                        style={{
                          display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12,
                          width: "100%", background: "none", border: "none", cursor: "pointer",
                          padding: "6px 12px",
                          fontFamily: "var(--font-ui)",
                          fontSize: 12, textAlign: "left",
                          color: value === n ? "var(--ivory)" : "var(--silver)",
                          transition: "background-color 300ms",
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = "var(--ash)"; }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                      >
                        <span>{n}</span>
                        <span className="tnum" style={{ flexShrink: 0, fontSize: 11, color: "var(--stone)" }}>{code}</span>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </FieldShell>
  );
}
