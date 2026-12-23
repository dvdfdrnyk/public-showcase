"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useLayoutTransition } from "@/hooks/useLayoutTransition";
import Link from "next/link";
import type { ProjectListItem, AccountListItem } from "@/types/project";
import Sparkline from "./Sparkline";
import Avatar from "./Avatar";
import { EditButton, TodayButton, ArchiveIconButton, RestoreIconButton, DeleteIconButton } from "./ProjectActionButtons";
import GitHubBackedBadge from "./GitHubBackedBadge";
import TagScroller from "./TagScroller";
import {
  ROW_CLASS,
  ROW_TITLE_CELL_CLASS,
  ROW_TITLE_LINK_CLASS,
  ROW_TAGS_CELL_CLASS,
  ROW_MODE_CELL_CLASS,
  ROW_MODE_INNER_CLASS,
  ROW_MODE_LABEL_CLASS,
  ROW_ACTIVITY_CELL_CLASS,
  ROW_ACTIVE_CELL_CLASS,
  ROW_ACTIONS_CELL_CLASS,
  ROW_ACTION_SLOT_CLASS,
  ROW_TEXT_BUTTON_CLASS,
  ROW_ICON_BUTTON_CLASS,
  ROW_DELETE_BUTTON_CLASS,
  TRACKING_MODE_LABELS,
  rowTodayButtonClass,
} from "./projects/card-pieces";

interface ProjectRowProps {
  project: ProjectListItem;
  accounts?: AccountListItem[];
  currentUserId?: string;
  onEdit?: () => void;
  onTodayToggle?: () => void;
  onArchive?: () => void; // opens the two-mode confirm in 'archive' (reversible) mode
  onRestore?: () => void; // an archived project: back to the active list
  onDelete?: () => void; // opens the two-mode confirm in 'delete' (permanent) mode
  /** Its place in the table: the `data-skel` key it shares with the Projects skeleton (row 10). */
  skelIndex?: number;
}

// E-04 (v2.0.7 rework): ONE persistent element per active-worker slot that morphs
// between an inactive "dash" (the placeholder line) and an active avatar circle,
// driven by `active`. Because the element never mounts/unmounts on the common
// 0<->1 "today" toggle, marking / un-marking plays a smooth clip-path morph in
// BOTH directions in place — the line opens into the profile, or closes back to a
// line — with no AnimatePresence / popLayout (whose absolutely-positioned exit
// sent the avatar to the viewport origin). `lastWorker` retains the avatar through
// the close morph after the worker leaves activeWorkers so it fades out in place
// instead of unmounting mid-animation. Retention uses the adjust-state-during-
// render pattern (not a ref read during render, which react-hooks/refs forbids,
// nor a setState-in-effect, which react-hooks also forbids).
function WorkerIndicator({
  active,
  worker,
  reduceMotion,
}: Readonly<{
  active: boolean;
  worker?: AccountListItem;
  reduceMotion: boolean | null;
}>) {
  const [retained, setRetained] = useState<AccountListItem | undefined>(worker);
  // Remember the last DISTINCT worker (by id) so the avatar fades out in place on
  // deactivate instead of unmounting. Guarded by id so a same-worker re-render
  // (new object identity from a refetch) can't trigger a setState loop.
  if (worker && worker._id !== retained?._id) {
    setRetained(worker);
  }
  const shown = worker ?? retained;

  return (
    <motion.span
      data-testid="active-worker-indicator"
      data-active={active ? "true" : "false"}
      className="inline-grid place-items-center overflow-hidden shrink-0"
      style={{ width: 24, height: 24, borderRadius: "50%" }}
      initial={false}
      animate={{
        clipPath: active
          ? "inset(0% 0% 0% 0% round 50%)"
          : "inset(44% 8% 44% 8% round 2px)",
        backgroundColor: active && shown?.tag_color ? shown.tag_color : "#4A4A4A",
      }}
      transition={{ duration: reduceMotion ? 0 : 0.3, ease: "easeInOut" }}
    >
      {shown && (
        <motion.span
          className="inline-flex"
          initial={false}
          animate={{ opacity: active ? 1 : 0 }}
          transition={{
            duration: reduceMotion ? 0 : 0.18,
            delay: active && !reduceMotion ? 0.12 : 0,
            ease: "easeInOut",
          }}
        >
          <Avatar
            name={shown.name}
            avatarUrl={shown.avatar_url}
            tagColor={shown.tag_color}
            size="sm"
          />
        </motion.span>
      )}
    </motion.span>
  );
}

export default function ProjectRow({
  project,
  accounts = [],
  currentUserId,
  onEdit,
  onTodayToggle,
  onArchive,
  onRestore,
  onDelete,
  skelIndex,
}: Readonly<ProjectRowProps>) {
  const activeWorkers = accounts.filter((a) =>
    a.working_on_today.includes(project._id),
  );

  const isToday =
    !!currentUserId &&
    accounts
      .find((a) => a._id === currentUserId)
      ?.working_on_today.includes(project._id);

  // E-04 (v2.0.6): honor reduced-motion for the avatar exit morph, mirroring the
  // globals.css @media(prefers-reduced-motion) guard on the CSS entrance.
  const reduceMotion = useReducedMotion();
  const layoutTransition = useLayoutTransition();

  return (
    <motion.tr
      layout
      layoutId={`table-${project._id}`}
      // B2: 200 ms, gentle in-out, as the grid and list.
      transition={layoutTransition}
      // Below md (the phone table): a compact block per row, as a two-column
      // grid: the name across both, then the mode and who is active, then the
      // actions across both. The tags and activity cells are left out.
      className={ROW_CLASS}
      data-skel={skelIndex === undefined ? undefined : `row-${skelIndex}`}
    >
      {/* Title */}
      <td className={ROW_TITLE_CELL_CLASS}>
        {project.sort_tier === 0 && (
          <div
            className="absolute left-0 top-0 bottom-0 flex items-center justify-center bg-[#1886B9]"
            style={{ width: 20 }}
          >
            <span
              className="text-[#EFECE7] font-bold select-none"
              style={{ fontSize: 9, lineHeight: '12px', letterSpacing: '0.15em', writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
            >
              NEW
            </span>
          </div>
        )}
        <Link
          // v2.0.4 slug URLs — prefer slug, fall back to _id (both resolve server-side).
          href={`/projects/${project.slug ?? project._id}`}
          className={ROW_TITLE_LINK_CLASS}
          style={project.sort_tier === 0 ? { paddingLeft: '1.5rem' } : undefined}
        >
          {project.title}
        </Link>
      </td>

      {/* Tags */}
      <td className={ROW_TAGS_CELL_CLASS}>
        <TagScroller
          tags={project.tags}
          bgColor="#121212"
          hoverBgColor="#232323"
        />
      </td>

      {/* Tracking mode + v1/v2 badge (D-06 + D-15) */}
      <td className={ROW_MODE_CELL_CLASS}>
        <div className={ROW_MODE_INNER_CLASS}>
          <span className={ROW_MODE_LABEL_CLASS}>
            {TRACKING_MODE_LABELS[project.tracking_mode] ?? project.tracking_mode}
          </span>
          <GitHubBackedBadge project={project} size="sm" />
        </div>
      </td>

      {/* Sparkline */}
      <td className={ROW_ACTIVITY_CELL_CLASS}>
        <Sparkline data={[0, 0, 0, 0, 0, 0, 0]} />
      </td>

      {/* Active workers */}
      <td className={ROW_ACTIVE_CELL_CLASS}>
        {/* E-04 (v2.0.7 rework): one persistent morphing indicator per slot. Slot
            0 is always rendered, so the common 0<->1 "today" toggle is a single
            element morphing line <-> avatar (smooth both ways, in place — no
            AnimatePresence swap). Extra slots appear for additional active
            workers (cap 3). */}
        <div className="flex items-center gap-1">
          {Array.from({
            length: Math.min(3, Math.max(1, activeWorkers.length)),
          }).map((_, i) => (
            <WorkerIndicator
              key={i}
              active={i < activeWorkers.length}
              worker={activeWorkers[i]}
              reduceMotion={reduceMotion}
            />
          ))}
        </div>
      </td>

      {/* Actions */}
      {/* Below md an empty action slot (no delete for this user) is left
          out, so the actions there fill the row as the card footer does. */}
      <td className={ROW_ACTIONS_CELL_CLASS}>
        <div className="flex h-full items-stretch">
          <div className={ROW_ACTION_SLOT_CLASS}>
            {onEdit && (
              <EditButton
                onClick={onEdit}
                className={ROW_TEXT_BUTTON_CLASS}
              />
            )}
          </div>
          <div className={ROW_ACTION_SLOT_CLASS}>
            {onTodayToggle && (
              <TodayButton
                onClick={onTodayToggle}
                isToday={!!isToday}
                className={rowTodayButtonClass(!!isToday)}
              />
            )}
          </div>
          <div className={ROW_ACTION_SLOT_CLASS}>
            {project.status === "archived" && onRestore ? (
              <RestoreIconButton
                onClick={onRestore}
                className={ROW_ICON_BUTTON_CLASS}
              />
            ) : (
              onArchive && (
                <ArchiveIconButton
                  onClick={onArchive}
                  className={ROW_ICON_BUTTON_CLASS}
                />
              )
            )}
          </div>
          <div className={ROW_ACTION_SLOT_CLASS}>
            {onDelete && (
              <DeleteIconButton
                onClick={onDelete}
                className={ROW_DELETE_BUTTON_CLASS}
              />
            )}
          </div>
        </div>
      </td>
    </motion.tr>
  );
}
