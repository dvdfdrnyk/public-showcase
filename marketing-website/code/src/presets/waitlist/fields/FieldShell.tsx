import type { ReactNode } from "react";

interface FieldShellProps {
  id: string;
  label: string;
  required: boolean;
  error?: string;
  helpText?: string;
  // Suppresses the browser's label→input click-forwarding. Needed for fields
  // whose trigger is a custom button with its own open/close state: a
  // forwarded click from the label re-fires the trigger *after* the
  // document-level outside-click handler has already closed the dropdown,
  // producing a visible flicker and re-open.
  preventLabelClick?: boolean;
  children: ReactNode;
}

export function FieldShell({
  id,
  label,
  error,
  helpText,
  preventLabelClick,
  children,
}: Readonly<FieldShellProps>) {
  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={id}
        onClick={preventLabelClick ? (e) => e.preventDefault() : undefined}
        className="font-inter text-stone text-[11px] uppercase tracking-[0.2em] flex items-center gap-2"
      >
        <span>{label}</span>
      </label>
      {children}
      {helpText && !error && (
        <p className="font-inter text-stone/60 text-[11px]">{helpText}</p>
      )}
      {error && (
        <p
          role="alert"
          className="font-inter text-error text-[11px] tracking-wide"
        >
          {error}
        </p>
      )}
    </div>
  );
}

export const INPUT_CLASSES =
  "w-full bg-charcoal border border-ash text-ivory font-inter text-base px-4 py-3 " +
  "placeholder:text-stone/40 placeholder:uppercase placeholder:tracking-[0.15em] placeholder:text-[10px] md:placeholder:text-xs " +
  "focus:border-ivory focus:outline-none transition-colors duration-200 " +
  "disabled:opacity-50 disabled:cursor-not-allowed";

export const INPUT_ERROR_CLASSES = "border-error/60 focus:border-error";
