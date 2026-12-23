import type { Field } from "../schema";

interface TagSelectFieldProps {
  field: Field;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
}

export function TagSelectField({
  field,
  value,
  onChange,
  error,
  disabled,
}: Readonly<TagSelectFieldProps>) {
  const options = field.options ?? [];
  const groupId = `wl-${field.name}-group`;

  function handleSelect(optValue: string) {
    // Toggle off if already selected
    onChange(value === optValue ? "" : optValue);
  }

  return (
    <div className="flex flex-col gap-2" role="group" aria-labelledby={groupId}>
      <div
        id={groupId}
        className="font-inter text-stone flex items-center gap-2"
        style={{
          fontSize: "11px",
          letterSpacing: "0.2em",
          textTransform: "uppercase",
        }}
      >
        <span>{field.label}</span>
      </div>

      <div className="grid grid-cols-2 gap-2 md:flex">
        {options.map((opt) => {
          const selected = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => !disabled && handleSelect(opt.value)}
              aria-pressed={selected}
              disabled={disabled}
              className={`font-inter border px-2 py-0.5 leading-6 text-xs flex-1 min-w-0 whitespace-nowrap text-center transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed ${
                selected
                  ? "text-ivory border-ivory/75"
                  : "text-stone border-stone/40 hover:text-silver hover:border-silver/40"
              }`}
              style={{ borderRadius: 0 }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {error && (
        <p
          role="alert"
          className="font-inter text-error"
          style={{ fontSize: "11px", letterSpacing: "0.05em" }}
        >
          {error}
        </p>
      )}
    </div>
  );
}
