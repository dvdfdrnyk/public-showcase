'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import type { AccountListItem, ProjectListItem } from '@/types/project';
import Avatar from './Avatar';
import AutoHeight from './ui/AutoHeight';
import DisplayText from './DisplayText';
import {
  TEAM_PAGE_CLASS,
  TEAM_HEADER_CLASS,
  TEAM_TITLE_CLASS,
  TEAM_SETTINGS_LINK_CLASS,
  TEAM_SETTINGS_LINK_STYLE,
  TEAM_SETTINGS_LINK_TEXT,
  TEAM_LIST_CLASS,
  MEMBER_HEADER_CLASS,
  MEMBER_NAME_CLASS,
  memberCardClass,
} from './team/TeamSkeleton';

interface TeamPageProps {
  accounts: AccountListItem[];
  projects: ProjectListItem[];
  currentUserId: string;
}

const POLL_INTERVAL_MS = 30_000;

export default function TeamPage({
  accounts: initialAccounts,
  projects,
  currentUserId,
}: TeamPageProps) {
  const [accounts, setAccounts] = useState<AccountListItem[]>(initialAccounts);
  // Per-project in-flight guard: the optimistic flip already happened on click,
  // so this just disables the specific button to prevent a double-submit race.
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());

  // Sort: current user first, then alphabetical by name
  const sortedAccounts = [...accounts].sort((a, b) => {
    if (a._id === currentUserId) return -1;
    if (b._id === currentUserId) return 1;
    return a.name.localeCompare(b.name);
  });

  // Polling: refresh accounts every 30s. Hidden-tab ticks are skipped — same
  // rationale as the /projects poller (authenticated request per tick).
  useEffect(() => {
    if (!POLL_INTERVAL_MS) return;
    const interval = setInterval(async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const res = await fetch('/api/accounts');
        if (res.ok) {
          const data = await res.json();
          setAccounts(data.accounts ?? []);
        }
      } catch {
        // silent fail — keep existing data
      }
    }, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, []);

  async function handleTodayToggle(projectId: string) {
    const me = accounts.find((a) => a._id === currentUserId);
    if (!me) return;
    if (pendingIds.has(projectId)) return;

    const isActive = me.working_on_today.includes(projectId);
    const newIds = isActive
      ? me.working_on_today.filter((id) => id !== projectId)
      : [...me.working_on_today, projectId];

    // Optimistic update
    setAccounts((prev) =>
      prev.map((a) =>
        a._id === currentUserId ? { ...a, working_on_today: newIds } : a
      )
    );
    setPendingIds((prev) => new Set(prev).add(projectId));

    try {
      const res = await fetch(`/api/accounts/${currentUserId}/today`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project_ids: newIds }),
      });
      if (!res.ok) {
        // Revert on failure
        setAccounts((prev) =>
          prev.map((a) =>
            a._id === currentUserId
              ? { ...a, working_on_today: me.working_on_today }
              : a
          )
        );
      }
    } catch {
      // Revert on network error
      setAccounts((prev) =>
        prev.map((a) =>
          a._id === currentUserId
            ? { ...a, working_on_today: me.working_on_today }
            : a
        )
      );
    } finally {
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(projectId);
        return next;
      });
    }
  }

  return (
    <div className={TEAM_PAGE_CLASS}>
      <div className={TEAM_HEADER_CLASS}>
        <h1 className={TEAM_TITLE_CLASS} data-skel="team-title">
          <DisplayText>Team</DisplayText>
        </h1>
        <Link
          href="/settings"
          // Cold path: rarely clicked; default viewport prefetch re-fetched it
          // 4× per /team visit (measured 2026-07-02). Fetch on click instead.
          prefetch={false}
          className={TEAM_SETTINGS_LINK_CLASS}
          style={TEAM_SETTINGS_LINK_STYLE}
          data-skel="team-settings-link"
        >
          {TEAM_SETTINGS_LINK_TEXT}
        </Link>
      </div>

      <div className={TEAM_LIST_CLASS}>
        {sortedAccounts.map((account, index) => {
          const isCurrentUser = account._id === currentUserId;
          const todayProjectIds = account.working_on_today;
          const todayProjects = projects.filter((p) =>
            todayProjectIds.includes(p._id)
          );
          const otherProjects = projects.filter(
            (p) => !todayProjectIds.includes(p._id)
          );

          return (
            <div
              key={account._id}
              className={memberCardClass(isCurrentUser)}
              data-skel={`member-${index}`}
            >
              {/* Row header: avatar + name + tag color + edit button */}
              <div className={MEMBER_HEADER_CLASS}>
                <Avatar
                  name={account.name}
                  avatarUrl={account.avatar_url}
                  tagColor={account.tag_color}
                  size="lg"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={MEMBER_NAME_CLASS}>
                      {account.name}
                    </span>
                    {isCurrentUser && (
                      <span className="text-xs text-[#A39C8F]">(you)</span>
                    )}
                    {account.tag_color && (
                      <span
                        className="w-3 h-3 rounded-full flex-shrink-0"
                        style={{ backgroundColor: account.tag_color }}
                        title={account.tag_color}
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Today's projects */}
              <div className="flex flex-col gap-2">
                {/* Top row: working on today */}
                <div>
                  <div className="flex items-center gap-2 mb-1.5">
                    <p className="text-xs text-[#A39C8F] uppercase tracking-widest py-0.5">
                      Working on today
                      {isCurrentUser && <span className="normal-case tracking-normal text-[#A39C8F]/60 ml-1 font-normal">— click to remove</span>}
                    </p>
                    {isCurrentUser && todayProjects.length > 0 && (
                      <span className="text-xs text-[#EFECE7] bg-[#2E2E2E] px-1.5 py-0.5">
                        {todayProjects.length}
                      </span>
                    )}
                  </div>
                  {/* Row 9: the list's height follows its chips over 200 ms. */}
                  <AutoHeight data-testid="team-today-chips">
                  <div className="flex flex-wrap gap-1.5">
                    {todayProjects.map((project) =>
                      isCurrentUser ? (
                        <button
                          key={project._id}
                          onClick={() => handleTodayToggle(project._id)}
                          disabled={pendingIds.has(project._id)}
                          className="inline-flex items-center gap-1.5 text-xs btn-trim btn-pad-1 border font-medium transition-colors border-[#EFECE7] bg-[#EFECE7] text-[#121212] uppercase tracking-widest hover:bg-transparent hover:text-[#EFECE7] max-w-[50%] disabled:opacity-50 disabled:cursor-default"
                          title={project.title}
                        >
                          <span className="truncate">{project.title}</span>
                          <span className="opacity-60 leading-none shrink-0" aria-hidden="true">&times;</span>
                        </button>
                      ) : (
                        <span
                          key={project._id}
                          className="inline-flex items-center gap-1.5 text-xs btn-trim btn-pad-1 border font-medium border-[#2E2E2E] bg-transparent text-[#A39C8F] uppercase tracking-widest max-w-[50%]"
                          title={project.title}
                        >
                          <span className="truncate">{project.title}</span>
                        </span>
                      )
                    )}
                    {todayProjects.length === 0 && (
                      <span className="inline-flex items-center py-1 border border-transparent text-xs text-[#A39C8F] italic">
                        Nothing today
                      </span>
                    )}
                  </div>
                  </AutoHeight>
                </div>

                {/* Bottom row: available projects to add (current user only) */}
                {isCurrentUser && (
                  <div>
                    <p className="text-xs text-[#A39C8F] uppercase tracking-widest mb-1.5">
                      Available projects
                      <span className="normal-case tracking-normal text-[#A39C8F]/60 ml-1 font-normal">— click to add</span>
                    </p>
                    <AutoHeight data-testid="team-available-chips">
                    <div className="flex flex-wrap gap-1.5">
                      {otherProjects.length > 0 ? (
                        otherProjects.map((project) => (
                          <button
                            key={project._id}
                            onClick={() => handleTodayToggle(project._id)}
                            disabled={pendingIds.has(project._id)}
                            className="inline-flex items-center gap-1.5 text-xs btn-trim btn-pad-1 border font-medium transition-colors border-[#2E2E2E] bg-transparent text-[#A39C8F] uppercase tracking-widest hover:border-[#EFECE7] hover:text-[#EFECE7] max-w-[50%] disabled:opacity-50 disabled:cursor-default"
                            title={project.title}
                          >
                            <span className="opacity-60 leading-none shrink-0" aria-hidden="true">+</span>
                            <span className="truncate">{project.title}</span>
                          </button>
                        ))
                      ) : (
                        <span className="inline-flex items-center py-1 border border-transparent text-xs text-[#A39C8F] italic">All projects active today</span>
                      )}
                    </div>
                    </AutoHeight>
                  </div>
                )}
              </div>

            </div>
          );
        })}
      </div>
    </div>
  );
}
