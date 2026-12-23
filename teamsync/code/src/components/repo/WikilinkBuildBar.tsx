'use client';

import { useEffect, useState } from 'react';

/**
 * WikilinkBuildBar — live progress for the background wikilink-index build.
 *
 * The wikilink index now builds in the BACKGROUND (fire-and-forget from the
 * structure path) so a cold large-repo build never blocks the page render. This
 * bar polls `GET /api/projects/[id]/repo/wikilink-status` and surfaces a
 * grayscale progress meter + "X / N files" fraction while a build is running,
 * so a slow first build of a big repo reads as "working", not "hung".
 *
 * Design: modeled on the Standard app design system's `CreditUtilizationBar`
 * (§3.3) — a rounded-full grayscale meter, Ivory fill animating `width 0.35s
 * ease` over a faint Ivory track, right-aligned Ivory `tabular-nums` value, and
 * an uppercase tracked Stone label. Implemented in team-sync's raw-hex idiom
 * (this repo doesn't carry the sibling project's named CSS tokens): Charcoal `#232323`,
 * Ash `#2E2E2E`, Ivory `#EFECE7`, Stone `#A39C8F`.
 */

interface WikilinkBuildStatus {
  state: 'idle' | 'building' | 'done' | 'error';
  done: number;
  total: number;
}

const POLL_BUILDING_MS = 1500;
const POLL_STARTUP_MS = 4000;
const POLL_HIDDEN_MS = 10000;
// Non-building polls allowed after mount before the loop stops for good. The
// SSR structure path kicks the build fire-and-forget, so the first poll(s) can
// race it and see 'idle' — a short grace window catches that. It is a STARTUP
// grace only: the loop terminates once a build finishes (or never starts), it
// does not heartbeat forever (previously this polled every 4s indefinitely —
// measured live 2026-07-02 still polling long after `state: "done"`). A later
// build can only be kicked by the manual Refresh flow, which reloads the page
// and re-mounts this bar.
const MAX_STARTUP_POLLS = 3;

export function WikilinkBuildBar({ projectId }: { projectId: string }) {
  const [status, setStatus] = useState<WikilinkBuildStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let sawBuilding = false;
    let startupPolls = 0;

    const poll = async () => {
      let next: WikilinkBuildStatus | null = null;
      try {
        const res = await fetch(
          `/api/projects/${projectId}/repo/wikilink-status`,
          { cache: 'no-store' },
        );
        if (res.ok) {
          next = (await res.json()) as WikilinkBuildStatus;
          if (!cancelled) setStatus(next);
        }
      } catch {
        // Best-effort: a failed poll just keeps the last state; we retry
        // within the same startup/building budget below.
      }
      if (cancelled) return;

      if (next?.state === 'building') {
        sawBuilding = true;
        const hidden =
          typeof document !== 'undefined' && document.visibilityState === 'hidden';
        timer = setTimeout(poll, hidden ? POLL_HIDDEN_MS : POLL_BUILDING_MS);
        return;
      }

      // Not building. A finished build (done/error after 'building') ends the
      // loop immediately; otherwise spend the startup grace, then stop.
      if (sawBuilding) return;
      startupPolls += 1;
      if (startupPolls >= MAX_STARTUP_POLLS) return;
      timer = setTimeout(poll, POLL_STARTUP_MS);
    };

    poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [projectId]);

  // Only surface the bar for an in-flight build with a known file count. The
  // brief 'building' window before the total is known (and the done/idle states)
  // render nothing.
  if (!status || status.state !== 'building' || status.total <= 0) return null;

  const pct = Math.min(100, Math.round((status.done / status.total) * 100));

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`Building wikilink index, ${status.done} of ${status.total} files`}
      className="mb-6 border border-[#2E2E2E] bg-[#232323] px-4 py-3 rounded"
    >
      <div className="flex items-center justify-between gap-3 mb-2">
        <span className="text-[10px]/[14px] font-medium uppercase tracking-[0.15em] text-[#A39C8F]">
          Building wikilink index
        </span>
        <span className="text-xs font-medium tabular-nums text-[#EFECE7]">
          {status.done} / {status.total} files · {pct}%
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFECE7]/15">
        <div
          className="h-full rounded-full bg-[#EFECE7]/70"
          style={{ width: `${pct}%`, transition: 'width 0.35s ease' }}
        />
      </div>
    </div>
  );
}
