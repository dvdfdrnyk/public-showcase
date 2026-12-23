import Collapse from './ui/Collapse';

interface FilterPanelProps {
  allTags: { slug: string; label: string }[];
  selectedTags: string[];
  onTagToggle: (slug: string) => void;
  selectedMode: string;
  onModeChange: (mode: string) => void;
  selectedStatus: string;
  onStatusChange: (status: string) => void;
  allAccounts: { _id: string; name: string }[];
  selectedContributedBy: string;
  onContributedByChange: (accountId: string) => void;
  tagMatchMode: 'any' | 'all';
  onTagMatchModeChange: (mode: 'any' | 'all') => void;
}

const TRACKING_MODES = ['', 'auto', 'manual', 'hybrid'];
const TRACKING_MODE_LABELS: Record<string, string> = {
  '': 'Any',
  auto: 'Auto',
  manual: 'Manual',
  hybrid: 'Hybrid',
};

export default function FilterPanel({
  allTags,
  selectedTags,
  onTagToggle,
  selectedMode,
  onModeChange,
  selectedStatus,
  onStatusChange,
  allAccounts,
  selectedContributedBy,
  onContributedByChange,
  tagMatchMode,
  onTagMatchModeChange,
}: FilterPanelProps) {
  return (
    // Placed and revealed by its caller (ProjectsPageClient: 5a's Reveal).
    <div className="bg-[#232323] border border-[#2E2E2E] shadow-2xl p-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Tags */}
        <div>
          <h4 className="text-xs font-semibold text-[#A39C8F] uppercase tracking-widest mb-2">
            Tags
          </h4>
          <div className="flex flex-wrap gap-1.5">
            {allTags.length === 0 ? (
              <span className="text-xs text-[#A39C8F]">No tags</span>
            ) : (
              allTags.map((tag) => (
                <button
                  key={tag.slug}
                  onClick={() => onTagToggle(tag.slug)}
                  className={`text-xs btn-trim btn-pad-1 border uppercase tracking-widest transition-colors ${
                    selectedTags.includes(tag.slug)
                      ? 'border-[#EFECE7] bg-[#EFECE7] text-[#121212]'
                      : 'border-[#2E2E2E] bg-transparent text-[#A39C8F] hover:border-[#EFECE7] hover:text-[#EFECE7]'
                  }`}
                >
                  {tag.label}
                </button>
              ))
            )}
          </div>
          {/* Row 9: the Match row opens its height, then fades in (and back). */}
          <Collapse open={selectedTags.length >= 2} unmountOnClose>
            <div className="flex items-center gap-1 pt-2">
              <span className="text-xs text-[#A39C8F] uppercase tracking-widest mr-1">Match:</span>
              {(['any', 'all'] as const).map((mode) => (
                <button
                  key={mode}
                  onClick={() => onTagMatchModeChange(mode)}
                  className={`text-xs btn-trim btn-pad-0.5 border uppercase tracking-widest transition-colors ${
                    tagMatchMode === mode
                      ? 'border-[#EFECE7] bg-[#EFECE7] text-[#121212]'
                      : 'border-[#2E2E2E] bg-transparent text-[#A39C8F] hover:border-[#EFECE7] hover:text-[#EFECE7]'
                  }`}
                >
                  {mode === 'any' ? 'OR' : 'AND'}
                </button>
              ))}
            </div>
          </Collapse>
        </div>

        {/* Tracking mode */}
        <div>
          <h4 className="text-xs font-semibold text-[#A39C8F] uppercase tracking-widest mb-2">
            Tracking Mode
          </h4>
          <div className="flex gap-1.5 flex-wrap">
            {TRACKING_MODES.map((mode) => (
              <button
                key={mode || 'any'}
                onClick={() => onModeChange(mode)}
                className={`text-xs btn-trim btn-pad-1 border uppercase tracking-widest transition-colors ${
                  selectedMode === mode
                    ? 'border-[#EFECE7] bg-[#EFECE7] text-[#121212]'
                    : 'border-[#2E2E2E] bg-transparent text-[#A39C8F] hover:border-[#EFECE7] hover:text-[#EFECE7]'
                }`}
              >
                {TRACKING_MODE_LABELS[mode]}
              </button>
            ))}
          </div>
        </div>

        {/* Status */}
        <div>
          <h4 className="text-xs font-semibold text-[#A39C8F] uppercase tracking-widest mb-2">
            Status
          </h4>
          <div className="flex gap-1.5">
            {['active', 'archived'].map((status) => (
              <button
                key={status}
                onClick={() => onStatusChange(status)}
                className={`text-xs btn-trim btn-pad-1 border capitalize uppercase tracking-widest transition-colors ${
                  selectedStatus === status
                    ? 'border-[#EFECE7] bg-[#EFECE7] text-[#121212]'
                    : 'border-[#2E2E2E] bg-transparent text-[#A39C8F] hover:border-[#EFECE7] hover:text-[#EFECE7]'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        {/* Contributed by */}
        <div>
          <h4 className="text-xs font-semibold text-[#A39C8F] uppercase tracking-widest mb-2">
            Contributed by
          </h4>
          <select
            value={selectedContributedBy}
            onChange={(e) => onContributedByChange(e.target.value)}
            className="text-sm border border-[#2E2E2E] bg-[#121212] px-2 py-1 w-full text-[#EFECE7] focus:outline-none focus:border-[#EFECE7]"
          >
            <option value="">Anyone</option>
            {allAccounts.map((account) => (
              <option key={account._id} value={account._id}>
                {account.name}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
