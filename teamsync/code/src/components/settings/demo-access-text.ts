/**
 * Texts of Settings → Demo access (spec step 4).
 *
 * DEMO_ACCESS_TEXT is approved by David (spec, "Approved texts", 2026-12-15):
 * keep it exact. (2026-12-18: "{n} active codes" and "({n} saves)" go
 * singular at 1, his ruling.) DEMO_ACCESS_LABELS was approved in the text pass
 * (2026-12-18, group 6). Several come from the flow A prototype he tried.
 */

export const DEMO_ACCESS_TEXT = {
  title: 'Demo access',
  note:
    "Each access code opens its own copy of the demo for one recruiter. Suspend archives that copy and stops the code. Reactivate brings it back, with its changes or fresh, under the same code or a new one. Nothing here touches the real team's data.",
  summary: (time: string, active: number, free: number, cap: number) =>
    `Last demo use: ${time} · ${active} active code${active === 1 ? '' : 's'} · ${free} of ${cap} slots free`,
  newCode: '+ New code',
  tabActive: 'Active',
  tabSuspended: 'Suspended',

  newTitle: 'New access code',
  newLabelField: 'Who is it for? (only you see this)',
  newCodeBox: 'Their code',
  newCodeHint: "It's their username, and it goes on the resume you send them.",
  create: 'Create',

  suspendTitle: (code: string, label: string) => `Suspend ${code} (${label})?`,
  suspendBody:
    'Their copy of the demo is archived and the code stops working. Anyone using it is signed out. You can reactivate it later, with its changes or fresh, under the same code or a new one.',
  suspend: 'Suspend',

  swapTitle: (label: string) => `Give ${label} a new code?`,
  swapBody: (code: string) => `${code} stops working and anyone using it is signed out. Their copy of the demo and its changes stay.`,
  swapNewCode: 'New code:',
  swap: 'Swap code',

  reactivateTitle: (label: string) => `Reactivate ${label}?`,
  reactivateData: 'Demo data',
  reactivateRestore: (saves: number) => `Restore archived changes (${saves} save${saves === 1 ? '' : 's'})`,
  reactivateFresh: 'Start fresh',
  reactivateCode: 'Code',
  reactivateKeep: (code: string) => `Keep ${code}`,
  reactivateNew: (code: string) => `Issue a new code (${code})`,
  reactivate: 'Reactivate',

  toastCreated: (code: string, label: string) => `Code ${code} created for ${label}.`,
  toastSuspended: (code: string) => `${code} suspended. Its copy is archived and the code no longer works.`,
  toastSwapped: (label: string, next: string, old: string) => `${label} now uses ${next}. ${old} no longer works.`,
  toastRestored: (label: string, code: string) => `${label} reactivated as ${code}, with its archived changes.`,
  toastFresh: (label: string, code: string) => `${label} reactivated as ${code}, on a fresh copy.`,
} as const;

/** Approved by David (text pass 2026-12-18, rows 85–107). */
export const DEMO_ACCESS_LABELS = {
  tabCount: (name: string, n: number) => `${name} (${n})`,
  activeRow: (lastUse: string, saves: number) => `Last use: ${lastUse} · ${saves} save${saves === 1 ? '' : 's'}`,
  suspendedRow: (ago: string, saves: number) => `Suspended ${ago} · ${saves} save${saves === 1 ? '' : 's'} archived`,
  suspendedNoArchive: (ago: string) => `Suspended ${ago} · no archive`,
  emptyActive: 'No active codes. Create one with + New code.',
  emptySuspended: 'No suspended codes.',
  labelExample: 'Acme · Platform Engineer',
  copy: 'Copy',
  copied: 'Copied',
  cancel: 'Cancel',
  archiving: 'Archiving their copy…',
  restoring: 'Restoring their copy…',
  working: 'Working…',
  never: 'never',
  unreadableCode: '(code cannot be shown)',
  // Error toasts
  slotsFull: 'No free slots. Suspend a code to free one.',
  codeTaken: 'That code was just taken. Here is a new one.',
  busy: 'That code is busy right now. Try again in a moment.',
  noArchive: 'There are no archived changes to restore. Choose Start fresh.',
  failed: 'Could not save that change. Try again.',
  loadFailed: 'Could not load demo access. Try again in a moment.',
} as const;

/** "less than a minute ago", "20 hours ago": the summary line's {time}. */
export function demoTimeAgo(at: string | null, now: number): string {
  if (!at) return DEMO_ACCESS_LABELS.never;
  const minutes = Math.floor(Math.max(0, now - new Date(at).getTime()) / 60_000);
  if (minutes < 1) return 'less than a minute ago';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  return `${Math.floor(hours / 24)} days ago`;
}
