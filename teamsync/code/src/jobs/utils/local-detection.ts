import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Snapshot, { SnapshotFile } from '@/models/Snapshot';
import { FileChange } from './git-detection';
import { isSafeTrackedPath, realPathInsideRoot } from '@/lib/tracked-paths';

/** A project folder is a checkout, not a disk: stop listing after this many files. */
export const MAX_SNAPSHOT_FILES = 20_000;

function walkDir(dirPath: string, baseDir: string, files: SnapshotFile[] = []): SnapshotFile[] {
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (files.length >= MAX_SNAPSHOT_FILES) break;
      const fullPath = path.join(dirPath, entry.name);
      const relPath = path.relative(baseDir, fullPath);
      // Skip .git, node_modules, hidden dirs. Symlinks are neither, so never followed.
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      if (entry.isDirectory()) {
        walkDir(fullPath, baseDir, files);
      } else if (entry.isFile()) {
        try {
          const stat = fs.statSync(fullPath);
          files.push({ path: relPath, mtime: stat.mtimeMs, size: stat.size });
        } catch {
          // file disappeared during scan — skip
        }
      }
    }
  } catch {
    // directory not readable — return empty
  }
  return files;
}

export async function detectLocalChanges(
  projectId: string,
  dirPath: string,
): Promise<FileChange[]> {
  // A member set this path; re-check it (older documents were never validated).
  if (!isSafeTrackedPath({ path: dirPath, type: 'local', branch: null })) return [];
  // Scan the folder the path really names (links resolved), and only when that
  // folder is inside TRACKED_PATHS_ROOT: a link that leads out of the root is
  // skipped, like a folder that does not exist. Snapshots stay keyed by the
  // stored path, so a project's history is unchanged.
  const realDir = realPathInsideRoot(dirPath);
  if (!realDir) return [];

  await connectDB();

  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  // Load previous snapshot (yesterday's)
  const prevSnapshot = await Snapshot.findOne({
    project_id: new mongoose.Types.ObjectId(projectId),
    project_path: dirPath,
    snapshot_date: yesterday,
  }).lean();

  // Scan current filesystem state
  const currentFiles = walkDir(realDir, realDir);

  // Upsert today's snapshot regardless of whether we find changes
  await Snapshot.findOneAndReplace(
    {
      project_id: new mongoose.Types.ObjectId(projectId),
      project_path: dirPath,
      snapshot_date: today,
    },
    {
      project_id: new mongoose.Types.ObjectId(projectId),
      project_path: dirPath,
      snapshot_date: today,
      files: currentFiles,
    },
    { upsert: true, new: true },
  );

  // First run — no previous snapshot to compare against
  if (!prevSnapshot) return [];

  const oldMap = new Map<string, SnapshotFile>(prevSnapshot.files.map((f: SnapshotFile) => [f.path, f]));
  const newMap = new Map<string, SnapshotFile>(currentFiles.map((f) => [f.path, f]));

  const changes: FileChange[] = [];

  // Added and modified
  for (const [filePath, newFile] of newMap) {
    const oldFile = oldMap.get(filePath);
    if (!oldFile) {
      changes.push({ path: filePath, action: 'added', lines_changed: null, contributor_id: null, contributor_name: null });
    } else if (oldFile.mtime !== newFile.mtime) {
      changes.push({ path: filePath, action: 'modified', lines_changed: null, contributor_id: null, contributor_name: null });
    }
  }

  // Deleted
  for (const filePath of oldMap.keys()) {
    if (!newMap.has(filePath)) {
      changes.push({ path: filePath, action: 'deleted', lines_changed: null, contributor_id: null, contributor_name: null });
    }
  }

  return changes;
}
