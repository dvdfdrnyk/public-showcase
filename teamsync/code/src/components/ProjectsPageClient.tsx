"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useToast } from "@/hooks/useToast";
import { isDemoRefusal } from "@/lib/demo";
import type { ProjectListItem, AccountListItem } from "@/types/project";
import ProjectCard from "./ProjectCard";
import ProjectRow from "./ProjectRow";
import FilterPanel from "./FilterPanel";
import Reveal from "./ui/Reveal";
import { useLayoutTransition } from "@/hooks/useLayoutTransition";
import ActiveFilters from "./ActiveFilters";
import ProjectModal from "./ProjectModal";
import DeleteProjectModal from "./DeleteProjectModal";
import Toast from "./Toast";
import { setViewPreference } from "@/lib/actions/view-preference";
import { computeTodoCompletion } from "@/lib/completion";
import { canDeleteProject } from "@/lib/project-permissions";
import { TEXT } from "@/lib/limits";
import { PROJECT_NOT_RESTORED } from "./error-text";
import { setDocumentViewMode } from "@/lib/head-scripts";
import {
  ProjectsHeader,
  ProjectsSortRow,
  ProjectsTableHead,
  PROJECTS_PAGE_CLASS,
  PROJECTS_GRID_CLASS,
  PROJECTS_LIST_CLASS,
  PROJECTS_SEARCH_WRAP_CLASS,
  PROJECTS_SEARCH_INPUT_CLASS,
  PROJECTS_SEARCH_PLACEHOLDER,
  PROJECTS_TABLE_WRAP_CLASS,
  PROJECTS_TABLE_CLASS,
  PROJECTS_TBODY_CLASS,
} from "./projects/ProjectsChrome";

/** The Restore outcome. Approved by David (text pass group 10). */
const RESTORE_TEXT = {
  done: "Project restored.",
  failed: PROJECT_NOT_RESTORED,
} as const;

type ViewMode = "grid" | "table" | "list";

/** Below Tailwind's md breakpoint (768px): the phone layout. */
const PHONE_QUERY = "(max-width: 767.98px)";

interface AllTag {
  _id: string;
  label: string;
}

interface ProjectsPageClientProps {
  initialProjects: ProjectListItem[];
  availableTags: AllTag[];
  accounts: AccountListItem[];
  currentUserId: string;
  /** A host may delete any project; everyone else only the ones they created. */
  currentUserIsHost?: boolean;
  editProjectId?: string;
  initialViewMode: ViewMode;
  followedProjectIds?: string[];
  /** False when the server has no TRACKED_PATHS_ROOT: the form hides Paths (lib/tracked-paths.ts). */
  trackedPathsEnabled?: boolean;
}

const POLL_INTERVAL_MS = 30_000;

function applyClientSort(
  projects: ProjectListItem[],
  workingOnToday: string[],
  pinnedProjects: string[],
  sortMode: 'activity' | 'alphabetical',
): ProjectListItem[] {
  if (sortMode === 'alphabetical') {
    return [...projects].sort((a, b) => a.title.localeCompare(b.title));
  }
  // Activity mode: tier sort
  return [...projects].sort((a, b) => {
    const tierA = workingOnToday.includes(a._id) ? 0
      : pinnedProjects.includes(a._id) ? 1
      : (a.activity_score ?? 0) > 0 ? 2 : 3;
    const tierB = workingOnToday.includes(b._id) ? 0
      : pinnedProjects.includes(b._id) ? 1
      : (b.activity_score ?? 0) > 0 ? 2 : 3;
    if (tierA !== tierB) return tierA - tierB;
    if (tierA === 2) {
      if ((b.activity_score ?? 0) !== (a.activity_score ?? 0))
        return (b.activity_score ?? 0) - (a.activity_score ?? 0);
    }
    return a.title.localeCompare(b.title);
  });
}

export default function ProjectsPageClient({
  initialProjects,
  availableTags,
  accounts: initialAccounts,
  currentUserId,
  currentUserIsHost = false,
  editProjectId,
  initialViewMode,
  followedProjectIds = [],
  trackedPathsEnabled = true,
}: Readonly<ProjectsPageClientProps>) {
  const router = useRouter();
  // The delete control shows only where the DELETE route would allow it.
  const deleteHandler = (project: ProjectListItem) =>
    canDeleteProject({ _id: currentUserId, role: currentUserIsHost ? 'host' : 'member' }, project.created_by)
      ? () => handleOpenDeleteModal(project, "delete")
      : undefined;
  const [projects, setProjects] = useState<ProjectListItem[]>(initialProjects);
  const [accounts, setAccounts] = useState<AccountListItem[]>(initialAccounts);
  const [followedIds, setFollowedIds] = useState<string[]>(followedProjectIds);
  const [tags, setTags] = useState<AllTag[]>(availableTags);

  // Activity window + sort state
  const [activityWindow, setActivityWindow] = useState<'7d' | '90d' | '1y'>('7d');
  const [sortMode, setSortMode] = useState<'activity' | 'alphabetical'>('activity');
  const [pinnedProjects, setPinnedProjects] = useState<string[]>([]);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "edit">("create");
  const [editingProject, setEditingProject] = useState<
    ProjectListItem | undefined
  >(undefined);

  // Destructive confirm modal state (two-mode: reversible archive vs
  // permanent delete — the card/row icon pair picks the mode up front)
  const [deleteModalProject, setDeleteModalProject] = useState<
    ProjectListItem | undefined
  >(undefined);
  const [deleteModalMode, setDeleteModalMode] = useState<"archive" | "delete">("delete");
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);

  // View + filter state
  const [viewMode, setViewMode] = useState<ViewMode>(initialViewMode);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterTags, setFilterTags] = useState<string[]>([]);
  const [tagMatchMode, setTagMatchMode] = useState<"any" | "all">("any");
  const [filterMode, setFilterMode] = useState("");
  const [filterStatus, setFilterStatus] = useState("active");
  // The list holds active projects; archived ones load when that filter is on.
  const [archivedProjects, setArchivedProjects] = useState<ProjectListItem[] | null>(null);
  const [filterContributedBy, setFilterContributedBy] = useState("");
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);
  // B2: the sort and Today reorder move over 200 ms, gentle in-out (instant under reduced motion).
  const layoutTransition = useLayoutTransition();

  const wrapperRef = useRef<HTMLDivElement>(null);
  const { toasts, showToast, dismiss } = useToast();

  // Open edit modal on mount if editProjectId is set
  useEffect(() => {
    if (editProjectId) {
      const project = initialProjects.find((p) => p._id === editProjectId);
      if (project) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- open the edit modal once on mount when a deep-link editProjectId is present; genuine effect
        setEditingProject(project);
        setModalMode("edit");
        setModalOpen(true);
      }
    }
  }, []); // run once on mount

  // Initialize pinnedProjects from accounts on mount
  useEffect(() => {
    const currentUser = accounts.find(a => a._id === currentUserId);
    if (currentUser?.pinned_projects) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- initialize pinned projects from the accounts prop (prop sync); genuine effect
      setPinnedProjects(currentUser.pinned_projects);
    }
  }, [accounts, currentUserId]);

  // Click-outside to collapse filter panel
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target as Node)
      ) {
        setIsFilterPanelOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Polling: refresh projects every 30s to pick up teammate today changes.
  // Hidden-tab ticks are skipped — each poll is 2 authenticated requests, and a
  // backgrounded tab was refreshing rosters nobody was looking at.
  useEffect(() => {
    if (!POLL_INTERVAL_MS) return;
    const interval = setInterval(async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const [projRes, acctRes] = await Promise.all([
          fetch("/api/projects"),
          fetch("/api/accounts"),
        ]);
        if (projRes.ok) {
          const data = await projRes.json();
          setProjects(data.projects ?? []);
        }
        if (acctRes.ok) {
          const data = await acctRes.json();
          setAccounts(data.accounts ?? []);
        }
      } catch {
        // silent fail — keep existing data
      }
    }, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, []);

  // E-02: after a client-side nav, /projects may be served from the Router Cache
  // (next.config staleTimes.dynamic=30s) with a STALE `initialViewMode` — one that
  // predates a toggle made earlier this session (e.g. change to Table, open a
  // project, click the logo Home). Reconcile from the client-readable cookie on
  // mount so the latest choice always wins. Runs once; React no-ops when the value
  // is unchanged (the refresh path, where SSR already read the cookie).
  useEffect(() => {
    const m = document.cookie.match(/(?:^|;\s*)project-view-mode=(grid|table|list)/);
    if (m) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- client-only cookie read (no SSR/render access); reconciles a cached-RSC navigation
      setViewMode(m[1] as ViewMode);
      setDocumentViewMode(m[1] as ViewMode);
    }
  }, []);

  // Below md the grid and the list are one single-column card view (David,
  // 2026-12-20): the selector shows List and Table only, List lit for either.
  // Tapping List there keeps the saved choice: it does nothing while cards
  // already show, and from the table it brings back the last card view, so a
  // wide screen still shows the view the user picked.
  const lastCardModeRef = useRef<ViewMode>(initialViewMode === "table" ? "grid" : initialViewMode);
  useEffect(() => {
    if (viewMode !== "table") lastCardModeRef.current = viewMode;
  }, [viewMode]);
  function handleListClick() {
    const phone = typeof window.matchMedia === "function" && window.matchMedia(PHONE_QUERY).matches;
    if (!phone) return handleViewModeChange("list");
    if (viewMode !== "table") return;
    handleViewModeChange(lastCardModeRef.current);
  }

  function handleViewModeChange(mode: ViewMode) {
    setViewMode(mode);
    // Fast first-paint hint (read by the SSR page on the next render).
    document.cookie = `project-view-mode=${mode}; path=/; max-age=31536000; SameSite=Lax`;
    // The skeleton draws the same view on the next visit (row 10; lib/head-scripts.ts).
    setDocumentViewMode(mode);
    // E-02: durably persist to the account (survives a cleared cookie, another
    // device, and the client Router Cache). Fire-and-forget — the cookie already
    // covers the immediate render, so a failed persist is a silent no-op.
    void setViewPreference(mode);
  }

  useEffect(() => {
    if (filterStatus !== "archived") return;
    let cancelled = false;
    fetch("/api/projects?status=archived")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setArchivedProjects(data.projects ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [filterStatus]);

  /** An archived project back to the active list. */
  async function handleRestore(project: ProjectListItem) {
    try {
      const res = await fetch(`/api/projects/${project._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "active" }),
      });
      if (!res.ok) {
        // The demo copy's refusal shows its own toast; anything else gets ours.
        if (!isDemoRefusal(res)) showToast(RESTORE_TEXT.failed);
        return;
      }
      setArchivedProjects((prev) => prev?.filter((p) => p._id !== project._id) ?? prev);
      showToast(RESTORE_TEXT.done);
      const list = await fetch("/api/projects");
      if (list.ok) setProjects((await list.json()).projects ?? []);
    } catch {
      showToast(RESTORE_TEXT.failed);
    }
  }

  function handleOpenCreateModal() {
    setEditingProject(undefined);
    setModalMode("create");
    setModalOpen(true);
  }

  function handleOpenEditModal(project: ProjectListItem) {
    setEditingProject(project);
    setModalMode("edit");
    setModalOpen(true);
  }

  function handleOpenDeleteModal(project: ProjectListItem, mode: "archive" | "delete") {
    setDeleteModalProject(project);
    setDeleteModalMode(mode);
    setDeleteModalOpen(true);
  }

  function handleDeleteSuccess(projectId: string) {
    setProjects((prev) => prev.filter((p) => p._id !== projectId));
    setDeleteModalOpen(false);
    setDeleteModalProject(undefined);
  }

  async function handleFollowChange() {
    try {
      const res = await fetch('/api/auth/me');
      if (res.ok) {
        const data = await res.json();
        const ids: string[] = (data?.user?.followed_projects ?? []).map(
          (fp: { project_id: string }) => fp.project_id.toString(),
        );
        setFollowedIds(ids);
      }
    } catch {
      // silent — follow state will be stale until next navigation
    }
  }

  function handleTagCreated(tag: { slug: string; label: string }) {
    setTags((prev) => {
      if (prev.some((t) => t._id === tag.slug)) return prev;
      return [...prev, { _id: tag.slug, label: tag.label }];
    });
  }

  function handleModalSuccess(updated: ProjectListItem) {
    // Merge any newly created tags into the local tag list
    setTags((prev) => {
      const existingSlugs = new Set(prev.map((t) => t._id));
      const newTags = updated.tags
        .filter((t) => !existingSlugs.has(t.slug))
        .map((t) => ({ _id: t.slug, label: t.label }));
      return newTags.length > 0 ? [...prev, ...newTags] : prev;
    });

    // E-14 lean-payload follow-up: the card bar reads `project.completion` with
    // no todos fallback, so any item spliced into the list state must carry the
    // rollup. The create/edit API responses return the full doc (incl. `todos`),
    // so recompute the counts here — the item then matches the server-attached
    // shape the SSR list + poll provide.
    const completion = computeTodoCompletion(updated.todos);

    if (modalMode === "create") {
      setProjects((prev) => [{ ...updated, completion, sort_tier: 0, activity_score: 0, sparkline_data: [] }, ...prev]);
    } else {
      // Edit or archive
      if (updated.status === "archived") {
        // Remove from active list
        setProjects((prev) => prev.filter((p) => p._id !== updated._id));
      } else {
        setProjects((prev) =>
          prev.map((p) =>
            p._id === updated._id
              ? {
                  ...updated,
                  completion,
                  tags: [...updated.tags].sort((a, b) =>
                    a.label.localeCompare(b.label),
                  ),
                }
              : p,
          ),
        );
      }
    }
  }

  // Today toggle: check if current user has project in working_on_today, toggle it
  async function handleTodayToggle(projectId: string) {
    const me = accounts.find((a) => a._id === currentUserId);
    if (!me) return;

    const isActive = me.working_on_today.includes(projectId);
    const newIds = isActive
      ? me.working_on_today.filter((id) => id !== projectId)
      : [...me.working_on_today, projectId];

    const projectTitle =
      projects.find((p) => p._id === projectId)?.title ?? "Project";
    showToast(
      isActive
        ? `Removed "${projectTitle}" from today`
        : `Added "${projectTitle}" to today`,
    );

    // Optimistic update
    setAccounts((prev) =>
      prev.map((a) =>
        a._id === currentUserId ? { ...a, working_on_today: newIds } : a,
      ),
    );

    try {
      const res = await fetch(`/api/accounts/${currentUserId}/today`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ project_ids: newIds }),
      });
      if (!res.ok) {
        // Revert on failure
        setAccounts((prev) =>
          prev.map((a) =>
            a._id === currentUserId
              ? { ...a, working_on_today: me.working_on_today }
              : a,
          ),
        );
      }
    } catch {
      // Revert on network error
      setAccounts((prev) =>
        prev.map((a) =>
          a._id === currentUserId
            ? { ...a, working_on_today: me.working_on_today }
            : a,
        ),
      );
    }
  }

  // Client-side filter logic
  const filterSource = filterStatus === "archived" ? (archivedProjects ?? []) : projects;
  const filteredProjects = filterSource.filter((p) => {
    if (p.status !== filterStatus) return false;
    if (
      searchQuery &&
      !p.title.toLowerCase().includes(searchQuery.toLowerCase())
    ) {
      return false;
    }
    if (
      filterTags.length > 0 &&
      !(tagMatchMode === "all"
        ? filterTags.every((slug) => p.tags.some((t) => t.slug === slug))
        : filterTags.some((slug) => p.tags.some((t) => t.slug === slug)))
    ) {
      return false;
    }
    if (filterMode && p.tracking_mode !== filterMode) return false;
    if (filterContributedBy && !p.contributors.includes(filterContributedBy)) {
      return false;
    }
    return true;
  });

  // Derive current user's working_on_today for sort tier calculations
  const currentUser = accounts.find(a => a._id === currentUserId);
  const workingOnToday = currentUser?.working_on_today ?? [];

  // Apply client-side tier sort to filtered projects
  // TODO: When activityWindow changes to '90d' or '1y', sparkline_data from the initial
  // fetch (7 days) will be stale. For this first implementation, the 7-day sparkline_data
  // is shown for all windows. The window toggle controls HeartbeatGraph on the detail page
  // which fetches its own data. Sparkline window-specific fetching is a future improvement.
  const sortedProjects = useMemo(
    () => applyClientSort(filteredProjects, workingOnToday, pinnedProjects, sortMode),
    [filteredProjects, workingOnToday, pinnedProjects, sortMode],
  );

  const projectTagObjects = filterTags.map((slug) => {
    const found = tags.find((t) => t._id === slug);
    return found ? { slug, label: found.label } : { slug, label: slug };
  });

  const tagsForPanel = tags.map((t) => ({ slug: t._id, label: t.label }));

  // Tags formatted for ProjectModal (uses slug/label format)
  const tagsForModal = tags.map((t) => ({ slug: t._id, label: t.label }));

  const handleClearFilters = () => {
    setFilterTags([]);
    setTagMatchMode("any");
    setFilterMode("");
    setFilterStatus("active");
    setFilterContributedBy("");
    setSearchQuery("");
  };

  const handleTagToggle = (slug: string) => {
    setFilterTags((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug],
    );
  };

  const isEmpty = projects.length === 0;
  const noResults = !isEmpty && filteredProjects.length === 0;

  return (
    <div className={PROJECTS_PAGE_CLASS}>
      {/* Page header: the title, New Project and the view selector
          (projects/ProjectsChrome.tsx, shared with the skeleton). */}
      <ProjectsHeader
        viewMode={viewMode}
        onNewProject={handleOpenCreateModal}
        onGrid={() => handleViewModeChange("grid")}
        onTable={() => handleViewModeChange("table")}
        onList={handleListClick}
      />

      {/* Search + Filter panel wrapper */}
      <div ref={wrapperRef} className={PROJECTS_SEARCH_WRAP_CLASS} data-skel="projects-search">
        <input
          type="text"
          placeholder={PROJECTS_SEARCH_PLACEHOLDER}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onFocus={() => setIsFilterPanelOpen(true)}
          maxLength={TEXT.search}
          className={PROJECTS_SEARCH_INPUT_CLASS}
        />

        {/* 5a: the filter panel fades and reveals downward, 100 ms. */}
        <Reveal
          open={isFilterPanelOpen}
          data-testid="filter-panel"
          className="absolute top-full left-0 right-0 mt-1 z-40"
        >
          <FilterPanel
            allTags={tagsForPanel}
            selectedTags={filterTags}
            onTagToggle={handleTagToggle}
            selectedMode={filterMode}
            onModeChange={setFilterMode}
            selectedStatus={filterStatus}
            onStatusChange={setFilterStatus}
            allAccounts={accounts}
            selectedContributedBy={filterContributedBy}
            onContributedByChange={setFilterContributedBy}
            tagMatchMode={tagMatchMode}
            onTagMatchModeChange={setTagMatchMode}
          />
        </Reveal>
      </div>

      {/* Active filter chips */}
      <ActiveFilters
        searchQuery={searchQuery}
        selectedTags={projectTagObjects}
        selectedMode={filterMode}
        selectedStatus={filterStatus}
        onRemoveSearch={() => setSearchQuery("")}
        onRemoveTag={(slug) =>
          setFilterTags((prev) => prev.filter((s) => s !== slug))
        }
        onRemoveMode={() => setFilterMode("")}
        onRemoveStatus={() => setFilterStatus("active")}
        onClearAll={handleClearFilters}
        tagMatchMode={tagMatchMode}
      />

      {/* Sort selector + Window toggle */}
      {!isEmpty && (
        <ProjectsSortRow
          sortMode={sortMode}
          activityWindow={activityWindow}
          onSort={setSortMode}
          onWindow={setActivityWindow}
        />
      )}

      {/* Empty state: no projects at all */}
      {isEmpty && (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <p className="text-[#A39C8F] text-sm mb-3">
            No projects yet. Create your first one.
          </p>
          <button
            onClick={handleOpenCreateModal}
            className="border border-[#EFECE7] bg-[#232323] text-[#EFECE7] btn-trim btn-pad-2 text-xs uppercase tracking-widest hover:bg-[#EFECE7] hover:text-[#121212] transition-colors font-medium"
          >
            New Project
          </button>
        </div>
      )}

      {/* Empty state: filters returned no results */}
      {noResults && (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <p className="text-[#A39C8F] text-sm mb-3">
            No projects match your search.
          </p>
          <button
            onClick={handleClearFilters}
            className="border border-[#2E2E2E] bg-transparent text-[#A39C8F] btn-trim btn-pad-2 text-xs uppercase tracking-widest hover:border-[#EFECE7] hover:text-[#EFECE7] transition-colors font-medium"
          >
            Clear filters
          </button>
        </div>
      )}

      {/* Project list */}
      {!isEmpty && !noResults && (
        <>
          {viewMode === "table" ? (
            // Below md each row is a compact block (ProjectRow): the name on its
            // own full-width line, then the mode and who is active, then the
            // actions; the tags and the activity column are left out.
            <div className={PROJECTS_TABLE_WRAP_CLASS} data-skel="projects-table">
              <table className={PROJECTS_TABLE_CLASS}>
                <ProjectsTableHead />
                <motion.tbody layout transition={layoutTransition} className={PROJECTS_TBODY_CLASS}>
                  {sortedProjects.map((project, index) => (
                    <ProjectRow
                      key={project._id}
                      skelIndex={index}
                      project={project}
                      accounts={accounts}
                      currentUserId={currentUserId}
                      onEdit={() => handleOpenEditModal(project)}
                      onTodayToggle={() => handleTodayToggle(project._id)}
                      onArchive={() => handleOpenDeleteModal(project, "archive")}
                    onRestore={() => void handleRestore(project)}
                      onDelete={deleteHandler(project)}
                    />
                  ))}
                </motion.tbody>
              </table>
            </div>
          ) : viewMode === "grid" ? (
            // Below md: one column with the list's spacing, so the grid and the
            // list are the same card view there.
            <div className={PROJECTS_GRID_CLASS} data-testid="project-cards">
              {sortedProjects.map((project, index) => (
                <motion.div
                  key={`grid-${project._id}`}
                  layout
                  layoutId={`grid-${project._id}`}
                  transition={layoutTransition}
                  className="h-full"
                >
                  <ProjectCard
                    project={project}
                    accounts={accounts}
                    currentUserId={currentUserId}
                    activityData={project.sparkline_data ?? []}
                    activityWindow={activityWindow}
                    isPinned={pinnedProjects.includes(project._id as string)}
                    isWorkingOnToday={workingOnToday.includes(project._id as string)}
                    isFollowing={followedIds.includes(project._id as string)}
                    onPinToggle={(projectId, newPinState) => {
                      setPinnedProjects(prev =>
                        newPinState ? [...prev, projectId] : prev.filter(id => id !== projectId)
                      );
                    }}
                    onFollowChange={handleFollowChange}
                    onShowToast={showToast}
                    onTagClick={handleTagToggle}
                    onEdit={() => handleOpenEditModal(project)}
                    onTodayToggle={() => handleTodayToggle(project._id)}
                    onArchive={() => handleOpenDeleteModal(project, "archive")}
                    onRestore={() => void handleRestore(project)}
                    onDelete={deleteHandler(project)}
                    skelIndex={index}
                  />
                </motion.div>
              ))}
            </div>
          ) : (
            <div className={PROJECTS_LIST_CLASS} data-testid="project-cards">
              {sortedProjects.map((project, index) => (
                <motion.div
                  key={`list-${project._id}`}
                  layout
                  layoutId={`list-${project._id}`}
                  transition={layoutTransition}
                >
                  <ProjectCard
                    project={project}
                    accounts={accounts}
                    currentUserId={currentUserId}
                    activityData={project.sparkline_data ?? []}
                    activityWindow={activityWindow}
                    isPinned={pinnedProjects.includes(project._id as string)}
                    isWorkingOnToday={workingOnToday.includes(project._id as string)}
                    isFollowing={followedIds.includes(project._id as string)}
                    onPinToggle={(projectId, newPinState) => {
                      setPinnedProjects(prev =>
                        newPinState ? [...prev, projectId] : prev.filter(id => id !== projectId)
                      );
                    }}
                    onFollowChange={handleFollowChange}
                    onShowToast={showToast}
                    onTagClick={handleTagToggle}
                    onEdit={() => handleOpenEditModal(project)}
                    onTodayToggle={() => handleTodayToggle(project._id)}
                    onArchive={() => handleOpenDeleteModal(project, "archive")}
                    onRestore={() => void handleRestore(project)}
                    onDelete={deleteHandler(project)}
                    skelIndex={index}
                  />
                </motion.div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Project Modal */}
      <ProjectModal
        isOpen={modalOpen}
        mode={modalMode}
        project={editingProject}
        availableTags={tagsForModal}
        trackedPathsEnabled={trackedPathsEnabled}
        onSuccess={handleModalSuccess}
        onClose={() => {
          setModalOpen(false);
          router.replace("/projects");
        }}
        onTagCreated={handleTagCreated}
      />

      {/* Archive/Delete confirm modal (two-mode) */}
      <DeleteProjectModal
        isOpen={deleteModalOpen}
        mode={deleteModalMode}
        project={deleteModalProject}
        accounts={accounts}
        onSuccess={handleDeleteSuccess}
        onClose={() => {
          setDeleteModalOpen(false);
          setDeleteModalProject(undefined);
        }}
      />

      <Toast toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
