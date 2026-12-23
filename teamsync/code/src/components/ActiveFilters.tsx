interface ActiveFiltersProps {
  searchQuery: string;
  selectedTags: { slug: string; label: string }[];
  selectedMode: string;
  selectedStatus: string;
  onRemoveSearch: () => void;
  onRemoveTag: (slug: string) => void;
  onRemoveMode: () => void;
  onRemoveStatus: () => void;
  onClearAll: () => void;
  tagMatchMode?: 'any' | 'all';
}

export default function ActiveFilters({
  searchQuery,
  selectedTags,
  selectedMode,
  selectedStatus,
  onRemoveSearch,
  onRemoveTag,
  onRemoveMode,
  onRemoveStatus,
  onClearAll,
  tagMatchMode,
}: ActiveFiltersProps) {
  const hasFilters =
    searchQuery.trim() !== '' || selectedTags.length > 0 || selectedMode !== '' || selectedStatus !== 'active';

  if (!hasFilters) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 mb-3">
      {searchQuery.trim() !== '' && (
        <span className="inline-flex items-center gap-1 text-xs border border-[rgba(222,222,222,0.4)] bg-transparent text-[#A39C8F] btn-trim btn-pad-0.5 tracking-widest">
          <span>&ldquo;{searchQuery.trim()}&rdquo;</span>
          <button
            onClick={onRemoveSearch}
            className="hover:text-[#EFECE7] font-medium transition-colors"
            aria-label="Remove search filter"
          >
            ×
          </button>
        </span>
      )}

      {selectedTags.map((tag) => (
        <span
          key={tag.slug}
          className="inline-flex items-center gap-1 text-xs border border-[rgba(222,222,222,0.4)] bg-transparent text-[#A39C8F] btn-trim btn-pad-0.5 uppercase tracking-widest"
        >
          <span>{tag.label}</span>
          <button
            onClick={() => onRemoveTag(tag.slug)}
            className="hover:text-[#EFECE7] font-medium transition-colors"
            aria-label={`Remove ${tag.label} filter`}
          >
            ×
          </button>
        </span>
      ))}
      {selectedTags.length >= 2 && (
        <span className="text-xs text-[#A39C8F] uppercase tracking-widest px-1">
          {tagMatchMode === 'all' ? 'AND' : 'OR'}
        </span>
      )}

      {selectedMode !== '' && (
        <span className="inline-flex items-center gap-1 text-xs border border-[rgba(222,222,222,0.4)] bg-transparent text-[#A39C8F] btn-trim btn-pad-0.5 uppercase tracking-widest">
          <span>Mode: {selectedMode}</span>
          <button
            onClick={onRemoveMode}
            className="hover:text-[#EFECE7] font-medium transition-colors"
            aria-label="Remove mode filter"
          >
            ×
          </button>
        </span>
      )}

      {selectedStatus !== 'active' && (
        <span className="inline-flex items-center gap-1 text-xs border border-[rgba(222,222,222,0.4)] bg-transparent text-[#A39C8F] btn-trim btn-pad-0.5 uppercase tracking-widest">
          <span>Status: {selectedStatus}</span>
          <button
            onClick={onRemoveStatus}
            className="hover:text-[#EFECE7] font-medium transition-colors"
            aria-label="Remove status filter"
          >
            ×
          </button>
        </span>
      )}

      <button
        onClick={onClearAll}
        className="text-xs text-[#A39C8F] hover:text-[#EFECE7] uppercase tracking-widest transition-colors"
      >
        Clear all
      </button>
    </div>
  );
}
