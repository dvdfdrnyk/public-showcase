import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

/*
  Base field primitives — the REUSABLE shell every form input is built on. These know nothing about
  phones / dates / EINs; the wrapped components in ./index.tsx compose these with a specific mask +
  validator + attributes. Color/typography flow from the 23 STREET tokens (.input / .field-label).

  Validation coordination: a form wraps its fields in the provider from useFieldFormController() and
  every wrapped field self-registers its error (via useFieldError). The form can then block submit
  (isValid()) and reveal all errors at once (reveal()) without prop-drilling.
*/

/* ── Field-form registry (block-submit + reveal-all coordination) ───────── */

interface FieldRegistry {
  register(name: string, error: string | null): void;
  unregister(name: string): void;
  /** When true, every field shows its error even if not yet blurred (set on a submit attempt). */
  showAll: boolean;
}

const FieldFormContext = createContext<FieldRegistry | null>(null);

export interface FieldFormController {
  /** Wrap the form's fields in this so they register + react to reveal(). */
  Provider: (props: { children: React.ReactNode }) => React.ReactElement;
  /** True when no registered field currently has an error. */
  isValid: () => boolean;
  /** Reveal every field's error (call on a blocked submit attempt). */
  reveal: () => void;
  /** Clear the reveal flag (call after a successful save / when the record reloads). */
  reset: () => void;
}

/** Create a form-validation controller. Fields inside its Provider self-register their errors. */
export function useFieldFormController(): FieldFormController {
  const errorsRef = useRef<Map<string, string | null>>(new Map());
  const [showAll, setShowAll] = useState(false);

  const register = useCallback((name: string, error: string | null) => {
    errorsRef.current.set(name, error);
  }, []);
  const unregister = useCallback((name: string) => {
    errorsRef.current.delete(name);
  }, []);

  const value = useMemo<FieldRegistry>(
    () => ({ register, unregister, showAll }),
    [register, unregister, showAll],
  );

  const Provider = useCallback(
    ({ children }: { children: React.ReactNode }) => (
      <FieldFormContext.Provider value={value}>{children}</FieldFormContext.Provider>
    ),
    [value],
  );

  const isValid = useCallback(
    () => ![...errorsRef.current.values()].some(Boolean),
    [],
  );
  const reveal = useCallback(() => setShowAll(true), []);
  const reset = useCallback(() => setShowAll(false), []);

  return { Provider, isValid, reveal, reset };
}

/**
 * Wire one field's error into the surrounding form (if any) + local touched state. Returns whether
 * the error should currently SHOW (blurred or a submit attempt revealed all) and the onBlur handler.
 * Works with no provider too (then it just shows the error on blur).
 */
export function useFieldError(
  name: string,
  error: string | null,
): { show: boolean; onBlur: () => void } {
  const form = useContext(FieldFormContext);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    form?.register(name, error);
    return () => form?.unregister(name);
  }, [name, error, form]);
  const show = (touched || (form?.showAll ?? false)) && !!error;
  return { show, onBlur: () => setTouched(true) };
}

/* ── Presentational shell ───────────────────────────────────────────────── */

export function RequiredMark() {
  return (
    <span aria-label="required" style={{ color: "var(--stone)" }}>
      {" *"}
    </span>
  );
}

/** Label + required mark + children (the control) + an error line. The error reserves no layout
    jump: it only renders when present. Used by every base + wrapped field. */
export function FieldShell({
  label,
  required,
  error,
  span,
  htmlFor,
  children,
}: {
  label?: string;
  required?: boolean;
  error?: string | null;
  span?: boolean;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div style={span ? { gridColumn: "1 / -1" } : undefined}>
      {label != null && (
        <label className="field-label" htmlFor={htmlFor}>
          {label}
          {required && <RequiredMark />}
        </label>
      )}
      {children}
      {error && (
        <div role="alert" style={{ marginTop: 6, fontSize: 12, color: "var(--error)" }}>
          {error}
        </div>
      )}
    </div>
  );
}

/* ── Base text input ────────────────────────────────────────────────────── */

export interface BaseTextFieldProps {
  label?: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  error?: string | null;
  required?: boolean;
  placeholder?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  span?: boolean;
  readOnly?: boolean;
  name?: string;
  ariaLabel?: string;
  /** Optional leading affix (e.g. "$") — switches to the .input-group chrome. */
  prefix?: string;
  /** Optional trailing affix (e.g. "%", "months"). */
  suffix?: string;
}

export function BaseTextField({
  label,
  value,
  onChange,
  onBlur,
  error,
  required,
  placeholder,
  inputMode,
  span,
  readOnly,
  name,
  ariaLabel,
  prefix,
  suffix,
}: BaseTextFieldProps) {
  const invalid = !!error;
  const borderStyle = invalid ? { borderColor: "var(--error)" } : undefined;
  const control =
    prefix || suffix ? (
      <div className="input-group" style={borderStyle}>
        {prefix && <span className="affix">{prefix}</span>}
        <input
          name={name}
          aria-label={ariaLabel ?? (label == null ? name : undefined)}
          aria-invalid={invalid || undefined}
          placeholder={placeholder}
          inputMode={inputMode}
          value={value}
          readOnly={readOnly}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
        />
        {suffix && <span className="affix">{suffix}</span>}
      </div>
    ) : (
      <input
        className="input"
        name={name}
        aria-label={ariaLabel ?? (label == null ? name : undefined)}
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        inputMode={inputMode}
        value={value}
        readOnly={readOnly}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        style={borderStyle}
      />
    );
  return (
    <FieldShell label={label} required={required} error={error} span={span} htmlFor={name}>
      {control}
    </FieldShell>
  );
}

/* ── Base select ────────────────────────────────────────────────────────── */

export interface SelectOption {
  value: string;
  label: string;
}

export interface BaseSelectProps {
  label?: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  options: SelectOption[];
  error?: string | null;
  required?: boolean;
  span?: boolean;
  /** The empty/placeholder option label (e.g. "Select", "Not stated"). */
  placeholder?: string;
  name?: string;
}

export function BaseSelect({
  label,
  value,
  onChange,
  onBlur,
  options,
  error,
  required,
  span,
  placeholder = "Select",
  name,
}: BaseSelectProps) {
  const invalid = !!error;
  return (
    <FieldShell label={label} required={required} error={error} span={span} htmlFor={name}>
      <div style={{ position: "relative" }}>
        <select
          className="input"
          name={name}
          aria-label={label == null ? name : undefined}
          aria-invalid={invalid || undefined}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          style={{
            appearance: "none",
            WebkitAppearance: "none",
            cursor: "pointer",
            paddingRight: 36,
            color: value === "" ? "var(--stone)" : "var(--ivory)",
            ...(invalid ? { borderColor: "var(--error)" } : {}),
          }}
        >
          <option value="" style={{ background: "var(--charcoal)", color: "var(--stone)" }}>
            {placeholder}
          </option>
          {options.map((o) => (
            <option key={o.value} value={o.value} style={{ background: "var(--charcoal)", color: "var(--ivory)" }}>
              {o.label}
            </option>
          ))}
        </select>
        <svg
          width="10"
          height="6"
          viewBox="0 0 10 6"
          fill="none"
          aria-hidden="true"
          style={{ position: "absolute", right: 14, top: "50%", marginTop: -3, pointerEvents: "none", color: "var(--stone)" }}
        >
          <path d="M1 1 L5 5 L9 1" stroke="currentColor" strokeWidth="1" />
        </svg>
      </div>
    </FieldShell>
  );
}
