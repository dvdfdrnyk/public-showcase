'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DURATION } from '@/lib/motion';

/**
 * A save group's status (v2.0.10 row 6): what `SaveStatus` shows under the
 * group, for one save at a time.
 *
 * - `begin()` when a save starts. "Saving…" shows only if it is still going
 *   after 150 ms (`SAVING_DELAY_MS`), so a quick save never flickers it.
 * - `succeed(id)`: "Saved", with the check drawing in.
 * - `fail(id)`: "Not saved" (Q8, David 2026-12-22: as well as the failure
 *   toast the caller already shows).
 * - `clear(id)`: no status at all: a save the demo copy refused, whose own
 *   toast already says why.
 *
 * "Saved" stays for 1.8 s and "Not saved" for 2 s, then the status clears (the
 * round 3 sample's timings). When saves overlap, only the latest one's result
 * shows: `begin()` returns an id, and a result for an older id is ignored.
 *
 * `status` carries a counter, so the same word twice in a row ("Saved" after
 * "Saved") still counts as a change, and the check draws again.
 */

export type SaveStatusKind = 'idle' | 'saving' | 'saved' | 'error';

export interface SaveStatusValue {
  kind: SaveStatusKind;
  /** Bumped on every change, so a repeat is a change too. */
  n: number;
}

/** "Saving…" shows only when a save takes longer than this (the spec's 150 ms). */
export const SAVING_DELAY_MS = DURATION.base;
/** How long "Saved" stays before the status clears. */
export const SAVED_HOLD_MS = 1800;
/** How long "Not saved" stays before the status clears. */
export const NOT_SAVED_HOLD_MS = 2000;

export const IDLE_SAVE_STATUS: SaveStatusValue = Object.freeze({ kind: 'idle', n: 0 }) as SaveStatusValue;

export interface SaveStatusControls {
  status: SaveStatusValue;
  /** A save started: returns its id for the result. */
  begin: () => number;
  succeed: (id: number) => void;
  fail: (id: number) => void;
  clear: (id: number) => void;
}

export function useSaveStatus(): SaveStatusControls {
  const [status, setStatus] = useState<SaveStatusValue>(IDLE_SAVE_STATUS);
  const latest = useRef(0);
  const showTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      clearTimeout(showTimer.current);
      clearTimeout(hideTimer.current);
    },
    [],
  );

  const begin = useCallback((): number => {
    const id = ++latest.current;
    clearTimeout(showTimer.current);
    clearTimeout(hideTimer.current);
    showTimer.current = setTimeout(() => {
      if (latest.current !== id) return;
      setStatus((s) => (s.kind === 'saving' ? s : { kind: 'saving', n: s.n + 1 }));
    }, SAVING_DELAY_MS);
    return id;
  }, []);

  const settle = useCallback((id: number, kind: 'saved' | 'error' | 'idle') => {
    if (id !== latest.current) return;
    clearTimeout(showTimer.current);
    clearTimeout(hideTimer.current);
    setStatus((s) => (kind === 'idle' && s.kind === 'idle' ? s : { kind, n: s.n + 1 }));
    if (kind === 'idle') return;
    hideTimer.current = setTimeout(
      () => {
        if (latest.current !== id) return;
        setStatus((s) => (s.kind === 'idle' ? s : { kind: 'idle', n: s.n + 1 }));
      },
      kind === 'saved' ? SAVED_HOLD_MS : NOT_SAVED_HOLD_MS,
    );
  }, []);

  return useMemo(
    () => ({
      status,
      begin,
      succeed: (id: number) => settle(id, 'saved'),
      fail: (id: number) => settle(id, 'error'),
      clear: (id: number) => settle(id, 'idle'),
    }),
    [status, begin, settle],
  );
}
