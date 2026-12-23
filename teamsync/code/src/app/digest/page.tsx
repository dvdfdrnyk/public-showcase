'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import Collapse from '@/components/ui/Collapse';
import SkeletonSwap from '@/components/skeleton/SkeletonSwap';
import { DigestSkeleton } from '@/components/skeleton/PageSkeletons';

interface DigestThread {
  _id: string;
  synopsis: string;
  source: 'auto' | 'manual';
  synopsis_fallback: boolean;
  created_at: string;
}

interface DigestProject {
  project_id: string;
  project_title: string;
  threads: DigestThread[];
}

interface NotifyOn {
  thread_reply: boolean;
  thread_mention: boolean;
  auto_thread_created: boolean;
  manual_thread_created: boolean;
  project_added: boolean;
  project_removed: boolean;
  digest: boolean;
}

interface FollowedProject {
  project_id: string;
  project_title: string;
  notify_on: NotifyOn;
}

interface DigestData {
  current_user_id: string;
  date: string;
  nextRunTime: string;
  lastRanAt: string | null;
  projects: DigestProject[];
  all_followed: FollowedProject[];
}

const TOGGLE_LABELS: { key: keyof NotifyOn; label: string }[] = [
  { key: 'thread_reply', label: 'Thread replies' },
  { key: 'thread_mention', label: '@mentions' },
  { key: 'manual_thread_created', label: 'New manual threads' },
  { key: 'auto_thread_created', label: 'New auto-detected threads' },
  { key: 'project_added', label: 'Added to project' },
  { key: 'project_removed', label: 'Removed from project' },
  { key: 'digest', label: 'Daily digest' },
];

function formatNextRunTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 || 12;
  return `${hour}:${m.toString().padStart(2, '0')} ${ampm}`;
}

function formatLastRanAt(iso: string): string {
  const d = new Date(iso);
  const month = d.toLocaleString('en-US', { month: 'short' });
  const day = d.getDate();
  let hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${month} ${day} at ${hours}:${minutes} ${ampm}`;
}

function FollowedProjectRow({
  entry,
  currentUserId,
  onUnfollow,
}: {
  entry: FollowedProject;
  currentUserId: string;
  onUnfollow: (projectId: string) => void;
}) {
  const [notifyOn, setNotifyOn] = useState<NotifyOn>(entry.notify_on);
  const [saving, setSaving] = useState(false);
  const [unfollowing, setUnfollowing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const togglesId = useId();

  async function handleToggle(key: keyof NotifyOn) {
    if (saving) return;
    const previous = notifyOn;
    const updated = { ...notifyOn, [key]: !notifyOn[key] };
    setNotifyOn(updated);
    setSaving(true);
    try {
      const res = await fetch(`/api/accounts/${currentUserId}/notifications/preferences`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          followed_project: { project_id: entry.project_id, notify_on: updated },
        }),
      });
      // fetch only rejects on a network error, so a 4xx/5xx would otherwise leave
      // the optimistic toggle lying. Revert explicitly on a non-ok response too.
      if (!res.ok) setNotifyOn(previous);
    } catch {
      setNotifyOn(previous); // revert on network error
    } finally {
      setSaving(false);
    }
  }

  async function handleUnfollow() {
    setUnfollowing(true);
    try {
      const res = await fetch(`/api/accounts/${currentUserId}/notifications/preferences`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unfollow_project: entry.project_id }),
      });
      if (res.ok) onUnfollow(entry.project_id);
    } catch {
      // silent
    } finally {
      setUnfollowing(false);
    }
  }

  return (
    <div className="border border-[#2E2E2E] bg-[#232323]">
      {/* Row header */}
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={`/projects/${entry.project_id}`}
            className="text-sm text-[#EFECE7] hover:text-[#A39C8F] transition-colors truncate"
          >
            {entry.project_title}
          </Link>
        </div>
        <div className="flex items-center gap-3 shrink-0 ml-4">
          <button
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-controls={togglesId}
            className="text-xs uppercase tracking-widest text-[#A39C8F] hover:text-[#EFECE7] transition-colors"
          >
            {expanded ? 'Hide' : 'Notifications'}
          </button>
          <button
            onClick={handleUnfollow}
            disabled={unfollowing}
            className="text-xs uppercase tracking-widest text-[#A39C8F] hover:text-red-400 transition-colors disabled:opacity-50"
          >
            {unfollowing ? 'Removing...' : 'Unfollow'}
          </button>
        </div>
      </div>

      {/* Notification toggles (row 9: the height opens, then they fade in; and back) */}
      <Collapse open={expanded} unmountOnClose id={togglesId}>
        <div className="border-t border-[#2E2E2E] px-4 py-3">
          <p className="text-xs uppercase tracking-widest text-[#A39C8F] mb-3">
            Notify me about {saving && <span className="normal-case ml-1 opacity-60">saving...</span>}
          </p>
          <div className="flex flex-col gap-0">
            {TOGGLE_LABELS.map(({ key, label }) => (
              <label
                key={key}
                className="flex items-center justify-between py-2 cursor-pointer border-b border-[#2E2E2E] last:border-0"
              >
                <span className="text-sm text-[#EFECE7]">{label}</span>
                <input
                  type="checkbox"
                  checked={notifyOn[key]}
                  disabled={saving}
                  onChange={() => handleToggle(key)}
                  className="ml-4 disabled:opacity-50"
                />
              </label>
            ))}
          </div>
        </div>
      </Collapse>
    </div>
  );
}

export default function DigestPage() {
  const [data, setData] = useState<DigestData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/digest')
      .then((res) => {
        // The status goes to the console; the page says only that it failed.
        if (!res.ok) throw new Error(`Request failed: ${res.status}`);
        return res.json() as Promise<DigestData>;
      })
      .then((json) => {
        setData(json);
        setLoading(false);
      })
      .catch((err: unknown) => {
        console.error('[digest]', err instanceof Error ? err.message : err);
        // Approved by David (2026-12-21).
        setError('Could not load the digest. Try again.');
        setLoading(false);
      });
  }, []);

  function handleUnfollow(projectId: string) {
    setData((prev) =>
      prev
        ? { ...prev, all_followed: prev.all_followed.filter((f) => f.project_id !== projectId) }
        : prev,
    );
  }

  return (
    <div className="px-6 py-8 max-w-2xl mx-auto">
      {/* Page header */}
      <h1 className="text-sm uppercase tracking-widest font-semibold mb-2 text-[#EFECE7]">
        Daily Digest
      </h1>

      {/* Row 10 (v2.0.10): the digest's skeleton while it loads, crossfading
          to it (or to the error) in 120 ms. */}
      <SkeletonSwap loading={loading} skeleton={<DigestSkeleton />}>
      {error && (
        <p className="text-sm text-[#A39C8F] italic">{error}</p>
      )}

      {!loading && !error && data && (
        <>
          {/* Metadata row */}
          <p className="text-xs text-[#A39C8F] mb-6">
            {data.lastRanAt ? (
              <>Last delivered: {formatLastRanAt(data.lastRanAt)}</>
            ) : (
              <>Last delivered: never</>
            )}
            {' · '}
            Next run: {formatNextRunTime(data.nextRunTime)}
          </p>

          {/* Digest activity */}
          <h2 className="text-xs uppercase tracking-widest font-semibold text-[#A39C8F] mb-3">
            Yesterday&apos;s Activity
          </h2>

          {data.projects.length === 0 ? (
            <p className="text-sm text-[#A39C8F] italic mb-8">
              No activity across your followed projects yesterday.
            </p>
          ) : (
            <div className="mb-8">
              {data.projects.map((project) => (
                <div key={project.project_id} className="mb-6">
                  <h3 className="text-xs uppercase tracking-widest font-semibold text-[#EFECE7] border-b border-[#2E2E2E] pb-2 mb-3">
                    {project.project_title}
                  </h3>

                  {project.threads.map((thread) => (
                    <div
                      key={thread._id}
                      className="bg-[#232323] border border-[#2E2E2E] px-4 py-3 mb-2"
                    >
                      <div className="flex items-start gap-2 mb-1">
                        <span className="text-xs uppercase tracking-widest text-[#A39C8F] border border-[#2E2E2E] btn-trim btn-pad-0.5 shrink-0">
                          {thread.source === 'auto' ? 'Auto' : 'Manual'}
                        </span>
                        <p className="text-sm text-[#EFECE7]">{thread.synopsis}</p>
                      </div>

                      {thread.synopsis_fallback && (
                        <p className="text-xs text-[#A39C8F] italic mt-1">
                          Synopsis unavailable — retry from the project page
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {/* Following management section */}
          <h2 className="text-xs uppercase tracking-widest font-semibold text-[#A39C8F] mb-3">
            Following
          </h2>

          {data.all_followed.length === 0 ? (
            <p className="text-sm text-[#A39C8F] italic">
              You&apos;re not following any projects.{' '}
              <Link href="/projects" className="hover:text-[#EFECE7] transition-colors underline underline-offset-2">
                Browse projects
              </Link>
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {data.all_followed.map((entry) => (
                <FollowedProjectRow
                  key={entry.project_id}
                  entry={entry}
                  currentUserId={data.current_user_id}
                  onUnfollow={handleUnfollow}
                />
              ))}
            </div>
          )}
        </>
      )}
      </SkeletonSwap>

      {/* Back to Inbox */}
      <div className="mt-8">
        <Link
          href="/inbox"
          className="text-xs uppercase tracking-widest text-[#A39C8F] hover:text-[#EFECE7] transition-colors"
        >
          Back to Inbox
        </Link>
      </div>
    </div>
  );
}
