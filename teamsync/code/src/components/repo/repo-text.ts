/**
 * The repo screens' refusal sentences (approved by David, 2026-12-21). A
 * number a sentence states is the server's own constant (lib/limits.ts),
 * never a literal. Codes and statuses go to the console only (error-text.ts).
 */
import { BYTES } from '@/lib/limits';
import { bodyErrorText, logRefusal, type ErrorBody } from '@/components/error-text';
import { megabytes } from '@/components/text-limits';

export const REPO_TEXT = {
  /** The write route refused the path (400 `invalid_path`, its isSafeRepoPath check). */
  invalidPath: "This file name or folder can't be used. Choose another name.",
  /** The content is over BYTES.repoFile (413 `payload_too_large`). */
  tooLarge: `This file is too large to save here. The limit is ${megabytes(BYTES.repoFile)}.`,
  /** Any other save or save-as-new failure. */
  notSaved: 'Could not save the file. Your changes are still here; try again.',
  /** The editor could not read the member's push access. */
  accessUnknown: 'Could not check your access to this repository. Try again.',
  /** Rename: the route refused the new name (400 `invalid_path`). */
  nameRefused: "That name can't be used. Choose another name.",
  /** Rename / Save as new file: the folder already has a file of that name. */
  nameTaken: 'A file with that name already exists.',
  notDeleted: 'Could not delete this file. Try again.',
  notMerged: 'Could not merge the changes. Your changes are still here; try again.',
} as const;

/**
 * What the editor shows for a refused save or save-as-new: the path and size
 * refusals get their own sentence; a plain sentence from the route (a limit
 * template) shows as it is; a 429 is "Too many attempts. Try again later.";
 * anything else is REPO_TEXT.notSaved.
 */
export function repoSaveErrorText(body: ErrorBody | null | undefined, status: number, where: string): string {
  if (body?.error === 'invalid_path') {
    logRefusal(where, status, body.error);
    return REPO_TEXT.invalidPath;
  }
  if (status === 413 || body?.error === 'payload_too_large') {
    logRefusal(where, status, body?.error);
    return REPO_TEXT.tooLarge;
  }
  return bodyErrorText(body, status, REPO_TEXT.notSaved, where);
}
