import { GridFSBucket, ObjectId } from "mongodb";
import mongoose from "mongoose";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { assertNotDemo } from "./demo";
// import { MAX_IMAGE_SIZE_BYTES, MAX_IMAGES_PER_REPLY } from "./upload-constants"

export { MAX_IMAGE_SIZE_BYTES, MAX_IMAGES_PER_REPLY } from "./upload-constants";

export function getGridFSBucket(): GridFSBucket {
  // One bucket holds every upload on the default connection, outside any
  // access code's database, so the demo copy has no file storage.
  assertNotDemo("File storage");
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB not connected");
  return new GridFSBucket(db, { bucketName: "attachments" });
}

/** The files collection of the `attachments` bucket. */
function filesCollection() {
  assertNotDemo("File storage");
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB not connected");
  return db.collection("attachments.files");
}

// Built once per database (remembered on the database object, as
// lib/model-indexes.ts does): the quota sums one account's files on every upload.
const UPLOADER_INDEX = Symbol.for("teamsync.gridfs-uploader-index");
function ensureUploaderIndex(): Promise<unknown> {
  const files = filesCollection();
  const db = mongoose.connection.db as unknown as { [UPLOADER_INDEX]?: Promise<unknown> };
  db[UPLOADER_INDEX] ??= files.createIndex({ "metadata.uploaded_by": 1 }).catch((err) => {
    // The sum still works without it, only slower; try again next upload.
    delete db[UPLOADER_INDEX];
    console.error("[gridfs] could not build the uploader index:", err instanceof Error ? err.message : err);
  });
  return db[UPLOADER_INDEX];
}

/**
 * The bytes an account's uploads take: the sum of the lengths of every file
 * stamped `uploaded_by` it, attached or not (an unattached one counts until
 * the upload sweep removes it, jobs/upload-sweep.ts). Files from before
 * uploads carried `uploaded_by` count toward no one.
 */
export async function storedBytesOf(uploadedBy: ObjectId | string): Promise<number> {
  await ensureUploaderIndex();
  const [row] = await filesCollection()
    .aggregate<{ bytes: number }>([
      { $match: { "metadata.uploaded_by": new ObjectId(String(uploadedBy)) } },
      { $group: { _id: null, bytes: { $sum: "$length" } } },
    ])
    .toArray();
  return row?.bytes ?? 0;
}

export interface UploadResult {
  file_id: string;
  url: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
}

export async function deleteFromGridFS(fileIds: string[]): Promise<void> {
  if (fileIds.length === 0) return;
  const bucket = getGridFSBucket();
  await Promise.allSettled(
    fileIds.map((id) => {
      try {
        return bucket.delete(new ObjectId(id));
      } catch {
        return Promise.resolve(); // skip malformed IDs
      }
    }),
  );
}

/**
 * Stores an upload in GridFS. `uploadedBy` (the caller's Account id) is stamped
 * on the file's metadata as `uploaded_by`: the per-file read check in
 * lib/file-access.ts uses it to let the uploader see a file that is not yet
 * attached to anything, and to make sure a reply or avatar only grants access
 * to a file its own author uploaded.
 */
export async function uploadToGridFS(
  buffer: Buffer,
  filename: string,
  mimeType: string,
  uploadedBy: ObjectId | string,
): Promise<UploadResult> {
  const bucket = getGridFSBucket();
  const readable = Readable.from(buffer);
  const uploadStream = bucket.openUploadStream(filename, {
    metadata: { contentType: mimeType, uploaded_by: new ObjectId(String(uploadedBy)) },
  });

  try {
    await pipeline(readable, uploadStream);
  } catch (err) {
    uploadStream.abort();
    throw err;
  }

  const file_id = uploadStream.id.toString();
  return {
    file_id,
    url: `/api/files/${file_id}`,
    filename,
    mime_type: mimeType,
    size_bytes: buffer.byteLength,
  };
}
