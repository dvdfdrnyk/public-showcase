"use client";

import { useState } from "react";
import type { ProjectListItem, AccountListItem } from "@/types/project";
import Sparkline from "./Sparkline";
import Avatar from "./Avatar";
import { EditButton, TodayButton, ArchiveIconButton, RestoreIconButton, DeleteIconButton, ActionBar } from "./ProjectActionButtons";
import FollowModal from "./FollowModal";
import { usePresence } from "@/hooks/usePresence";
import { OVERLAY_EXIT_MS } from "./ui/Overlay";
import GitHubBackedBadge from "./GitHubBackedBadge";
// Perf (v2.0.7): one-line card blurbs render via the dependency-free
// LightDescription instead of DescriptionRenderer — the latter is a named export
// of MarkdownRenderer.tsx and importing it pulled the full ~315 KB remark/rehype
// pipeline onto the /projects first-load JS. LightDescription covers the same
// subset (bold/italic/strike/code/links-as-text/line breaks) with zero deps, so
// the heavy pipeline stays lazy to threads/overview/repo.
import LightDescription from "./LightDescription";
import {
  ProjectCardLayout,
  CardBadges,
  CardCompletion,
  PinGlyph,
  FollowGlyph,
  CARD_TITLE_CLASS,
  CARD_DESCRIPTION_CLASS,
  CARD_TAGS_ROW_CLASS,
  CARD_TAG_CLASS,
  CARD_COMPLETION_LABEL_CLASS,
  CARD_COMPLETION_COUNTS_CLASS,
  CARD_ICON_BUTTON_CLASS,
  MODE_BADGE_CLASS,
  TRACKING_MODE_LABELS,
  TRACKING_MODE_CLASSES,
  TRACKING_MODE_FALLBACK_CLASS,
} from "./projects/card-pieces";
import { isDemoRefusal } from "@/lib/demo";

interface ProjectCardProps {
  // E-14: both the /projects SSR list AND the 30s poll (/api/projects) attach
  // the leaf-only completion rollup (`completion`) to each item server-side, so
  // the card renders its bar straight from `project.completion` — the list
  // payload no longer ships the full `todos` tree (lean-payload follow-up).
  project: ProjectListItem;
  accounts?: AccountListItem[];
  currentUserId?: string;
  activityData?: number[];         // sparkline_data from ProjectListItem
  activityWindow?: '7d' | '90d' | '1y'; // from global toggle
  isPinned?: boolean;              // from user's pinned_projects
  isWorkingOnToday?: boolean;      // computed by parent from working_on_today
  isFollowing?: boolean;           // whether current user follows this project
  onPinToggle?: (projectId: string, newPinState: boolean) => void; // parent callback
  onFollowChange?: () => void;     // refetch after follow/unfollow
  /**
   * Shows a message in the page's app toast (C4, v2.0.10): the follow and
   * unfollow toasts. The card has no toast of its own; the page renders it.
   */
  onShowToast?: (message: string) => void;
  onEdit?: () => void;
  onTodayToggle?: () => void;
  onArchive?: () => void; // opens the two-mode confirm in 'archive' (reversible) mode
  onRestore?: () => void; // an archived project: back to the active list
  onDelete?: () => void; // opens the two-mode confirm in 'delete' (permanent) mode
  onTagClick?: (slug: string) => void; // click a tag chip to filter the list (instead of navigating)
  /** Its place in the list: the `data-skel` keys it shares with the Projects skeleton (row 10). */
  skelIndex?: number;
}

export default function ProjectCard({
  project,
  accounts = [],
  currentUserId,
  activityData,
  isPinned,
  isWorkingOnToday,
  isFollowing,
  onPinToggle,
  onFollowChange,
  onShowToast,
  onEdit,
  onTodayToggle,
  onArchive,
  onRestore,
  onDelete,
  onTagClick,
  skelIndex,
}: Readonly<ProjectCardProps>) {
  const [localPinned, setLocalPinned] = useState<boolean>(isPinned ?? false);
  const [followModalOpen, setFollowModalOpen] = useState(false);
  // Kept mounted while it fades out (v2.0.10 overlays).
  const followPresence = usePresence(followModalOpen, OVERLAY_EXIT_MS);

  const activeWorkers = accounts.filter((a) =>
    a.working_on_today.includes(project._id),
  );

  const isToday =
    !!currentUserId &&
    accounts
      .find((a) => a._id === currentUserId)
      ?.working_on_today.includes(project._id);

  // Derive project state from sort_tier (server-computed)
  const projectState: 'new' | 'active' | 'dormant' =
    project.sort_tier === 0 ? 'new' : project.sort_tier === 2 ? 'dormant' : 'active';

  // Row 7: the NEW and TODAY badges ease only once one has changed after the
  // card first drew (a TODAY toggle, a refresh). The state the page loads
  // with shows settled, so no card moves on load. React's pattern for state
  // that follows a value, adjusted during render.
  const badgeKey = `${projectState === 'new'}|${!!isWorkingOnToday}`;
  const [seenBadgeKey, setSeenBadgeKey] = useState(badgeKey);
  const [badgesArmed, setBadgesArmed] = useState(false);
  if (badgeKey !== seenBadgeKey) {
    setSeenBadgeKey(badgeKey);
    setBadgesArmed(true);
  }

  // E-14: leaf-only completion for the card bar, attached server-side by BOTH
  // the SSR list and the 30s poll. No client fallback needed — the list payload
  // is lean (no `todos`). Undefined only in the defensive edge where an item
  // reaches the card without the server rollup; the guard below hides the bar.
  const completion = project.completion;

  async function handlePinToggle(e: React.MouseEvent) {
    e.preventDefault(); // prevent Link navigation
    if (!currentUserId) return;
    const newPinState = !localPinned;
    setLocalPinned(newPinState);
    onPinToggle?.(project._id as string, newPinState);
    try {
      const method = newPinState ? 'POST' : 'DELETE';
      const res = await fetch(`/api/accounts/${currentUserId}/pins/${project._id}`, {
        method,
      });
      if (!res.ok) {
        setLocalPinned(!newPinState); // revert
        onPinToggle?.(project._id as string, !newPinState);
      }
    } catch {
      setLocalPinned(!newPinState); // revert
      onPinToggle?.(project._id as string, !newPinState);
    }
  }

  async function handleUnfollow() {
    if (!currentUserId) return;
    try {
      const res = await fetch(`/api/accounts/${currentUserId}/notifications/preferences`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unfollow_project: project._id }),
      });
      // Only a saved unfollow says so (C4). The demo copy's refusal shows its
      // own toast; anything else gets ours.
      if (!res.ok) {
        if (!isDemoRefusal(res)) onShowToast?.('Could not unfollow. Please try again.');
        return;
      }
      onShowToast?.(`Unfollowed ${project.title}`);
      onFollowChange?.();
    } catch {
      onShowToast?.('Could not unfollow. Please try again.');
    }
  }

  return (
    <ProjectCardLayout
      today={!!isWorkingOnToday}
      // v2.0.4 slug URLs — prefer the human-readable slug, fall back to _id
      // for un-backfilled docs (both resolve server-side).
      href={`/projects/${project.slug ?? project._id}`}
      skel={skelIndex === undefined ? undefined : `card-${skelIndex}`}
      title={
        <h3 className={CARD_TITLE_CLASS} data-skel={skelIndex === undefined ? undefined : `card-${skelIndex}-title`}>
          {project.title}
        </h3>
      }
      badges={<CardBadges isNew={projectState === 'new'} isToday={!!isWorkingOnToday} animate={badgesArmed} />}
      description={
        // Two lines reserved on every card, with or without a description (V4).
        <LightDescription
          text={project.description ?? ""}
          className={CARD_DESCRIPTION_CLASS}
          testId="card-description"
          skel={skelIndex === undefined ? undefined : `card-${skelIndex}-description`}
        />
      }
      tags={
        // Click a chip to filter the list (not navigate) when a handler is wired.
        project.tags.length > 0 && (
          <div className={CARD_TAGS_ROW_CLASS}>
            {project.tags.map((tag) =>
              onTagClick ? (
                <button
                  key={tag.slug}
                  type="button"
                  aria-label={`Filter by tag ${tag.label}`}
                  onClick={(e) => {
                    e.preventDefault(); // don't follow the card Link
                    e.stopPropagation();
                    onTagClick(tag.slug);
                  }}
                  className={`${CARD_TAG_CLASS} hover:text-[#EFECE7] hover:border-[#EFECE7]/60 cursor-pointer transition-colors`}
                >
                  {tag.label}
                </button>
              ) : (
                <span key={tag.slug} className={`${CARD_TAG_CLASS} select-none`}>
                  {tag.label}
                </span>
              ),
            )}
          </div>
        )
      }
      completion={
        // E-14: compact leaf-only completion bar — mirrors the detail-header
        // bar (E-09). Renders only when the project has completable tasks;
        // sits just above the pinned-to-bottom row via the sibling's mt-auto.
        completion && completion.total > 0 && (
          <div
            role="progressbar"
            aria-valuenow={completion.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Project completion: ${completion.percent}%`}
          >
            <CardCompletion
              label={<span className={CARD_COMPLETION_LABEL_CLASS}>Completion</span>}
              counts={
                <span className={CARD_COMPLETION_COUNTS_CLASS}>
                  {completion.completed}/{completion.total} · {completion.percent}%
                </span>
              }
              bar={
                // E-14: neutral fill until complete; turns green only at 100%
                // (reuses the TodoSection mini-bar token bg-[#A39C8F]/50).
                <div
                  className={`h-full transition-[width] duration-300 ${
                    completion.percent === 100 ? 'bg-[#4ade80]' : 'bg-[#A39C8F]/50'
                  }`}
                  style={{ width: `${completion.percent}%` }}
                />
              }
            />
          </div>
        )
      }
      workers={
        activeWorkers.length > 0 ? (
          activeWorkers.map((worker) => (
            <Avatar
              key={worker._id}
              name={worker.name}
              avatarUrl={worker.avatar_url}
              tagColor={worker.tag_color}
              size="sm"
            />
          ))
        ) : (
          <span className="text-xs text-[#A39C8F]">0 active</span>
        )
      }
      mode={
        <>
          <span
            className={`${MODE_BADGE_CLASS} ${
              TRACKING_MODE_CLASSES[project.tracking_mode] ?? TRACKING_MODE_FALLBACK_CLASS
            }`}
          >
            {TRACKING_MODE_LABELS[project.tracking_mode] ?? project.tracking_mode}
          </span>
          {/* D-06 + D-15: v1/v2 badge adjacent to tracking-mode badge; no CTA on cards (detail page only) */}
          <GitHubBackedBadge project={project} size="sm" />
        </>
      }
      activity={
        <>
          <Sparkline
            data={activityData ?? []}
            empty={projectState === 'new' || (activityData ?? []).every(v => v === 0)}
            activityScore={project.activity_score}
          />
          {projectState === 'dormant' && (
            <p className="text-xs text-[#A39C8F]">Last active &gt; 7 days ago</p>
          )}
        </>
      }
      actions={
        <ActionBar>
          {/* Pin button */}
          {currentUserId && (
            <button
              aria-label={localPinned ? "Unpin project" : "Pin project"}
              onClick={handlePinToggle}
              className={`${CARD_ICON_BUTTON_CLASS} text-[#A39C8F] hover:text-[#EFECE7] transition-colors`}
            >
              <PinGlyph filled={localPinned} />
            </button>
          )}
          {/* Follow/unfollow button */}
          {currentUserId && (
            <button
              aria-label={isFollowing ? 'Unfollow project' : 'Follow project'}
              onClick={isFollowing ? handleUnfollow : () => setFollowModalOpen(true)}
              className={`${CARD_ICON_BUTTON_CLASS} transition-colors`}
              style={{ color: isFollowing ? '#EFECE7' : '#A39C8F' }}
            >
              <FollowGlyph filled={!!isFollowing} />
            </button>
          )}
          {onEdit && <EditButton onClick={onEdit} />}
          {onTodayToggle && <TodayButton onClick={onTodayToggle} isToday={!!isToday} />}
          {project.status === "archived" && onRestore ? (
            <RestoreIconButton onClick={onRestore} />
          ) : (
            onArchive && <ArchiveIconButton onClick={onArchive} />
          )}
          {onDelete && <DeleteIconButton onClick={onDelete} />}
        </ActionBar>
      }
      after={
        // FollowModal, kept mounted while it fades out (v2.0.10 overlays)
        followPresence.mounted && currentUserId ? (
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
            // FollowModal calls this only once the follow is saved (res.ok).
            onShowToast?.(`Following ${project.title}`);
            onFollowChange?.();
          }}
        />
      ) : null
      }
    />
  );
}
