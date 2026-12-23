// Reusable activity-feed wrapper extracted from the finalized Dashboard
// Recent Activity layout. Renders the section title + filter pills on a
// single header row, an optional search input below, then the supplied
// activity groups split into a "featured" card (emphasis === "high",
// e.g. Pending) and a "main" card (everything else) with a 12px gap
// between so the visual hierarchy reads at a glance.
//
// The consumer owns data filtering / search-matching — they build the
// final ActivityGroup[] and pass it via `groups`. ActivityFeed only
// owns presentation (header, filter chrome, optional search chrome,
// the two-card split, and the empty state).
import type { ReactNode } from "react";
import { Search } from "@/components/Search";
import { StandardActivityList, type ActivityGroup } from "@/components/ui/StandardActivityList";

export interface ActivityFilterOption<T extends string = string> {
  key: T;
  label: string;
}

interface ActivityFeedProps<T extends string = string> {
  title: string;
  filters: readonly ActivityFilterOption<T>[];
  activeFilter: T;
  onFilterChange: (f: T) => void;
  groups: ActivityGroup[];
  /** When true, render a search input between the header and the list. */
  search?: boolean;
  searchValue?: string;
  onSearchChange?: (v: string) => void;
  searchPlaceholder?: string;
  emptyMessage?: ReactNode;
}

export function ActivityFeed<T extends string = string>({
  title,
  filters,
  activeFilter,
  onFilterChange,
  groups,
  search = false,
  searchValue = "",
  onSearchChange,
  searchPlaceholder = "Search transactions...",
  emptyMessage = "No recent activity.",
}: ActivityFeedProps<T>) {
  const featuredGroups = groups.filter(g => g.emphasis === "high");
  const mainGroups = groups.filter(g => g.emphasis !== "high");
  const isEmpty = featuredGroups.length === 0 && mainGroups.length === 0;

  return (
    <div>
      {/* Title + filter pills share one flex container that wraps:
          - When the filter pills fit alongside the title, justify-between
            pulls them to the right edge (Dashboard's ALL/CARD/INVEST).
          - When the pills overflow ("LIMIT CHANGES"), they wrap to the
            next line; justify-between on a single-item flex line
            collapses to a left-aligned start, so the wrapped pills sit
            flush-left under the title (Card's filter set). */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-3 mb-4">
        <h2 className="font-section text-xs">{title}</h2>
        <div className="flex items-center gap-1">
          {filters.map(f => (
            <button
              key={f.key}
              onClick={() => onFilterChange(f.key)}
              className={`font-ui uppercase tracking-[0.15em] px-2.5 py-1 text-xs font-medium rounded-none transition-colors ${
                activeFilter === f.key
                  ? "bg-charcoal text-foreground"
                  : "text-stone hover:text-foreground"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Optional search — sits between the header row and the list. */}
      {search && (
        <div className="relative mb-4">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-stone"
          />
          <input
            type="text"
            placeholder={searchPlaceholder}
            value={searchValue}
            onChange={e => onSearchChange?.(e.target.value)}
            className="w-full bg-charcoal border border-ash rounded pl-10 pr-4 py-2.5 text-sm placeholder:text-stone focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
      )}

      {isEmpty ? (
        <StandardActivityList groups={[]} empty={emptyMessage} />
      ) : (
        <>
          {featuredGroups.length > 0 && (
            <div className="mb-3">
              <StandardActivityList groups={featuredGroups} />
            </div>
          )}
          {mainGroups.length > 0 && (
            <StandardActivityList groups={mainGroups} />
          )}
        </>
      )}
    </div>
  );
}
