/**
 * Profile saves, announced in the page (v2.0.10 row 2b).
 *
 * AppShell (the header) is mounted once in the root layout and fetches the
 * signed-in account once, so after a profile save in Settings the header's
 * name, color and picture would stay stale until a reload. Settings announces
 * each saved profile here, and AppShell listens and updates at once, with no
 * fetch. The same pattern as the demo toasts (components/demo/demo-client.ts).
 *
 * Client-only at call time (it uses `window`), but safe to import anywhere.
 */

export const PROFILE_UPDATED_EVENT = 'teamsync:profile-updated';

/** The saved fields the header shows. A field left out didn't change. */
export interface ProfileUpdate {
  name?: string;
  tag_color?: string;
  avatar_url?: string | null;
}

/** Tells the page a profile was saved, with the server's saved values. */
export function announceProfileUpdated(update: ProfileUpdate): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ProfileUpdate>(PROFILE_UPDATED_EVENT, { detail: { ...update } }));
}

/** Calls `listener` on each announced save; returns the function that stops it. */
export function onProfileUpdated(listener: (update: ProfileUpdate) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<ProfileUpdate>).detail;
    if (detail && typeof detail === 'object') listener(detail);
  };
  window.addEventListener(PROFILE_UPDATED_EVENT, handler);
  return () => window.removeEventListener(PROFILE_UPDATED_EVENT, handler);
}
