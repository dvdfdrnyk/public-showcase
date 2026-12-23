import { connectDB } from '@/lib/db';
import { isDemoMode } from '@/lib/demo';
import { getGridFSBucket } from '@/lib/gridfs';
import { deleteUnreferencedFiles } from '@/lib/file-access';
import { KEEP } from '@/lib/limits';
import Account from '@/models/Account';
import Project from '@/models/Project';
import Update from '@/models/Update';

/**
 * The daily upload sweep (jobs/scheduler.ts): removes the images that were
 * uploaded more than KEEP.unattachedUploadMs ago and that nothing uses. An
 * upload that is never attached (a reply that failed to post, a profile
 * picture that was replaced or never saved) would otherwise stay forever and
 * count toward its uploader's storage quota (api/files/route.ts).
 *
 * A file is in use, and kept, when any of these names its id:
 *   - a reply's attachment (`Update.replies.attachments.file_id`);
 *   - an account's profile picture (`Account.avatar_url`, `/api/files/<id>`);
 *   - any text the app stores and shows as markdown, where an image is
 *     `![](attachment:<id>)` (the reply composer) or `/api/files/<id>` (pasted):
 *     a project's body and description and its tasks, a thread's body, synopsis
 *     and earlier synopses, and every reply's body.
 * The text check is deliberately loose: any 24-hex-digit run in that text that
 * equals a file's id keeps the file, whatever surrounds it.
 *
 * Text that lives outside this database (repository files and issues on
 * GitHub) is not read. A file named only there is readable by its uploader
 * alone anyway (lib/file-access.ts), so the app never showed it to anyone else.
 *
 * Anything younger than the grace period is never touched, whatever references
 * it. Every reference is read before anything is deleted, so a failed read
 * removes nothing, and the attachment and avatar check runs once more
 * immediately before the delete (deleteUnreferencedFiles).
 *
 * Not in the demo copy: it has no file storage (uploads are blocked there),
 * and the scheduler doesn't run in it.
 */

export interface UploadSweepResult {
  /** Files old enough to be checked. */
  checked: number;
  /** Of those, the ids found in use. */
  inUse: number;
  /** The ids removed. */
  removed: string[];
  /** Why nothing ran, if nothing did. */
  skipped?: 'demo';
}

/** A run of exactly 24 hex digits, as an ObjectId's id is written. */
const HEX_ID = /[0-9a-fA-F]{24}/g;
/** For the database prefilter (no global flag: a query regex). */
const HAS_HEX_ID = /[0-9a-fA-F]{24}/;

/** The markdown text paths of each collection that can show an uploaded image. */
const PROJECT_TEXT_PATHS = [
  'project_body',
  'description',
  'todos.text',
  'todos.subtodos.text',
  'todos.children.text',
  'todos.children.subtodos.text',
] as const;
const UPDATE_TEXT_PATHS = ['body', 'synopsis', 'synopsis_history.body', 'replies.body'] as const;

/** Adds every 24-hex run in `value` (a string, or strings nested in arrays and objects) to `into`, lower-cased. */
function collectHexIds(value: unknown, into: Set<string>): void {
  if (typeof value === 'string') {
    for (const match of value.matchAll(HEX_ID)) into.add(match[0].toLowerCase());
  } else if (Array.isArray(value)) {
    for (const item of value) collectHexIds(item, into);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectHexIds(item, into);
  }
}

/** Every file id the database's text, attachments and avatars name, lower-cased. */
async function idsInUse(): Promise<Set<string>> {
  const used = new Set<string>();

  // Reply attachments.
  const withAttachments = Update.find(
    { 'replies.attachments.file_id': { $exists: true } },
    { 'replies.attachments.file_id': 1 },
  ).lean().cursor();
  for await (const thread of withAttachments) {
    for (const reply of (thread as { replies?: Array<{ attachments?: Array<{ file_id?: unknown }> }> }).replies ?? []) {
      for (const attachment of reply.attachments ?? []) {
        if (typeof attachment.file_id === 'string') used.add(attachment.file_id.toLowerCase());
      }
    }
  }

  // Profile pictures.
  const avatars = await Account.find({ avatar_url: { $regex: /api\/files\//i } }, { avatar_url: 1 }).lean();
  for (const account of avatars) collectHexIds((account as { avatar_url?: unknown }).avatar_url, used);

  // Markdown text: only documents whose text holds a 24-hex run at all.
  const projectText = Project.find(
    { $or: PROJECT_TEXT_PATHS.map((path) => ({ [path]: HAS_HEX_ID })) },
    Object.fromEntries(PROJECT_TEXT_PATHS.map((path) => [path, 1])),
  ).lean().cursor();
  for await (const project of projectText) {
    const { _id: _ignored, ...text } = project as Record<string, unknown>;
    collectHexIds(text, used);
  }
  const updateText = Update.find(
    { $or: UPDATE_TEXT_PATHS.map((path) => ({ [path]: HAS_HEX_ID })) },
    Object.fromEntries(UPDATE_TEXT_PATHS.map((path) => [path, 1])),
  ).lean().cursor();
  for await (const thread of updateText) {
    const { _id: _ignored, ...text } = thread as Record<string, unknown>;
    collectHexIds(text, used);
  }

  return used;
}

/**
 * Removes the uploads older than KEEP.unattachedUploadMs that nothing uses.
 * `now` is for tests.
 */
export async function sweepUnattachedUploads(now: Date = new Date()): Promise<UploadSweepResult> {
  if (isDemoMode()) return { checked: 0, inUse: 0, removed: [], skipped: 'demo' };
  await connectDB();

  const cutoff = new Date(now.getTime() - KEEP.unattachedUploadMs);
  const old = await getGridFSBucket()
    .find({ uploadDate: { $lt: cutoff } }, { projection: { _id: 1 } })
    .toArray();
  if (old.length === 0) return { checked: 0, inUse: 0, removed: [] };

  const used = await idsInUse();
  const ids = old.map((file) => String(file._id).toLowerCase());
  const unused = ids.filter((id) => !used.has(id));
  // Checks attachments and avatars once more, then deletes what is still unused.
  const removed = unused.length > 0 ? await deleteUnreferencedFiles(unused) : [];

  console.log(
    `[upload-sweep] checked ${ids.length} uploads older than ${KEEP.unattachedUploadMs / 3_600_000} h: ` +
      `${ids.length - unused.length} in use, removed ${removed.length}`,
  );
  return { checked: ids.length, inUse: ids.length - unused.length, removed };
}

/** The scheduler's entry point. */
export async function runUploadSweep(): Promise<void> {
  await sweepUnattachedUploads();
}
