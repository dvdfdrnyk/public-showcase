/**
 * Demo mode for the public portfolio copy.
 *
 * With `DEMO_MODE=true` the app runs on fictional seed data with no outside
 * services:
 *   - `/login` offers sign-in with an access code instead of GitHub, and
 *     `/api/auth/code` signs the visitor in to that code's own copy of the
 *     demo (lib/demo-codes.ts, lib/demo-copy.ts, lib/demo-db.ts).
 *   - Saves run through the real handlers into the code's copy. A blocked
 *     list (GitHub, email, AI, uploads, the machine API, account and admin
 *     actions) answers 403 with the blocked-action toast (lib/demo-blocked.ts,
 *     `withAuth` in lib/auth.ts), and each code has a daily save cap and a
 *     size cap.
 *   - Every outbound chokepoint (GitHub user token, GitHub App, the throttled
 *     GitHub client, the device flow, email, Anthropic) throws `DemoDisabledError`.
 *   - The GitHub sign-in routes and the machine API answer 404.
 *
 * Without the flag nothing here changes the app's behavior.
 */
import { anyForm } from './path-normalize';

export const DEMO_ACCOUNT_EMAIL = 'visitor@demo.teamsync.test';

/**
 * A demo visitor's name until they choose one (v2.0.11, E2: David's text).
 * Before v2.0.11 a code's visitor was named after the access code; the code
 * sign-in renames such a visitor, never one who chose a name.
 */
export const DEMO_VISITOR_NAME = 'Demo Visitor';

/**
 * Set by the demo copy's proxy on every response (and cleared by the real
 * copy's): the pages prerendered at build time read it before they paint, so
 * the banner shows on them too (DEMO_COOKIE_SCRIPT, components/demo/).
 */
export const DEMO_COOKIE = 'teamsync_demo';

/** Marks <html data-demo="1"> before first paint when the demo cookie is set (root layout). */
export const DEMO_COOKIE_SCRIPT =
  "try{if(/(?:^|; )teamsync_demo=1(?:;|$)/.test(document.cookie))document.documentElement.setAttribute('data-demo','1')}catch(e){}";

// Code sign-in messages (approved by David, 2026-12-15, exact).
export const DEMO_CODE_FAILED_MESSAGE = 'Code failed. Check it and try again.';
export const DEMO_TOO_MANY_ATTEMPTS_MESSAGE = 'Too many attempts. Try again later.';
export const DEMO_CODE_INACTIVE_MESSAGE = 'This access code is no longer active.';

// Demo texts approved by David (2026-12-15, exact).
export const DEMO_BANNER_TEXT =
  'Demo copy of TeamSync · fictional team and sample data · changes stay in this demo until it is reset';
export const DEMO_SAVE_TOAST =
  'Demo copy: that change stays in this demo. Nothing reached the real TeamSync, and it is cleared when the demo is reset.';
/** The blocked-action toast: `action` is one of DEMO_ACTION_NAMES. */
export function demoBlockedToast(action: string): string {
  return `Demo copy: ${action} is switched off in the demo.`;
}
/** Shown where a GitHub screen has nothing to show: `feature` is one of DEMO_GITHUB_FEATURES. */
export function demoGitHubFeatureMessage(feature: string): string {
  return `${feature} needs GitHub, which is switched off in this demo copy.`;
}

// Approved by David (text pass 2026-12-18, rows 11–21 and 108–114).
export const DEMO_ACTION_NAMES = {
  uploads: 'uploading images',
  ai: 'the AI synopsis',
  machine: 'automated access',
  accounts: 'managing accounts',
  admin: 'using the admin tools',
  migrate: 'moving a project to GitHub',
  repoFiles: 'editing repo files',
  github: 'GitHub',
  sampleDelete: 'deleting a sample project',
} as const;
export type DemoActionKey = keyof typeof DEMO_ACTION_NAMES;
export const DEMO_GITHUB_FEATURES = {
  repo: 'Repo',
  inbox: 'Inbox',
  timeline: 'Timeline',
} as const;
/**
 * A github.com link with no TeamSync page shows as plain text in the demo copy,
 * and tapping it shows one of these (v2.0.10 row 8 and C2). The file text was
 * approved by David in round 3; the link text is Q9's draft, ruled with his
 * picks on 2026-12-22 (install, access, commit, import and other links).
 */
export const DEMO_FILE_LINK_TOAST =
  'Demo copy: this file is in a sample repo that only exists in this demo, so there is no page to open.';
export const DEMO_LINK_TOAST =
  'Demo copy: this link goes to a sample repo that only exists in this demo, so there is no page to open.';
export const DEMO_DAILY_SAVES_MESSAGE = "Demo copy: this demo has reached today's save limit. Try again tomorrow.";
export const DEMO_COPY_FULL_MESSAGE = 'Demo copy: this demo is full. Delete something to make room.';

// Response headers the demo copy sets for the client (components/demo/DemoToasts.tsx).
/** On a refused write: the action's key in DEMO_ACTION_NAMES. */
export const DEMO_BLOCKED_HEADER = 'x-demo-blocked';
/** On a write saved into the code's copy. */
export const DEMO_SAVED_HEADER = 'x-demo-saved';
/** On a write refused by a per-code cap: `daily` or `size`. */
export const DEMO_LIMIT_HEADER = 'x-demo-limit';
/** On a 401 because the session's access code was suspended or swapped. */
export const DEMO_CODE_INACTIVE_HEADER = 'x-demo-code-inactive';
/** Sent by a caller that shows its own message for a blocked write, so no toast is added. */
export const DEMO_HANDLED_HEADER = 'x-demo-handled';

/** The action key of a response refused by the demo's blocked list, or null. */
export function demoBlockedAction(res: Pick<Response, 'status' | 'headers'>): DemoActionKey | null {
  if (res.status !== 403) return null;
  const key = res.headers.get(DEMO_BLOCKED_HEADER);
  return key && key in DEMO_ACTION_NAMES ? (key as DemoActionKey) : null;
}

/**
 * Whether the demo copy refused a write: blocked, or over a per-code cap. The
 * demo toast (components/demo/DemoToasts.tsx) already says why, so the caller
 * shows nothing of its own; one message, not two.
 */
export function isDemoRefusal(res: Pick<Response, 'status' | 'headers'>): boolean {
  if (!res.headers) return false;
  if (demoBlockedAction(res)) return true;
  const limit = res.status === 429 ? res.headers.get(DEMO_LIMIT_HEADER) : null;
  return limit === 'daily' || limit === 'size';
}

export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === 'true';
}

/** Thrown by an outbound chokepoint when the app runs in demo mode. */
export class DemoDisabledError extends Error {
  constructor(service: string) {
    super(`${service} is switched off in demo mode`);
    this.name = 'DemoDisabledError';
  }
}

/** Call at an outbound chokepoint: throws in demo mode, no-op otherwise. */
export function assertNotDemo(service: string): void {
  if (isDemoMode()) throw new DemoDisabledError(service);
}

/** Paths that answer 404 in demo mode (no public door to GitHub sign-in or the machine API). */
export function isDemoBlockedPath(pathname: string): boolean {
  // Either form, raw or normalized, is enough to block (lib/path-normalize.ts).
  return anyForm(
    pathname,
    (p) =>
      p === '/api/auth/github' ||
      p.startsWith('/api/auth/github/') ||
      p === '/api/machine' ||
      p.startsWith('/api/machine/'),
  );
}
