'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useIsDemo } from '@/components/demo/demo-client';
import { DEMO_GITHUB_FEATURES, isDemoRefusal } from '@/lib/demo';
import { DemoNoRepo } from '@/components/demo/DemoRepoLink';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useToast } from '@/hooks/useToast';
import { registerNavGuard } from '@/lib/navigationGuard';
import type { ProjectListItem, SectionClaim } from '@/types/project';
import { computeTodoCompletion } from '@/lib/completion';
import { fileFromQuery, issueFromQuery } from '@/lib/github-links';
import type { ClaimContext } from './MarkdownRenderer';
import Toast from './Toast';
import { EditButton, TodayButton, ArchiveIconButton, DeleteIconButton } from './ProjectActionButtons';
import ThreadList from './ThreadList';
import HeartbeatGraph from './HeartbeatGraph';
import { MarkdownRenderer, DescriptionRenderer } from './MarkdownRenderer';
import TodoSection from './TodoSection';
import ConfirmDialog from './ConfirmDialog';
import { OVERLAY_EXIT_MS } from './ui/Overlay';
import { usePresence, useLinger } from '@/hooks/usePresence';
import Confetti from './Confetti';
import TagScroller from './TagScroller';
import type { ScrollTag } from './TagScroller';
import GitHubBackedBadge from './GitHubBackedBadge';
import RepoTabContent, { type RepoTabData } from './repo/RepoTabContent';
import TabBar from './inbox/TabBar';
import ChangelogSection from './ChangelogSection';
import DisplayText from './DisplayText';
import { TabPanelSkeleton } from './project/ProjectDetailSkeleton';
import {
  CardCompletion,
  CARD_COMPLETION_COUNTS_CLASS,
  CARD_COMPLETION_LABEL_CLASS,
} from './projects/card-pieces';
import {
  PROJECT_TABS,
  PROJECT_TAB_ITEMS,
  parseProjectTab,
  type ProjectTab,
  ProjectHeaderLayout,
  PROJECT_PAGE_CLASS,
  BACK_BUTTON_CLASS,
  BACK_LABEL,
  PROJECT_TITLE_CLASS,
  PROJECT_META_CLASS,
  EDIT_PROJECT_BUTTON_CLASS,
  HEADER_ARCHIVE_BUTTON_CLASS,
  HEADER_DELETE_BUTTON_CLASS,
  FOLLOW_BUTTON_CLASS,
  headerTodayButtonClass,
  HEARTBEAT_PANEL_CLASS,
  DESCRIPTION_RULE_CLASS,
  DESCRIPTION_CLASS,
} from './project/detail-pieces';
// Type-only import (erased from the client bundle — the module itself is Node-only fs).
import type { ChangelogVersion, ChangelogEntry } from '@/jobs/utils/changelog-ingest';

// ── Code-split the click-gated surfaces (perf, 2026-07-02) ──────────────────
// These sit behind a tab activation or a modal-open flag, yet their static
// imports put the whole CodeMirror editor stack (~850 KB raw via ProjectRepoView
// AND InboxPanel's issue forms) + timeline + wizard into the route's first-load
// JS — the measured 1.9s render delay on /projects/[id]'s LCP. next/dynamic
// defers each chunk until the surface is actually shown. TASKS-tab content
// (TodoSection et al.) stays static — it is the default, always-mounted tab.
// Row 10 (v2.0.10): while a tab's code loads, the tab's own skeleton stands in.
const InboxPanel = dynamic(() => import('./inbox/InboxPanel'), {
  loading: () => <TabPanelSkeleton tab="inbox" />,
});
const TimelineView = dynamic(() => import('./timeline/TimelineView'), {
  loading: () => <TabPanelSkeleton tab="timeline" />,
});
// ProjectRepoView is now dynamically imported inside RepoTabContent (which owns
// the deferred repo-structure `use()` + the REPO-tab panels) so the ~850 KB
// CodeMirror stack still loads only when the REPO tab is opened (P1c).
const MigrateRepoWizard = dynamic(() => import('./MigrateRepoWizard'));
const ProjectModal = dynamic(() => import('./ProjectModal'));
const DeleteProjectModal = dynamic(() => import('./DeleteProjectModal'));
const FollowModal = dynamic(() => import('./FollowModal'));

interface ProjectDetailClientProps {
  initialProject: ProjectListItem;
  availableTags: { slug: string; label: string }[];
  currentUserId: string;
  initialWorkingOnToday: string[];
  // NEW:
  initialThreads: Record<string, unknown>[];
  accounts: Array<{ _id: string; name: string; avatarUrl?: string | null; tagColor?: string }>;
  initialActivity?: { date: string; intensity: number }[];  // pre-fetched 90-day activity data
  isFollowing?: boolean;  // whether current user follows this project
  /**
   * v2.1 nav-latency P1c: the DEFERRED v2 repo data (structure + D-18 access +
   * error discriminant), created but NOT awaited by the page Server Component so
   * the shell streams without blocking on the GitHub tree fetch. Null for v1
   * projects. RepoTabContent resolves it via `use()` when the REPO tab opens.
   */
  repoDataPromise?: Promise<RepoTabData> | null;
  /**
   * Phase 17 (Plan 17-05): the current user's GitHub login — drives the INBOX
   * "Assigned to me" filter. Empty string when unknown.
   */
  currentUserLogin?: string;
  /**
   * E-11 P5 (v2.0.6): the project's current changelog version/bucket, derived
   * server-side from the newest `.teamsync/changelog/` bucket (see the page RSC).
   * Null when the project has no git checkout on the host or no changelog buckets
   * yet — the header omits the tag in that case.
   */
  changelogVersion?: ChangelogVersion | null;
  /**
   * v2.0.6 CHANGELOGS tab: all committed `.teamsync/changelog/` buckets for the
   * project, newest-first with markdown content (readAllChangelogs, page RSC).
   * Empty when the project has no local git checkout / no changelog buckets yet.
   */
  changelogs?: ChangelogEntry[];
  /**
   * Whether the current user may delete this project: its creator or a host
   * (lib/project-permissions.ts, decided on the server). The delete control is
   * hidden otherwise; the DELETE route enforces the same rule.
   */
  canDelete?: boolean;
  /** False when the server has no TRACKED_PATHS_ROOT: the form hides Paths (lib/tracked-paths.ts). */
  trackedPathsEnabled?: boolean;
}

const TRACKING_MODE_LABELS: Record<string, string> = {
  auto: 'Auto',
  manual: 'Manual',
  hybrid: 'Hybrid',
};

// The tabs and ?tab= parsing live in project/detail-pieces.tsx (shared with
// the skeleton, v2.0.10); re-exported here for existing imports.
export { PROJECT_TABS, parseProjectTab };
export type { ProjectTab };

// E-09's leaf-only completion metric now lives in `@/lib/completion`
// (`computeTodoCompletion`, imported above) — a single source of truth shared
// with the project CARDS (E-14). The detail-header bar below still derives it
// live from the reactive `liveTodos`, so it updates optimistically in lock-step
// with the TASKS counter. The counting rule (leaf tasks + subtodos only) is
// documented on the shared lib.

function lastActiveLabelFromData(data: { date: string; intensity: number }[]): string | null {
  const activeDays = data.filter((d) => d.intensity > 0);
  if (activeDays.length === 0) return null;
  const lastDate = activeDays[activeDays.length - 1].date;
  const diffMs = Date.now() - new Date(lastDate + 'T00:00:00').getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays === 0) return 'Active today';
  if (diffDays === 1) return 'Last active yesterday';
  return `Last active ${diffDays} days ago`;
}

export default function ProjectDetailClient({
  initialProject,
  availableTags,
  currentUserId,
  initialWorkingOnToday,
  initialThreads,
  accounts,
  initialActivity,
  isFollowing: initialIsFollowing,
  repoDataPromise,
  currentUserLogin,
  changelogVersion,
  changelogs,
  canDelete = false,
  trackedPathsEnabled = true,
}: ProjectDetailClientProps) {
  const [project, setProject] = useState<ProjectListItem>(initialProject);
  const searchParams = useSearchParams();
  const pathname = usePathname();
  // Phase 17 (Plan 17-05): TabBar active tab. OVERVIEW restores the existing v1
  // body content verbatim; REPO/THREADS/INBOX/ACTIVITY swap the body region
  // BELOW the chrome (LM5 augment-not-replace — chrome + TASKS stay mounted).
  //
  // v2.0.4: the active tab is persisted in `?tab=`. Initialize from the param
  // (lazy initializer runs once, on mount) so a refresh / shared deep-link / the
  // REPO tab's own window.location.reload() re-opens the same tab instead of
  // snapping back to TASKS. Invalid/absent param ⇒ 'tasks'.
  const [activeTab, setActiveTab] = useState<ProjectTab>(() =>
    parseProjectTab(searchParams.get('tab')),
  );
  // Phase 20 (Plan 20-03, D-PP-20-05): cross-tab deep-link signal. A TIMELINE
  // row click sets this to the clicked issue number and switches the active tab
  // to INBOX; the value is threaded into InboxPanel's optional
  // `initialSelectedIssue` prop so the shipped InboxItemDetail surface opens
  // for that issue (no duplicate detail view).
  //
  // v2.0.10 (row 8): also the URL's `?tab=inbox&issue=N`, so a link from
  // elsewhere (the cross-project Inbox, a github.com issue link) opens the
  // project's Inbox tab with that issue open; and kept in the URL while an
  // issue is open, so a refresh keeps it.
  const [timelineSelectedIssue, setTimelineSelectedIssue] = useState<number | null>(() =>
    issueFromQuery(searchParams.get('tab'), searchParams.get('issue')),
  );
  // v2.0.10 (row 8): the Repo tab opened at a file: from the URL's
  // `?tab=repo&file=<path>`, or from an issue's context file or backlink. The
  // sequence number lets the same file be asked for again.
  const [repoOpenRequest, setRepoOpenRequest] = useState<{ path: string; seq: number } | null>(() => {
    const file = fileFromQuery(searchParams.get('tab'), searchParams.get('file'));
    return file ? { path: file, seq: 1 } : null;
  });
  // A link on this page to this page (`?tab=…&issue=…` or `&file=…`) changes
  // only the URL: follow it (React's pattern for state that follows a value,
  // adjusted during render). The page's own replaceState writes already match
  // the state, so they change nothing here.
  const urlTab = searchParams.get('tab');
  const urlIssue = searchParams.get('issue');
  const urlFile = searchParams.get('file');
  const urlKey = `${urlTab ?? ''}\u0000${urlIssue ?? ''}\u0000${urlFile ?? ''}`;
  const [followedUrlKey, setFollowedUrlKey] = useState(urlKey);
  if (urlKey !== followedUrlKey) {
    setFollowedUrlKey(urlKey);
    const nextTab = parseProjectTab(urlTab);
    if (nextTab !== activeTab) setActiveTab(nextTab);
    const issue = issueFromQuery(urlTab, urlIssue);
    if (issue !== null && issue !== timelineSelectedIssue) setTimelineSelectedIssue(issue);
    const file = fileFromQuery(urlTab, urlFile);
    if (file !== null && file !== repoOpenRequest?.path) {
      setRepoOpenRequest({ path: file, seq: (repoOpenRequest?.seq ?? 0) + 1 });
    }
  }
  // Demo copy: GitHub is off, so a tab that needs it says so.
  const demo = useIsDemo();
  const [modalOpen, setModalOpen] = useState(false);
  // Two-mode destructive confirm: 'archive' (reversible, PATCH status) vs
  // 'delete' (irreversible, DELETE + cascade). Null = closed (mount-gated).
  const [confirmMode, setConfirmMode] = useState<'archive' | 'delete' | null>(null);
  const [workingOnToday, setWorkingOnToday] = useState<string[]>(initialWorkingOnToday);
  const [followModalOpen, setFollowModalOpen] = useState(false);
  const [isFollowing, setIsFollowing] = useState<boolean>(initialIsFollowing ?? false);
  // D-15 + Plan 10-06 T6: MigrateRepoWizard mount state — opened by clicking the
  // `data-action="migrate-repo"` link in GitHubBackedBadge (event-delegated below).
  const [showWizard, setShowWizard] = useState(false);

  // v1/v2 mode derived from project.github_repos. Mirrors the badge's logic
  // exactly so the REPO tab and the badge render in agreement. The repo-access
  // gate (hasRepoAccess) now lives in RepoTabContent alongside the deferred data.
  const isV2Project = (project.github_repos?.length ?? 0) >= 1;
  // Activity data for HeartbeatGraph — 90 days from SSR fetch
  // TODO: For 1y window support, add a client-side fetch when HeartbeatGraph switches to '1y'
  const [activityData] = useState<{ date: string; intensity: number }[]>(
    initialActivity ?? []
  );
  const [activityLoading] = useState(false);
  const [todosDirty, setTodosDirty] = useState(false);
  const [navWarningOpen, setNavWarningOpen] = useState(false);
  const [sectionClaims, setSectionClaims] = useState<SectionClaim[]>(initialProject.section_claims ?? []);
  const [todosKey, setTodosKey] = useState(0);
  const [pendingNavHref, setPendingNavHref] = useState<string | null>(null);
  const { toasts, showToast, dismiss } = useToast();
  const router = useRouter();

  // Tracks the live todos from TodoSection so cascade unclaim has current subtask IDs,
  // even when subtasks were added in the current session before a save.
  const currentTodosRef = useRef<NonNullable<typeof initialProject.todos>>(initialProject.todos ?? []);

  // E-09: reactive copy of the live todos so the header completion bar updates
  // OPTIMISTICALLY (in lock-step with the TASKS counter) rather than only from the
  // static server prop. Fed by TodoSection's onTodosChange below. TodoSection is
  // always mounted (hidden on other tabs), so this updates regardless of active tab.
  const [liveTodos, setLiveTodos] = useState<NonNullable<typeof initialProject.todos>>(initialProject.todos ?? []);

  // E-14 (v2.0.6): fire the LARGE confetti celebration when the whole project
  // crosses into 100% completion (all leaf tasks done). Anchored on the detail
  // header — the most prominent completion surface. `prevCompletionPercentRef`
  // seeds from the initial todos so a project that loads already-complete does
  // NOT burst on mount; the effect below only fires on the <100 → 100 transition.
  const [projectConfetti, setProjectConfetti] = useState<{ x: number; y: number } | null>(null);
  // The mount-gated modals stay mounted while they fade out (v2.0.10 overlays),
  // and still load their dynamic chunks only when one first opens.
  const wizardPresence = usePresence(showWizard, OVERLAY_EXIT_MS);
  const editPresence = usePresence(modalOpen, OVERLAY_EXIT_MS);
  const deleteMode = useLinger(confirmMode, OVERLAY_EXIT_MS).value;
  const followPresence = usePresence(followModalOpen, OVERLAY_EXIT_MS);
  const completionBarRef = useRef<HTMLDivElement>(null);
  const prevCompletionPercentRef = useRef<number>(
    computeTodoCompletion(initialProject.todos ?? []).percent,
  );

  // D-15 + Plan 10-06 T6: event-delegated click handler for the
  // GitHubBackedBadge "Migrate to GitHub" link. The badge is intentionally
  // presentational (no callback prop) so we hook the `data-action="migrate-repo"`
  // attribute here. Mounted on `document` because the badge can live inside
  // arbitrary tree depths within the header.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const trigger = target.closest('[data-action="migrate-repo"]');
      if (!trigger) return;
      e.preventDefault();
      setShowWizard(true);
    }
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  // Ref keeps the current dirty value accessible inside patched functions
  // without stale-closure issues. Must be updated in sync with the state.
  const todosDirtyRef = useRef(false);
  useEffect(() => {
    todosDirtyRef.current = todosDirty;
  }, [todosDirty]);

  // Set to true when handleNavDiscard handles a back-button discard so the
  // popstate effect cleanup doesn't also call history.go(-1).
  const backNavigatedRef = useRef(false);

  // 0. Module-level guard — caught by AppShell nav links and profile dropdown
  //    before any router.push() is called, avoiding the race where
  //    history.pushState is patched away during component unmount.
  useEffect(() => {
    if (!todosDirty) {
      registerNavGuard(null);
      return;
    }
    registerNavGuard((href: string) => {
      setPendingNavHref(href);
      setNavWarningOpen(true);
    });
    return () => registerNavGuard(null);
  }, [todosDirty]);

  // 1. Refresh / close tab / navigate to external URL
  useEffect(() => {
    if (!todosDirty) return;
    function handler(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = '';
    }
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [todosDirty]);

  // 2. Patch history.pushState — fallback for any navigation not explicitly
  //    guarded by AppShell (e.g. notification drawer links, in-page buttons).
  useEffect(() => {
    if (!todosDirty) return;
    const original = history.pushState.bind(history);

    history.pushState = function (data: unknown, unused: string, url?: string | URL | null) {
      // Extract the destination pathname for comparison
      let destPath: string | null = null;
      try {
        destPath = new URL(String(url ?? ''), window.location.href).pathname;
      } catch { /* invalid URL — let it through */ }

      if (destPath && destPath !== window.location.pathname && todosDirtyRef.current) {
        setPendingNavHref(String(url));
        setNavWarningOpen(true);
        return; // block the navigation
      }
      original(data, unused, url);
    };

    return () => {
      history.pushState = original;
    };
  }, [todosDirty]);

  // 3. Browser back / forward button.
  //    Strategy: push a sentinel history entry with the same URL + Next.js state
  //    when dirty becomes true. Back press then lands on the same URL/state, so
  //    Next.js sees no route change. Our popstate handler shows the dialog and
  //    re-pushes the sentinel so handleNavDiscard can go(-2) past both entries.
  //    stopImmediatePropagation is kept as a belt-and-suspenders measure.
  useEffect(() => {
    if (!todosDirty) return;
    const savedState = history.state;
    const currentHref = window.location.href;
    // Push sentinel so the first back press stays on this page.
    history.pushState(savedState, '', currentHref);
    function handlePopState(e: PopStateEvent) {
      if (!todosDirtyRef.current) return;
      e.stopImmediatePropagation();
      // Re-add sentinel so handleNavDiscard can go(-2) to reach the previous page.
      history.pushState(savedState, '', currentHref);
      setPendingNavHref('__back__');
      setNavWarningOpen(true);
    }
    window.addEventListener('popstate', handlePopState, { capture: true });
    return () => {
      window.removeEventListener('popstate', handlePopState, { capture: true });
      if (!backNavigatedRef.current) {
        // Dirty was cleared by saving (not discarding) — pop the sentinel entry.
        // go(-1) lands on the same URL/state so Next.js treats it as a no-op.
        history.go(-1);
      }
      backNavigatedRef.current = false;
    };
  }, [todosDirty]);

  function handleBackClick() {
    if (todosDirty) {
      setPendingNavHref('/projects');
      setNavWarningOpen(true);
    } else {
      router.push('/projects');
    }
  }

  function handleNavDiscard() {
    setNavWarningOpen(false);
    // Clear both the ref and the module-level guard immediately so the
    // subsequent router.push() isn't caught by either guard mechanism.
    todosDirtyRef.current = false;
    setTodosDirty(false);
    registerNavGuard(null);
    const dest = pendingNavHref;
    setPendingNavHref(null);
    if (dest === '__back__') {
      backNavigatedRef.current = true;
      // Initial sentinel + handler re-push = 2 extra entries; go back 2 to reach the previous page.
      history.go(-2);
    } else if (dest) {
      router.push(dest);
    }
  }

  // v2.0.4: switch tabs AND persist the choice to `?tab=` so a refresh / shared
  // link / the REPO tab's window.location.reload() re-initializes to the same
  // tab instead of snapping back to TASKS. 'tasks' (the default) drops the param
  // so the canonical URL stays clean.
  //
  // Uses window.history.replaceState — NOT router.replace — deliberately: in the
  // App Router router.replace to a new search string is a real navigation that
  // refetches THIS page's RSC (auth + Atlas loads) on every tab click. replaceState
  // updates the address bar shallowly (Next keeps useSearchParams in sync) with no
  // server round-trip and no scroll jump, which is the "shallow, no scroll" intent.
  // It also sidesteps the unsaved-todos nav guard, which patches history.pushState
  // (not replaceState), so a tab switch never trips the discard dialog.
  //
  // v2.0.10 (row 8): `?issue=` belongs to the Inbox tab and `?file=` to the
  // Repo tab, so leaving either drops its value; `with` sets or drops them.
  function handleTabChange(next: ProjectTab, withParams: { issue?: number | null; file?: string | null } = {}) {
    setActiveTab(next);
    const params = new URLSearchParams(searchParams.toString());
    if (next === 'tasks') {
      params.delete('tab');
    } else {
      params.set('tab', next);
    }
    if (next !== 'inbox') params.delete('issue');
    if (next !== 'repo') params.delete('file');
    if (withParams.issue !== undefined) {
      if (withParams.issue === null) params.delete('issue');
      else params.set('issue', String(withParams.issue));
    }
    if (withParams.file !== undefined) {
      if (withParams.file === null) params.delete('file');
      else params.set('file', withParams.file);
    }
    const qs = params.toString();
    window.history.replaceState(null, '', qs ? `${pathname}?${qs}` : pathname);
  }

  // Phase 20 (Plan 20-03, D-PP-20-05): in-app row deep-link. Clicking a
  // TIMELINE row records the issue number and switches to the INBOX tab; the
  // InboxPanel opens that issue's detail via its optional initialSelectedIssue
  // prop (the shipped InboxItemDetail surface — no duplicate detail view).
  function handleTimelineSelect(issueNumber: number) {
    setTimelineSelectedIssue(issueNumber);
    handleTabChange('inbox', { issue: issueNumber });
  }

  // v2.0.10 (row 8): the Inbox tab's open issue, kept in the URL (`?issue=N`).
  function handleSelectedIssueChange(issueNumber: number | null) {
    setTimelineSelectedIssue(issueNumber);
    handleTabChange('inbox', { issue: issueNumber });
  }

  // v2.0.10 (row 8, C2: "Repo tab at that file"): an issue's context file or
  // backlink opens the Repo tab at that file, in place. The issue view has
  // already passed its unsaved-edit guard.
  function handleOpenRepoFile(path: string) {
    setRepoOpenRequest((prev) => ({ path, seq: (prev?.seq ?? 0) + 1 }));
    handleTabChange('repo', { file: path });
  }

  const isToday = workingOnToday.includes(project._id as string);

  const accountsMap = new Map(
    accounts.map((a) => [a._id, { name: a.name, avatarUrl: a.avatarUrl, tagColor: a.tagColor }]),
  );

  // Derive project state from sort_tier (server-computed)
  const projectState: 'new' | 'active' | 'dormant' =
    project.sort_tier === 0 ? 'new' : project.sort_tier === 2 ? 'dormant' : 'active';

  const lastActive = lastActiveLabelFromData(activityData);
  const activityScore7d = project.activity_score ?? 0;

  async function handleTodayToggle() {
    if (!currentUserId) return;
    const newIds = isToday
      ? workingOnToday.filter((id) => id !== project._id)
      : [...workingOnToday, project._id as string];

    setWorkingOnToday(newIds);
    showToast(isToday ? `Removed "${project.title}" from today` : `Added "${project.title}" to today`);

    try {
      const res = await fetch(`/api/accounts/${currentUserId}/today`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_ids: newIds }),
      });
      if (!res.ok) setWorkingOnToday(workingOnToday);
    } catch {
      setWorkingOnToday(workingOnToday);
    }
  }

  async function handleUnfollow() {
    try {
      const res = await fetch(`/api/accounts/${currentUserId}/notifications/preferences`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unfollow_project: project._id }),
      });
      // Only a saved unfollow says so (C4, v2.0.10). The demo copy's refusal
      // shows its own toast; anything else gets ours.
      if (!res.ok) {
        if (!isDemoRefusal(res)) showToast('Could not unfollow. Please try again.');
        return;
      }
      setIsFollowing(false);
      showToast(`Unfollowed ${project.title}`);
    } catch {
      showToast('Could not unfollow. Please try again.');
    }
  }

  async function handleSectionClaim(heading: string) {
    setSectionClaims((prev) => {
      const existing = prev.find((c) => c.heading === heading);
      if (existing) {
        return prev.map((c) =>
          c.heading === heading
            ? { ...c, account_ids: c.account_ids.includes(currentUserId) ? c.account_ids : [...c.account_ids, currentUserId] }
            : c,
        );
      }
      return [...prev, { heading, account_ids: [currentUserId] }];
    });
    await fetch(`/api/projects/${project._id}/section-claims`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ heading, action: 'claim' }),
    });
  }

  async function handleSectionUnclaim(heading: string) {
    // Collect descendant IDs claimed by this user so the tints clear immediately.
    // Use currentTodosRef (kept in sync by TodoSection) so subtasks added in the
    // current session are included even before a save.
    const extraHeadings: string[] = [];
    for (const todo of currentTodosRef.current) {
      if (todo._id === heading) {
        // Unclaiming a top-level task — cascade to its subtasks and child groups
        for (const sub of todo.subtodos) extraHeadings.push(sub._id);
        for (const child of todo.children ?? []) {
          extraHeadings.push(child._id);
          for (const sub of child.subtodos) extraHeadings.push(sub._id);
        }
        break;
      }
      for (const child of todo.children ?? []) {
        if (child._id === heading) {
          // Unclaiming a child group — cascade to its subtasks only
          for (const sub of child.subtodos) extraHeadings.push(sub._id);
          break;
        }
      }
    }

    const before = sectionClaims;
    setSectionClaims((prev) =>
      prev.map((c) =>
        c.heading === heading || extraHeadings.includes(c.heading)
          ? { ...c, account_ids: c.account_ids.filter((id) => id !== currentUserId) }
          : c,
      ),
    );
    const res = await fetch(`/api/projects/${project._id}/section-claims`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ heading, action: 'unclaim', extra_headings: extraHeadings }),
    }).catch(() => null);
    // Refused or unreachable: the claim is still stored, so show it again
    // rather than a tint that comes back on reload.
    if (!res?.ok) setSectionClaims(before);
  }

  async function handleSectionClaimSingle(heading: string) {
    // Replace any existing claimer with the current user
    setSectionClaims((prev) => {
      const existing = prev.find((c) => c.heading === heading);
      if (existing) {
        return prev.map((c) =>
          c.heading === heading ? { ...c, account_ids: [currentUserId] } : c,
        );
      }
      return [...prev, { heading, account_ids: [currentUserId] }];
    });
    await fetch(`/api/projects/${project._id}/section-claims`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ heading, action: 'claim-single' }),
    });
  }

  const claimContext: ClaimContext = {
    currentUserId,
    accounts: accounts.map((a) => ({ _id: a._id, name: a.name, tagColor: a.tagColor, avatarUrl: a.avatarUrl })),
    claims: sectionClaims,
    onClaim: handleSectionClaim,
    onUnclaim: handleSectionUnclaim,
    onClaimSingle: handleSectionClaimSingle,
  };

  const createdAt = new Date(project.created_at).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  // E-09: completion derived from the LIVE todo tree (liveTodos, fed by
  // TodoSection.onTodosChange) so the bar updates optimistically in lock-step with
  // the TASKS counter. Card-level bars are deferred — they need list-payload todo
  // data we are NOT shipping yet (see report). Hidden when no todos (total === 0).
  const todoCompletion = computeTodoCompletion(liveTodos);

  // E-14 (v2.0.6): detect the transition INTO project-100% and fire the large
  // burst once (not on every render). The burst is anchored at the completion
  // bar's center, falling back to the upper viewport when the ref is unset.
  useEffect(() => {
    const prev = prevCompletionPercentRef.current;
    const curr = todoCompletion.percent;
    prevCompletionPercentRef.current = curr;
    if (todoCompletion.total > 0 && prev < 100 && curr === 100) {
      const rect = completionBarRef.current?.getBoundingClientRect();
      setProjectConfetti(
        rect
          ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
          : { x: window.innerWidth / 2, y: window.innerHeight / 3 },
      );
    }
  }, [todoCompletion.percent, todoCompletion.total]);

  return (
    <div className={PROJECT_PAGE_CLASS}>
      {/* Back link — guarded when todos have unsaved changes */}
      <button type="button" onClick={handleBackClick} className={BACK_BUTTON_CLASS} data-skel="project-back">
        {BACK_LABEL}
      </button>

      {/* Header (project/detail-pieces.tsx, shared with the skeleton) */}
      <ProjectHeaderLayout
        title={
          <h1 className={PROJECT_TITLE_CLASS} data-skel="project-title">
            <DisplayText block>{project.title}</DisplayText>
          </h1>
        }
        meta={
          <div className={PROJECT_META_CLASS} data-skel="project-meta">
            <span>{createdAt}</span>
            <span className="text-[#383838]">·</span>
            <span>{project.contributors.length} {project.contributors.length === 1 ? 'contributor' : 'contributors'}</span>
            {/* D-15 + Plan 10-06 T6: v1/v2 badge + Migrate CTA in detail header */}
            <span className="text-[#383838]">·</span>
            <GitHubBackedBadge project={project} size="md" showMigrateCta={true} canUnlink={canDelete} />
            {/* E-11 P5 (v2.0.6): current changelog version/bucket, derived
                server-side from the newest .teamsync/changelog/ bucket. */}
            {changelogVersion && (
              <>
                <span className="text-[#383838]">·</span>
                <span
                  className="tabular-nums"
                  title={
                    changelogVersion.kind === 'version'
                      ? 'Current changelog version'
                      : 'Current changelog bucket'
                  }
                >
                  {changelogVersion.bucket}
                </span>
              </>
            )}
          </div>
        }
        tags={
          <TagScroller
            tags={[
              { slug: '__status__', label: project.status, bright: true },
              { slug: '__tracking__', label: TRACKING_MODE_LABELS[project.tracking_mode] ?? project.tracking_mode, bright: true },
              ...[...project.tags].sort((a, b) => a.label.localeCompare(b.label)) as ScrollTag[],
            ]}
            className="mt-2"
          />
        }
        // Archive and Delete are separate icon actions so the user picks the
        // semantics up front — archive is reversible (soft), delete is
        // permanent (cascade). Each opens the confirm modal in its own mode.
        buttons={
          <>
            <EditButton
              onClick={() => setModalOpen(true)}
              label="Edit Project"
              className={EDIT_PROJECT_BUTTON_CLASS}
            />
            <ArchiveIconButton
              onClick={() => setConfirmMode('archive')}
              iconSize={16}
              className={HEADER_ARCHIVE_BUTTON_CLASS}
            />
            {canDelete && (
              <DeleteIconButton
                onClick={() => setConfirmMode('delete')}
                iconSize={16}
                className={HEADER_DELETE_BUTTON_CLASS}
              />
            )}
          </>
        }
        follow={
          <button
            aria-label={isFollowing ? 'Unfollow project' : 'Follow project'}
            onClick={isFollowing ? handleUnfollow : () => setFollowModalOpen(true)}
            className={FOLLOW_BUTTON_CLASS}
            style={
              isFollowing
                ? { color: '#EFECE7', borderColor: '#383838', backgroundColor: '#2E2E2E' }
                : { color: '#A39C8F', borderColor: '#2E2E2E', backgroundColor: 'transparent' }
            }
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill={isFollowing ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
            </svg>
            <span>{isFollowing ? 'Following' : 'Follow'}</span>
          </button>
        }
        today={
          currentUserId && (
            <TodayButton
              onClick={handleTodayToggle}
              isToday={isToday}
              className={headerTodayButtonClass(isToday)}
            />
          )
        }
        completion={
          // E-09: compact completion progress bar (detail header only). Renders
          // only when the project has completable todos.
          todoCompletion.total > 0 && (
            <div
              ref={completionBarRef}
              className="mt-3"
              role="progressbar"
              aria-valuenow={todoCompletion.percent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Project completion: ${todoCompletion.percent}%`}
              data-skel="project-completion"
            >
              <CardCompletion
                label={<span className={CARD_COMPLETION_LABEL_CLASS}>Completion</span>}
                counts={
                  <span className={CARD_COMPLETION_COUNTS_CLASS}>
                    {todoCompletion.completed}/{todoCompletion.total} · {todoCompletion.percent}%
                  </span>
                }
                bar={
                  // E-14: neutral fill until complete; turns green only at 100%
                  // (reuses the TodoSection mini-bar token bg-[#A39C8F]/50).
                  <div
                    className={`h-full transition-[width] duration-300 ${
                      todoCompletion.percent === 100 ? 'bg-[#4ade80]' : 'bg-[#A39C8F]/50'
                    }`}
                    style={{ width: `${todoCompletion.percent}%` }}
                  />
                }
              />
            </div>
          )
        }
        description={
          project.description && (
            <>
              <hr className={DESCRIPTION_RULE_CLASS} />
              <DescriptionRenderer text={project.description} className={DESCRIPTION_CLASS} />
            </>
          )
        }
      />

      {/* Activity heartbeat — always-visible section (formerly the ACTIVITY
          tab). Placed here, below the header/description and ABOVE the TabBar,
          so the heatmap shows regardless of the active tab. Preserves the
          activityLoading skeleton handling from the former tab branch. */}
      <div className={HEARTBEAT_PANEL_CLASS} data-skel="project-heartbeat">
        {activityLoading ? (
          <div className="w-full animate-pulse bg-[#2E2E2E]" style={{ height: 120 }} />
        ) : (
          <HeartbeatGraph
            activity={activityData}
            projectState={projectState}
            lastActiveLabel={lastActive}
            activityScore7d={activityScore7d}
          />
        )}
      </div>

      {/* Phase 17 (Plan 17-05) — LM5 augment-not-replace: the TabBar organizes
          the swappable body sections. The chrome ABOVE (back breadcrumb,
          header, EDIT/DELETE/FOLLOW/TODAY, contributor count, description, and
          the always-visible ACTIVITY heartbeat) and the TASKS section BELOW
          (TodoSection — kept mounted so its unsaved-changes nav guard is never
          torn down on a tab switch) are untouched. The TabBar swaps only the
          body region that previously inlined project body / repo / threads.
          OVERVIEW restores the exact v1 default body (project_body + metadata)
          so first paint is a zero-regression match. */}

      <div className="mb-6" data-skel="project-tabs">
        <TabBar
          tabs={PROJECT_TAB_ITEMS}
          value={activeTab}
          onChange={(v) => handleTabChange(v as ProjectTab)}
        >
          {(active) => {
            // TASKS panel content is rendered OUTSIDE this render-prop (below the
            // TabBar) so TodoSection stays mounted across tab switches — see the
            // Bug #16 note there. When TASKS is active the render-prop is empty.
            if (active === 'tasks') return null;
            if (active === 'changelogs') {
              return <ChangelogSection changelogs={changelogs ?? []} />;
            }
            if (active === 'overview') {
              // v1 default body — project_body markdown + metadata/paths block.
              return (
                <div>
                  {project.project_body && (
                    <div className="mb-6 prose prose-sm prose-invert max-w-none text-[#A39C8F]">
                      <MarkdownRenderer body={project.project_body} collapsible />
                    </div>
                  )}
                  {/* Metadata */}
                  <div className="bg-[#232323] border border-[#2E2E2E] divide-y divide-[#2E2E2E]">
                    {/* Paths */}
                    {project.paths.length > 0 && (
                      <div className="flex items-start gap-4 px-4 py-3">
                        <span className="text-sm text-[#A39C8F] flex-shrink-0">Paths</span>
                        <div className="flex flex-col gap-1">
                          {project.paths.map((p, i) => (
                            <code
                              key={i}
                              className="text-xs text-[#A39C8F] bg-[#121212] px-2 py-0.5 font-mono border border-[#2E2E2E] break-all"
                            >
                              {p.path}
                            </code>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            }

            if (active === 'repo') {
              // v1 projects show the enable-repo hint. v2 projects mount
              // RepoTabContent, which resolves the DEFERRED repo data via `use()`
              // and renders the error panels / no-access panel / ProjectRepoView.
              // Wrapped in <Suspense> so a cold structure fetch shows a pending
              // state here (P1c) instead of the former blocking server await.
              if (!isV2Project) {
                return (
                  <div
                    style={{ color: '#A39C8F' }}
                    className="text-xs uppercase tracking-widest py-8"
                  >
                    {demo
                      ? <DemoNoRepo feature={DEMO_GITHUB_FEATURES.repo} />
                      : 'Link a GitHub repo to enable Repo'}
                  </div>
                );
              }
              // repoDataPromise is non-null for v2 projects (built by the page
              // Server Component); guard defensively for the type-narrow.
              if (!repoDataPromise) return null;
              return (
                <Suspense fallback={<TabPanelSkeleton tab="repo" />}>
                  <RepoTabContent
                    dataPromise={repoDataPromise}
                    project={project}
                    onShowToast={showToast}
                    openRequest={repoOpenRequest}
                  />
                </Suspense>
              );
            }

            if (active === 'threads') {
              return (
                <ThreadList
                  initialThreads={initialThreads}
                  projectId={project._id as string}
                  accountsMap={accountsMap}
                  currentUserId={currentUserId}
                  onToastError={(msg) => showToast(msg)}
                  onShowToast={(msg) => showToast(msg)}
                />
              );
            }

            if (active === 'inbox') {
              if (
                !isV2Project ||
                !project.github_repos ||
                !project.github_repos[0]
              ) {
                return (
                  <div
                    style={{ color: '#A39C8F' }}
                    className="text-xs uppercase tracking-widest py-8"
                  >
                    {demo
                      ? <DemoNoRepo feature={DEMO_GITHUB_FEATURES.inbox} />
                      : 'Link a GitHub repo to enable Inbox'}
                  </div>
                );
              }
              return (
                <InboxPanel
                  project_id={project._id as string}
                  owner={project.github_repos[0].owner}
                  name={project.github_repos[0].name}
                  default_branch={project.github_repos[0].default_branch}
                  // P1b: no SSR seed — useInboxIssues fetches on mount when
                  // `initial` is undefined (a truthy empty seed would make the
                  // hook skip that first fetch and render empty forever).
                  initial={undefined}
                  current_user_login={currentUserLogin ?? ''}
                  // Phase 20 (Plan 20-03, D-PP-20-05): when a TIMELINE row deep-
                  // linked here, seed the panel's selected issue so its detail
                  // surface opens. Null in the normal (non-deep-linked) case.
                  initialSelectedIssue={timelineSelectedIssue ?? undefined}
                  onSelectedIssueChange={handleSelectedIssueChange}
                  onOpenRepoFile={handleOpenRepoFile}
                />
              );
            }

            if (active === 'timeline') {
              // Phase 20 (Plan 20-03) — LM5 additive TIMELINE tab. Mirrors the
              // INBOX branch's v2/non-v2 split: v2 (linked-repo) projects mount
              // TimelineView; v1 projects show the same graceful empty state as
              // the INBOX/REPO tabs.
              if (
                !isV2Project ||
                !project.github_repos ||
                !project.github_repos[0]
              ) {
                return (
                  <div
                    style={{ color: '#A39C8F' }}
                    className="text-xs uppercase tracking-widest py-8"
                  >
                    {demo
                      ? <DemoNoRepo feature={DEMO_GITHUB_FEATURES.timeline} />
                      : 'Link a GitHub repo to enable Timeline'}
                  </div>
                );
              }
              return (
                <TimelineView
                  project_id={project._id as string}
                  owner={project.github_repos[0].owner}
                  name={project.github_repos[0].name}
                  // P1b: no SSR seed — useTimelineItems fetches (with
                  // &include=frontmatter) on mount when `initial` is undefined.
                  // A truthy empty seed would make the hook skip that first fetch.
                  initial={undefined}
                  current_user_login={currentUserLogin ?? ''}
                  onSelectIssue={handleTimelineSelect}
                />
              );
            }

            return null;
          }}
        </TabBar>

        {/*
          F4: TASKS panel. TodoSection now lives INSIDE the tab column (the panel
          region, under the TASKS tab) instead of orphaned below the TabBar. It is
          rendered OUTSIDE the TabBar render-prop and ALWAYS mounted — only its
          visibility toggles with the active tab. Keeping it mounted preserves its
          unsaved-changes nav guard (beforeunload + pushState patch + popstate
          sentinel) and in-progress edits across tab switches: a tab switch is
          local state, not navigation, so an in-tab unmount would silently drop
          unsaved task edits (Bug #16 P0). `hidden` = display:none, so it stays
          mounted while another tab is showing.
        */}
        <div className={activeTab === 'tasks' ? '' : 'hidden'}>
          <TodoSection
            key={todosKey}
            projectId={project._id as string}
            initialTodos={project.todos ?? []}
            onDirtyChange={setTodosDirty}
            onShowToast={showToast}
            onTodosChange={(todos) => { currentTodosRef.current = todos; setLiveTodos(todos); }}
            claimContext={claimContext}
          />
        </div>
      </div>

      {/* D-15 + Plan 10-06 T6: MigrateRepoWizard mount — only meaningful for v1 projects */}
      {wizardPresence.mounted && (
        <MigrateRepoWizard
          isOpen={showWizard}
          project={{
            _id: project._id as string,
            title: project.title,
            description: project.description ?? '',
          }}
          onClose={() => setShowWizard(false)}
          onSuccess={() => {
            setShowWizard(false);
            // Server-side re-render is the source of truth for the new
            // github_repos + classification fields; reload picks them up.
            window.location.reload();
          }}
        />
      )}

      {/* Mount-gated (not just isOpen-gated) so the dynamic chunks above only
          load when a modal actually opens; each gate stays open while its
          modal fades out. */}
      {editPresence.mounted && (
        <ProjectModal
          isOpen={modalOpen}
          mode="edit"
          project={project}
          availableTags={availableTags}
          trackedPathsEnabled={trackedPathsEnabled}
          onTodosImported={(todos) => {
            setProject((prev) => ({ ...prev, todos }));
            setTodosKey((k) => k + 1);
          }}
          onSuccess={(updated) => {
            setProject({ ...updated, tags: [...updated.tags].sort((a, b) => a.label.localeCompare(b.label)) });
            setModalOpen(false);
          }}
          onClose={() => setModalOpen(false)}
        />
      )}

      {deleteMode !== null && (
        <DeleteProjectModal
          isOpen={confirmMode !== null}
          mode={deleteMode}
          project={project}
          accounts={[]}
          onSuccess={() => {
            window.location.href = '/projects';
          }}
          onClose={() => setConfirmMode(null)}
        />
      )}

      {/* FollowModal */}
      {followPresence.mounted && (
        <FollowModal
          open={followModalOpen}
          projectId={project._id as string}
          projectName={project.title}
          accountId={currentUserId}
          defaultNotifyOn={{
            thread_reply: true,
            thread_mention: true,
            auto_thread_created: true,
            manual_thread_created: true,
            project_added: true,
            project_removed: true,
            digest: true,
          }}
          onClose={() => setFollowModalOpen(false)}
          onSuccess={() => {
            setIsFollowing(true);
            showToast(`Following ${project.title}`);
          }}
        />
      )}

      {/* Unsaved todos nav guard */}
      <ConfirmDialog
        isOpen={navWarningOpen}
        title="Unsaved Changes"
        message="Your task changes haven't been saved yet. Press Save Progress in the Tasks section to keep them — navigation is locked until you save or discard."
        confirmLabel="Discard Changes"
        cancelLabel="Keep Editing"
        destructive
        onConfirm={handleNavDiscard}
        onCancel={() => { setNavWarningOpen(false); setPendingNavHref(null); }}
      />

      {/* E-14 (v2.0.6): project-completion celebration — the large 55-particle
          variant (matches TodoSection's section-complete burst). */}
      {projectConfetti && (
        <Confetti
          x={projectConfetti.x}
          y={projectConfetti.y}
          onDone={() => setProjectConfetti(null)}
          count={55}
          spread={2.2}
          particleSize={1.6}
          duration={1600}
          particleDuration={1400}
        />
      )}

      <Toast toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
