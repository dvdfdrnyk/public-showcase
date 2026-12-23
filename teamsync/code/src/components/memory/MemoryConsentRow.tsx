'use client';

/**
 * MemoryConsentRow — one catalog row in the E-10 memory picker.
 *
 * Directly models `components/modules/ScopeConsentRow`'s grant affordance:
 *   - `locked` (a mandatory project-preset memory) → checkbox forced checked +
 *     disabled + a "Mandatory" hint, exactly the ScopeConsentRow "auto-granted /
 *     LOCKED" state. It cannot be deselected.
 *   - otherwise (a customizable global) → a togglable checkbox.
 *
 * Pure presentation + a single `onToggle` callback; the parent owns the ticked
 * set. Tags render only when present (forward-compatible — the tags backfill is
 * a deferred cross-repo task). Sub-tag category labels render alongside them,
 * resolved from stable IDs via the injected `resolveSubtag` map (raw ID shown
 * when the sub-tag manifest is absent/unpublished).
 */

interface MemoryConsentRowProps {
  id: string;
  name: string;
  description?: string;
  version?: string;
  tags?: string[];
  /** Stable sub-tag IDs categorizing this memory (resolved to labels via `resolveSubtag`). */
  subtags?: string[];
  /** ID → label resolver from the sub-tag manifest; falls back to the raw ID when unmapped. */
  resolveSubtag?: (id: string) => string;
  /** Mandatory preset memory → checked + disabled + non-deselectable. */
  locked?: boolean;
  checked: boolean;
  onToggle?: (id: string, checked: boolean) => void;
  /** Optional lazy-preview affordance (fetches the `.md` on demand). */
  onPreview?: (id: string) => void;
}

export default function MemoryConsentRow({
  id,
  name,
  description,
  version,
  tags,
  subtags,
  resolveSubtag,
  locked = false,
  checked,
  onToggle,
  onPreview,
}: MemoryConsentRowProps) {
  return (
    <label
      className="flex items-start gap-3 px-3 py-2.5 border border-[#2E2E2E] bg-[#1C1C1C] cursor-pointer hover:border-[#383838] transition-colors"
      style={locked ? { cursor: 'default', opacity: 0.85 } : undefined}
    >
      <input
        type="checkbox"
        checked={locked ? true : checked}
        disabled={locked}
        onChange={(e) => onToggle?.(id, e.target.checked)}
        className="mt-0.5 accent-[#EFECE7]"
        aria-label={name}
      />
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2 flex-wrap">
          <span className="text-sm text-[#EFECE7]">{name}</span>
          {version ? <span className="text-[10px]/[14px] text-[#6B6560]">v{version}</span> : null}
          {locked ? (
            <span
              className="text-[10px]/[14px] uppercase tracking-widest font-semibold btn-trim btn-pad-0.5"
              style={{ color: '#A39C8F', border: '1px solid #3A3A3A' }}
            >
              Mandatory
            </span>
          ) : null}
        </span>
        {description ? (
          <span className="block text-[12px]/[16px] text-[#A39C8F] mt-0.5">{description}</span>
        ) : (
          <span className="block text-[11px]/[16px] text-[#6B6560] mt-0.5 italic">No description yet</span>
        )}
        {subtags && subtags.length > 0 ? (
          <span className="flex flex-wrap gap-1 mt-1.5">
            {subtags.map((s) => (
              <span
                key={s}
                className="text-[10px]/[14px] uppercase tracking-widest btn-trim btn-pad-0.5 text-[#EFECE7]"
                style={{ border: '1px solid #3A3A3A', backgroundColor: '#232323' }}
              >
                {resolveSubtag ? resolveSubtag(s) : s}
              </span>
            ))}
          </span>
        ) : null}
        {tags && tags.length > 0 ? (
          <span className="flex flex-wrap gap-1 mt-1.5">
            {tags.map((t) => (
              <span
                key={t}
                className="text-[10px]/[14px] uppercase tracking-widest btn-trim btn-pad-0.5 text-[#A39C8F]"
                style={{ border: '1px solid #2E2E2E', backgroundColor: '#232323' }}
              >
                {t}
              </span>
            ))}
          </span>
        ) : null}
      </span>
      {onPreview ? (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onPreview(id);
          }}
          className="text-[10px]/[14px] uppercase tracking-widest text-[#A39C8F] hover:text-[#EFECE7] transition-colors flex-shrink-0 mt-0.5"
        >
          Preview
        </button>
      ) : null}
    </label>
  );
}
