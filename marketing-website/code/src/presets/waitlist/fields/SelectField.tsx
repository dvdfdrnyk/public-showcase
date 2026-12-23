import type { Field } from "../schema";
import { FieldShell, INPUT_CLASSES, INPUT_ERROR_CLASSES } from "./FieldShell";

interface SelectFieldProps {
  field: Field;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
}

export function SelectField({
  field,
  value,
  onChange,
  error,
  disabled,
}: Readonly<SelectFieldProps>) {
  const id = `wl-${field.name}`;
  const options = field.options ?? [];

  return (
    <FieldShell
      id={id}
      label={field.label}
      required={field.required}
      error={error}
      helpText={field.helpText}
    >
      <div className="relative">
        <select
          id={id}
          name={field.name}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-required={field.required}
          aria-invalid={!!error}
          disabled={disabled}
          className={`${INPUT_CLASSES} appearance-none pr-10 ${error ? INPUT_ERROR_CLASSES : ""} ${value === "" ? "text-stone/40" : ""}`}
          style={{ borderRadius: 0 }}
        >
          <option value="" disabled>
            {field.placeholder ?? "Select an option"}
          </option>
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} className="text-ivory bg-charcoal">
              {opt.label}
            </option>
          ))}
        </select>
        {/* Chevron — matches site tracking aesthetic, not a default browser caret */}
        <svg
          aria-hidden="true"
          className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-stone"
          width="12"
          height="8"
          viewBox="0 0 12 8"
          fill="none"
        >
          <path
            d="M1 1.5L6 6.5L11 1.5"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="square"
          />
        </svg>
      </div>
    </FieldShell>
  );
}
