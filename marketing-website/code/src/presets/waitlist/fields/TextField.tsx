import type { Field } from "../schema";
import { FieldShell, INPUT_CLASSES, INPUT_ERROR_CLASSES } from "./FieldShell";

interface TextFieldProps {
  field: Field;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}

export function TextField({
  field,
  value,
  onChange,
  error,
  disabled,
  autoFocus,
}: Readonly<TextFieldProps>) {
  const id = `wl-${field.name}`;
  const htmlType = field.type === "tel" ? "tel" : field.type === "email" ? "email" : "text";

  return (
    <FieldShell
      id={id}
      label={field.label}
      required={field.required}
      error={error}
      helpText={field.helpText}
    >
      <input
        id={id}
        name={field.name}
        type={htmlType}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder}
        autoComplete={field.autocomplete}
        aria-required={field.required}
        aria-invalid={!!error}
        disabled={disabled}
        autoFocus={autoFocus}
        maxLength={field.maxLength}
        className={`${INPUT_CLASSES} ${error ? INPUT_ERROR_CLASSES : ""}`}
        style={{ borderRadius: 0 }}
      />
    </FieldShell>
  );
}
