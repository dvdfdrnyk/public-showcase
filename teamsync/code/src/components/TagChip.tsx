'use client';

interface TagChipProps {
  slug: string;
  label: string;
  color?: string;
  onRemove?: () => void;
}

export default function TagChip({ slug, label, color, onRemove }: TagChipProps) {
  return (
    <span
      key={slug}
      className="inline-flex items-center gap-1 text-xs btn-trim btn-pad-0.5 text-white font-medium"
      style={{ backgroundColor: color ?? '#6b7280' }}
      title={label}
    >
      <span>{label}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="ml-0.5 hover:opacity-75 transition-opacity leading-none"
          aria-label={`Remove tag ${label}`}
        >
          ×
        </button>
      )}
    </span>
  );
}
