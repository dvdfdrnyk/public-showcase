"use client";

import { useState, useMemo, useId } from "react";
import { TEXT } from "@/lib/limits";
import Reveal from "./ui/Reveal";
import ThreadCard from "./ThreadCard";
import ThreadModal from "./ThreadModal";

interface AccountInfo {
  name: string;
  avatarUrl?: string | null;
  tagColor?: string;
}

interface ThreadListProps {
  initialThreads: Record<string, unknown>[];
  projectId: string;
  accountsMap: Map<string, AccountInfo>;
  currentUserId: string;
  onToastError: (message: string) => void;
  onShowToast?: (message: string) => void;
}

type FilterType = "all" | "auto" | "manual";
type FilterPinned = "all" | "pinned" | "unpinned";
type SortBy = "pinned" | "newest" | "oldest" | "replies" | "alpha";

export default function ThreadList({
  initialThreads,
  projectId,
  accountsMap,
  currentUserId,
  onToastError,
  onShowToast,
}: Readonly<ThreadListProps>) {
  const [threads, setThreads] =
    useState<Record<string, unknown>[]>(initialThreads);
  const [modalOpen, setModalOpen] = useState(false);
  const [collapseAllToken, setCollapseAllToken] = useState(0);
  const searchBarId = useId();

  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState<FilterType>("all");
  const [filterPinned, setFilterPinned] = useState<FilterPinned>("all");
  const [sortBy, setSortBy] = useState<SortBy>("pinned");
  const [showFilters, setShowFilters] = useState(false);

  function handleThreadCreated(newThread: Record<string, unknown>) {
    setThreads((prev) => [newThread, ...prev]);
    setModalOpen(false);
  }

  function handleThreadUpdated(updatedThread: Record<string, unknown>) {
    setThreads((prev) =>
      prev.map((t) =>
        (t._id as string) === (updatedThread._id as string) ? updatedThread : t,
      ),
    );
  }

  function handleThreadDeleted(threadId: string) {
    setThreads((prev) => prev.filter((t) => (t._id as string) !== threadId));
  }

  const displayedThreads = useMemo(() => {
    let result = [...threads];

    // Search — synopsis and body
    const q = search.trim().toLowerCase();
    if (q) {
      result = result.filter((t) => {
        const synopsis = ((t.synopsis as string) ?? "").toLowerCase();
        const body = ((t.body as string) ?? "").toLowerCase();
        return synopsis.includes(q) || body.includes(q);
      });
    }

    // Type filter
    if (filterType !== "all") {
      result = result.filter((t) => {
        const origin = (t.authorship as { origin: string } | null)?.origin;
        return origin === filterType;
      });
    }

    // Pinned filter
    if (filterPinned === "pinned") result = result.filter((t) => t.is_pinned);
    if (filterPinned === "unpinned") result = result.filter((t) => !t.is_pinned);

    // Sort
    result.sort((a, b) => {
      switch (sortBy) {
        case "pinned":
          if (a.is_pinned && !b.is_pinned) return -1;
          if (!a.is_pinned && b.is_pinned) return 1;
          return (
            new Date(b.updated_at as string).getTime() -
            new Date(a.updated_at as string).getTime()
          );
        case "newest":
          return (
            new Date(b.updated_at as string).getTime() -
            new Date(a.updated_at as string).getTime()
          );
        case "oldest":
          return (
            new Date(a.updated_at as string).getTime() -
            new Date(b.updated_at as string).getTime()
          );
        case "replies":
          return (
            ((b.replies as unknown[]) ?? []).length -
            ((a.replies as unknown[]) ?? []).length
          );
        case "alpha":
          return ((a.synopsis as string) ?? "").localeCompare(
            (b.synopsis as string) ?? "",
          );
        default:
          return 0;
      }
    });

    return result;
  }, [threads, search, filterType, filterPinned, sortBy]);

  const hasActiveFilters =
    search.trim() !== "" || filterType !== "all" || filterPinned !== "all";

  function clearFilters() {
    setSearch("");
    setFilterType("all");
    setFilterPinned("all");
  }

  const showCollapseAll = displayedThreads.length > 0;

  return (
    <div className="mt-6">
      {/* Section header */}
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-xs uppercase tracking-widest text-[#A39C8F]">
          Threads
        </h2>
        <div className="flex items-center gap-2">
          {threads.length > 0 && (
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-label="Toggle search and filters"
              aria-expanded={showFilters}
              aria-controls={searchBarId}
              className={`relative border py-1.5 px-2.5 transition-colors${
                showFilters
                  ? " bg-[#EFECE7] text-[#121212] border-[#EFECE7]"
                  : " text-[#A39C8F] border-[#2E2E2E] hover:border-[#EFECE7] hover:text-[#EFECE7]"
              }`}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                <circle cx="5" cy="5" r="3.5" />
                <path d="M8 8l2.5 2.5" />
              </svg>
              {hasActiveFilters && !showFilters && (
                <span className="absolute -top-1 -right-1 w-1.5 h-1.5 rounded-full bg-[#EFECE7]" />
              )}
            </button>
          )}
          {showCollapseAll && (
            <button
              type="button"
              onClick={() => setCollapseAllToken((n) => n + 1)}
              className="text-[#A39C8F] border border-[#2E2E2E] hover:border-[#EFECE7] hover:text-[#EFECE7] text-xs uppercase tracking-widest btn-trim btn-pad-1.5 transition-colors"
            >
              Collapse All
            </button>
          )}
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="text-[#A39C8F] border border-[#2E2E2E] hover:border-[#EFECE7] hover:text-[#EFECE7] text-xs uppercase tracking-widest btn-trim btn-pad-1.5 transition-colors"
          >
            New Thread
          </button>
        </div>
      </div>

      {/* Search & filter bar (5a): fades and reveals downward over 100 ms,
          CSS ease-in-out, and its height opens over the same 100 ms so the
          list below doesn't jump. Kept mounted (inert while closed). */}
      {threads.length > 0 && (
        <Reveal
          open={showFilters}
          keepMounted
          inFlow
          id={searchBarId}
          data-testid="thread-search"
        >
        <div className="flex flex-wrap items-center gap-2 mb-3 pt-px">
          {/* Search */}
          <div className="relative flex-1 min-w-[160px]">
            <svg
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#A39C8F] pointer-events-none"
              width="11"
              height="11"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            >
              <circle cx="5" cy="5" r="3.5" />
              <path d="M8 8l2.5 2.5" />
            </svg>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              maxLength={TEXT.search}
              placeholder="Search threads..."
              className="w-full bg-[#121212] border border-[#2E2E2E] text-[#EFECE7] text-xs pl-7 pr-6 py-1.5 placeholder:text-[#A39C8F] focus:outline-none focus:border-[#EFECE7] transition-colors"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#A39C8F] hover:text-[#EFECE7] transition-colors leading-none"
              >
                ×
              </button>
            )}
          </div>

          {/* Type filter pills */}
          <div className="flex">
            {(["all", "auto", "manual"] as FilterType[]).map((v, i) => (
              <button
                key={v}
                type="button"
                onClick={() => setFilterType(v)}
                className={`text-xs uppercase tracking-widest btn-trim btn-pad-1.5 border transition-colors${i > 0 ? " -ml-px" : ""}${
                  filterType === v
                    ? " bg-[#EFECE7] text-[#121212] border-[#EFECE7] z-10 relative"
                    : " text-[#A39C8F] border-[#2E2E2E] hover:border-[#EFECE7] hover:text-[#EFECE7]"
                }`}
              >
                {v === "all" ? "All" : v === "auto" ? "Auto" : "Manual"}
              </button>
            ))}
          </div>

          {/* Pinned filter pills */}
          <div className="flex">
            {(["all", "pinned", "unpinned"] as FilterPinned[]).map((v, i) => (
              <button
                key={v}
                type="button"
                onClick={() => setFilterPinned(v)}
                className={`text-xs uppercase tracking-widest btn-trim btn-pad-1.5 border transition-colors${i > 0 ? " -ml-px" : ""}${
                  filterPinned === v
                    ? " bg-[#EFECE7] text-[#121212] border-[#EFECE7] z-10 relative"
                    : " text-[#A39C8F] border-[#2E2E2E] hover:border-[#EFECE7] hover:text-[#EFECE7]"
                }`}
              >
                {v === "all" ? "All" : v === "pinned" ? "Pinned" : "Unpinned"}
              </button>
            ))}
          </div>

          {/* Sort */}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortBy)}
            className="bg-[#121212] border border-[#2E2E2E] text-[#A39C8F] text-xs uppercase tracking-widest px-2.5 py-1.5 focus:outline-none focus:border-[#EFECE7] transition-colors cursor-pointer"
          >
            <option value="pinned">Pinned First</option>
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="replies">Most Replies</option>
            <option value="alpha">A → Z</option>
          </select>
        </div>
        </Reveal>
      )}

      {/* Thread list / empty states */}
      {threads.length === 0 ? (
        <div className="border border-[#2E2E2E] bg-[#232323] px-6 py-10 text-center">
          <p className="text-sm text-[#A39C8F] mb-4">
            No threads yet. Create the first one.
          </p>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="bg-[#EFECE7] text-[#121212] border border-[#EFECE7] hover:bg-transparent hover:text-[#EFECE7] text-xs uppercase tracking-widest btn-trim btn-pad-2 transition-colors"
          >
            New Thread
          </button>
        </div>
      ) : displayedThreads.length === 0 ? (
        <div className="border border-[#2E2E2E] bg-[#232323] px-6 py-8 text-center">
          <p className="text-sm text-[#A39C8F] mb-3">
            No threads match your filters.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-[#A39C8F] border border-[#2E2E2E] hover:border-[#EFECE7] hover:text-[#EFECE7] text-xs uppercase tracking-widest btn-trim btn-pad-1.5 transition-colors"
            >
              Clear Filters
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-px">
          {displayedThreads.map((thread) => (
            <ThreadCard
              key={thread._id as string}
              thread={
                thread as unknown as Parameters<typeof ThreadCard>[0]["thread"]
              }
              accountsMap={accountsMap}
              currentUserId={currentUserId}
              onThreadUpdated={handleThreadUpdated}
              onToastError={onToastError}
              onDelete={handleThreadDeleted}
              collapseAllToken={collapseAllToken}
            />
          ))}
        </div>
      )}

      <ThreadModal
        isOpen={modalOpen}
        projectId={projectId}
        onSuccess={handleThreadCreated}
        onClose={() => setModalOpen(false)}
        onShowToast={onShowToast}
      />
    </div>
  );
}
