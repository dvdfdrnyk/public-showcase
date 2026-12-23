import { ObjectId, type GridFSFile } from 'mongodb';
import Account from '@/models/Account';
import Project from '@/models/Project';
import Update from '@/models/Update';
import { deleteFromGridFS, getGridFSBucket } from '@/lib/gridfs';
import { MAX_IMAGES_PER_REPLY } from '@/lib/upload-constants';
import { AVATAR_FILE_URL, isAllowedAvatarUrl } from '@/lib/avatar-url';

/**
 * Per-file authorization for GridFS attachments (`/api/files/:fileId`).
 *
 * A file is only ever reachable through the resource it is attached to. In
 * TeamSync a file is attached to one of two things:
 *   - a reply on a project thread (`Update.replies[].attachments[].file_id`),
 *     uploaded from the reply composer;
 *   - an account's profile picture (`Account.avatar_url === '/api/files/<id>'`),
 *     uploaded from the settings page.
 *
 * Read rule (`canReadFile`): the caller may read the file when
 *   1. they uploaded it (so the composer and settings page can show a fresh
 *      upload before it is attached), or
 *   2. it is the profile picture of the account that uploaded it (profile
 *      pictures are shown next to their owner to every member), or
 *   3. it is attached to a reply, written by the account that uploaded it, on a
 *      thread the caller can read.
 * Anything else, including a file whose reply was deleted, a file on a thread
 * whose project is gone, and an upload that was never attached, is denied.
 *
 * The "written by the account that uploaded it" binding stops a member from
 * laundering access by pasting someone else's file id into their own reply or
 * avatar. The write paths enforce the same thing up front
 * (`resolveOwnedAttachments`, `canUseAsAvatar`), so the binding also holds for
 * any reference stored before those checks existed. Files uploaded before
 * uploads carried `uploaded_by` have no uploader to bind to: they stay readable
 * through a reply or avatar that references them, and are otherwise denied.
 */

const OBJECT_ID_HEX = /^[0-9a-f]{24}$/i;
/** `/api/files/<24hex>`: a stored avatar that is one of our files (lib/avatar-url.ts). */
const FILE_URL = AVATAR_FILE_URL;

/** The canonical URL a stored attachment or avatar uses for a GridFS file. */
export function fileUrl(fileId: string): string {
  return `/api/files/${fileId}`;
}

/** The Account id stamped on the file at upload, or null for older files. */
export function uploaderOf(file: GridFSFile): string | null {
  const raw = file.metadata?.uploaded_by;
  return raw ? String(raw) : null;
}

/**
 * Thread visibility. Every active member can read every project's threads
 * (GET /api/projects/:id/updates and the project page apply no per-user
 * filter; withAuth has already established an active member), so a thread is
 * readable when its project still exists. If projects ever gain membership,
 * this is the one place the file check needs to follow it.
 */
async function canReadAnyThreadProject(projectIds: unknown[]): Promise<boolean> {
  if (projectIds.length === 0) return false;
  return (await Project.exists({ _id: { $in: projectIds } })) !== null;
}

export async function canReadFile(user: { _id: unknown }, file: GridFSFile): Promise<boolean> {
  const userId = String(user._id);
  const fileId = String(file._id);
  const uploader = uploaderOf(file);
  const uploaderId = uploader && OBJECT_ID_HEX.test(uploader) ? new ObjectId(uploader) : null;
  // A stamp that is present but unreadable binds to nobody: deny rather than
  // fall back to the unbound rule for older files.
  if (uploader && !uploaderId) return false;

  // 1. The uploader.
  if (uploaderId && uploader === userId) return true;

  // 2. The uploader's own profile picture.
  const avatarFilter: Record<string, unknown> = { avatar_url: fileUrl(fileId) };
  if (uploaderId) avatarFilter._id = uploaderId;
  if ((await Account.exists(avatarFilter)) !== null) return true;

  // 3. An attachment on a reply the uploader wrote, on a thread the caller can read.
  const replyMatch: Record<string, unknown> = { 'attachments.file_id': fileId };
  if (uploaderId) replyMatch.author_id = uploaderId;
  const threads = await Update.find({ replies: { $elemMatch: replyMatch } }, { project_id: 1 }).lean<
    Array<{ project_id: unknown }>
  >();
  return canReadAnyThreadProject(threads.map((t) => t.project_id));
}

export interface StoredAttachment {
  file_id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  url: string;
}

export type AttachmentCheck =
  | { ok: true; attachments: StoredAttachment[] }
  | { ok: false; status: 400 | 403; error: string };

/**
 * Validates a reply's `attachments` from the request body: each one must name a
 * GridFS file the caller uploaded. Returns the attachments rebuilt from the
 * stored file (name, type, size and canonical URL), so a client cannot store a
 * reference to someone else's file or a made-up URL.
 */
export async function resolveOwnedAttachments(
  user: { _id: unknown },
  raw: unknown,
): Promise<AttachmentCheck> {
  if (raw === undefined || raw === null) return { ok: true, attachments: [] };
  if (!Array.isArray(raw)) return { ok: false, status: 400, error: 'attachments must be an array' };

  const ids: string[] = [];
  for (const item of raw) {
    const id = (item as { file_id?: unknown } | null)?.file_id;
    if (typeof id !== 'string' || !OBJECT_ID_HEX.test(id)) {
      return { ok: false, status: 400, error: 'Invalid attachment' };
    }
    ids.push(id.toLowerCase());
  }
  if (ids.length === 0) return { ok: true, attachments: [] };

  // Each file once, and no more than the composer allows (3): the thread is one
  // Mongo document, so its embedded arrays stay bounded.
  const unique = [...new Set(ids)];
  if (unique.length > MAX_IMAGES_PER_REPLY) {
    return { ok: false, status: 400, error: `at most ${MAX_IMAGES_PER_REPLY} attachments per reply` };
  }
  const files = await getGridFSBucket()
    .find({ _id: { $in: unique.map((id) => new ObjectId(id)) } })
    .toArray();
  const byId = new Map(files.map((f) => [String(f._id), f]));

  const userId = String(user._id);
  const attachments: StoredAttachment[] = [];
  for (const id of unique) {
    const file = byId.get(id);
    if (!file || uploaderOf(file) !== userId) {
      return { ok: false, status: 403, error: 'Forbidden' };
    }
    attachments.push({
      file_id: id,
      filename: file.filename,
      mime_type: (file.metadata?.contentType as string | undefined) ?? 'application/octet-stream',
      size_bytes: file.length,
      url: fileUrl(id),
    });
  }
  return { ok: true, attachments };
}

/**
 * Deletes the given files from storage, except any that a reply attachment or
 * a profile picture still references. Call it after the caller's own reference
 * is gone (for a deleted reply: after its attachments are cleared), so that
 * reference doesn't keep the file alive. Returns the ids it deleted.
 */
export async function deleteUnreferencedFiles(fileIds: string[]): Promise<string[]> {
  const ids = [...new Set(fileIds.filter((id) => typeof id === 'string' && OBJECT_ID_HEX.test(id)))];
  if (ids.length === 0) return [];

  const [threads, accounts] = await Promise.all([
    Update.find({ 'replies.attachments.file_id': { $in: ids } }, { 'replies.attachments.file_id': 1 }).lean<
      Array<{ replies?: Array<{ attachments?: Array<{ file_id?: string }> }> }>
    >(),
    Account.find({ avatar_url: { $in: ids.map(fileUrl) } }, { avatar_url: 1 }).lean<
      Array<{ avatar_url?: string | null }>
    >(),
  ]);

  const stillUsed = new Set<string>();
  for (const thread of threads) {
    for (const reply of thread.replies ?? []) {
      for (const attachment of reply.attachments ?? []) {
        if (attachment.file_id) stillUsed.add(attachment.file_id);
      }
    }
  }
  for (const account of accounts) {
    const match = account.avatar_url ? FILE_URL.exec(account.avatar_url) : null;
    if (match) stillUsed.add(match[1]);
  }

  const unreferenced = ids.filter((id) => !stillUsed.has(id));
  await deleteFromGridFS(unreferenced);
  return unreferenced;
}

// The picture's shape (null, one of our files, or a GitHub avatar) is
// lib/avatar-url.ts, shared with Settings; re-exported for the server code
// that already imports it from here.
export { isAllowedAvatarUrl, isGitHubAvatarUrl } from '@/lib/avatar-url';

/**
 * Whether `avatarUrl` may be saved as `targetAccountId`'s profile picture by
 * `user`. Re-saving the account's current picture is always allowed, even one
 * stored before the shape rule (Settings sends the picture with every save).
 * Any other value must pass isAllowedAvatarUrl, and only values that point at
 * one of our files need a further check (a GitHub avatar never grants access
 * to a file): a new file must have been uploaded by the caller and must be for
 * the caller's own account, which is what the read rule binds to.
 */
export async function canUseAsAvatar(
  user: { _id: unknown },
  targetAccountId: string,
  currentAvatarUrl: string | null | undefined,
  avatarUrl: unknown,
): Promise<boolean> {
  if (avatarUrl === currentAvatarUrl && avatarUrl !== undefined) return true;
  if (!isAllowedAvatarUrl(avatarUrl)) return false;
  if (avatarUrl === null) return true;
  const match = FILE_URL.exec(avatarUrl);
  if (!match) return true;

  const userId = String(user._id);
  if (targetAccountId !== userId) return false;
  const files = await getGridFSBucket()
    .find({ _id: new ObjectId(match[1]) })
    .toArray();
  return files.length > 0 && uploaderOf(files[0]) === userId;
}
