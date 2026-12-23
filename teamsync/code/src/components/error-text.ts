/**
 * What a screen may say when the server refuses something (David, 2026-12-20:
 * "the exact reason would be more for debugging rather than for the user.
 * this gives too much information to the user and potentially even
 * attackers.").
 *
 * A screen never shows an error code (`invalid_body`, `save_failed_400`), a
 * status number (`HTTP 500`, `(404)`) or developer text (`status must be
 * active, paused or archived`, zod details). It shows the server's text only
 * when that text is a plain sentence for the user: one of the approved
 * templates in lib/limits.ts ("Title must be 120 characters or fewer.") or
 * another approved sentence (the blanket write refusal, "This change could not
 * be saved. Reload the page and try again."). Anything else becomes the
 * screen's own approved fallback, and the code goes to the console for
 * debugging. A 429 always says "Too many attempts. Try again later."
 *
 * Safe in the browser: no server imports.
 */
import { DEMO_TOO_MANY_ATTEMPTS_MESSAGE } from '@/lib/demo';
import { hasForbiddenCharacters } from '@/lib/limits';
import { DEMO_ACCESS_LABELS } from '@/components/settings/demo-access-text';

/** The approved sentence for a 429 anywhere (lib/demo.ts). */
export const TOO_MANY_ATTEMPTS = DEMO_TOO_MANY_ATTEMPTS_MESSAGE;

/**
 * The approved general save failure (Settings → Demo access, text pass
 * 2026-12-18), for a screen that has no save-failure sentence of its own.
 */
export const COULD_NOT_SAVE = DEMO_ACCESS_LABELS.failed;

/**
 * The issue screens' save failure: the issue detail's existing "Could not
 * save — <code>. Your changes are still here; try again." without the code.
 */
export const ISSUE_NOT_SAVED = 'Could not save. Your changes are still here; try again.';

/**
 * The approved restore failure (/projects, Restore; text pass group 10), shared with the GitHub import's "already linked"
 * step, which restores the same archived project.
 */
export const PROJECT_NOT_RESTORED = 'Could not restore this project. Try again.';

/**
 * The existing general load failure (the cross-project inbox's "Failed to
 * load."), for a screen that has no load-failure sentence of its own.
 */
export const LOAD_FAILED = 'Failed to load.';

/**
 * A synopsis (new thread, inline edit) with characters the server refuses
 * (approved by David, 2026-12-21).
 */
export const SYNOPSIS_FORBIDDEN_CHARACTERS =
  'The synopsis cannot contain control or invisible formatting characters.';

/**
 * The server's synopsis rule (POST updates, PATCH synopsis), exactly: line
 * breaks and tabs are allowed, every other character hasForbiddenCharacters
 * names is refused.
 */
export function synopsisHasForbiddenCharacters(synopsis: string): boolean {
  return hasForbiddenCharacters(synopsis.trim().replace(/[\n\r\t]/g, ''));
}

/** The issue screens' sentences (approved by David, 2026-12-21). */
export const ISSUE_TEXT = {
  notClosed: 'Could not close this issue. Try again.',
  notLoaded: 'Could not load this issue. Try again.',
  notCreated: 'Could not create the issue. Your text is still here; try again.',
} as const;

/** The longest server sentence a screen shows; anything longer is not a sentence for the user. */
const MAX_SENTENCE = 300;
/** `invalid_body`, `save_failed_400`: a code, wherever it sits in the text. */
const CODE_WORD = /\b[A-Za-z0-9]+(?:_[A-Za-z0-9]+)+\b/;
/** `HTTP 500`, `(404)`, `status 422`: a status number. */
const STATUS_NUMBER = /\bHTTP\b|\(\s*\d{3}\s*\)|\bstatus\s*:?\s*\d{3}\b/i;
/** Line breaks and other controls: a stack trace or a multi-line dump. */
const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * True when `text` is a plain sentence a user can read: it starts with a
 * capital letter, has a space in it, ends with a full stop, and carries no
 * code, status number or line break.
 */
export function isPlainSentence(text: unknown): text is string {
  if (typeof text !== 'string') return false;
  const t = text.trim();
  return (
    t.length > 0 &&
    t.length <= MAX_SENTENCE &&
    /^[A-Z]/.test(t) &&
    /\s/.test(t) &&
    t.endsWith('.') &&
    !CODE_WORD.test(t) &&
    !STATUS_NUMBER.test(t) &&
    !CONTROL.test(t)
  );
}

/**
 * The text a screen shows for a refusal: "Too many attempts. Try again
 * later." for a 429, the server's text when it is a plain sentence, otherwise
 * the screen's `fallback`.
 */
export function errorText(serverText: unknown, fallback: string, status?: number): string {
  if (status === 429) return TOO_MANY_ATTEMPTS;
  return isPlainSentence(serverText) ? serverText.trim() : fallback;
}

/** The fields a refusal's JSON body may carry a sentence in. */
export interface ErrorBody {
  error?: unknown;
  message?: unknown;
}

/**
 * errorText for a parsed refusal body: its `message` when that is a plain
 * sentence, else its `error`, else `fallback`. The status and code are logged
 * to the console under `where`, for debugging.
 */
export function bodyErrorText(
  body: ErrorBody | null | undefined,
  status: number,
  fallback: string,
  where: string,
): string {
  logRefusal(where, status, body?.error);
  if (status === 429) return TOO_MANY_ATTEMPTS;
  if (isPlainSentence(body?.message)) return body.message.trim();
  return errorText(body?.error, fallback);
}

/** Reads a refused response's JSON body (if any) and returns bodyErrorText for it. */
export async function responseErrorText(res: Response, fallback: string, where: string): Promise<string> {
  const body = (await res.json().catch(() => null)) as ErrorBody | null;
  return bodyErrorText(body, res.status, fallback, where);
}

/** A refusal's status and code, for the console only. */
export function logRefusal(where: string, status: number | string, code?: unknown): void {
  console.error(`[${where}]`, status, typeof code === 'string' ? code : '');
}
