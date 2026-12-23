import type { Field } from "../schema";
import { FieldShell, INPUT_CLASSES, INPUT_ERROR_CLASSES } from "./FieldShell";

interface TextareaFieldProps {
  field: Field;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
}

export function TextareaField({
  field,
  value,
  onChange,
  error,
  disabled,
}: Readonly<TextareaFieldProps>) {
  const id = `wl-${field.name}`;
  const showCounter = !!field.maxLength;

  return (
    <FieldShell
      id={id}
      label={field.label}
      required={field.required}
      error={error}
      helpText={field.helpText}
    >
      <textarea
        id={id}
        name={field.name}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder}
        aria-required={field.required}
        aria-invalid={!!error}
        disabled={disabled}
        maxLength={field.maxLength}
        rows={4}
        className={`${INPUT_CLASSES} resize-none ${error ? INPUT_ERROR_CLASSES : ""}`}
        style={{ borderRadius: 0 }}
      />
      {showCounter && (
        <div className="font-inter text-stone/50 text-[10px] text-right tracking-wider">
          {value.length} / {field.maxLength}
        </div>
      )}
    </FieldShell>
  );
}
