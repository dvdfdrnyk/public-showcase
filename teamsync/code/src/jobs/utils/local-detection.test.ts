import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import path from 'path';

// Mock fs before importing the module under test. realpathSync.native is what
// lib/tracked-paths.ts realPathInsideRoot calls: here every path is its own
// real path (no links). Real links are covered in local-detection.links.test.ts.
vi.mock('fs', async () => {
  const path = await import('path');
  return {
    default: {
      existsSync: vi.fn(),
      readdirSync: vi.fn(),
      statSync: vi.fn(),
      realpathSync: { native: (p: string) => path.resolve(p) },
    },
  };
});

// Mock connectDB
vi.mock('@/lib/db', () => ({
  connectDB: vi.fn().mockResolvedValue(undefined),
}));

// Mock Snapshot model
vi.mock('@/models/Snapshot', () => ({
  default: {
    findOne: vi.fn(),
    findOneAndReplace: vi.fn(),
  },
}));

// Mock mongoose for ObjectId
vi.mock('mongoose', async (importOriginal) => {
  const actual = await importOriginal<typeof import('mongoose')>();
  return {
    ...actual,
    default: {
      ...actual.default,
      Types: {
        ObjectId: class MockObjectId {
          constructor(public id: string) {}
          toString() { return this.id; }
        },
      },
    },
  };
});

import fs from 'fs';
import Snapshot from '@/models/Snapshot';
import { detectLocalChanges } from './local-detection';

const mockFs = vi.mocked(fs);
const mockSnapshotFindOne = vi.mocked(Snapshot.findOne);
const mockSnapshotFindOneAndReplace = vi.mocked(Snapshot.findOneAndReplace);

const PROJECT_ID = '507f1f77bcf86cd799439011';
const DIR_PATH = '/some/project';

afterEach(() => {
  delete process.env.TRACKED_PATHS_ROOT;
});

beforeEach(() => {
  vi.clearAllMocks();
  // The filesystem root: DIR_PATH is inside it (lib/tracked-paths.ts).
  process.env.TRACKED_PATHS_ROOT = path.resolve('/');
  // Default: path exists
  mockFs.existsSync.mockReturnValue(true);
  // Default: empty dir scan
  mockFs.readdirSync.mockReturnValue([]);
  // Default: upsert resolves
  mockSnapshotFindOneAndReplace.mockReturnValue({
    then: vi.fn(),
    catch: vi.fn(),
    exec: vi.fn().mockResolvedValue({}),
  } as never);
  // Make findOneAndReplace awaitable
  mockSnapshotFindOneAndReplace.mockResolvedValue({} as never);
});

describe('detectLocalChanges', () => {
  it('returns [] when no previous snapshot exists for the projectId', async () => {
    mockSnapshotFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue(null),
    } as never);

    const result = await detectLocalChanges(PROJECT_ID, DIR_PATH);
    expect(result).toEqual([]);
  });

  it('returns FileChange[] with action "added" for files present in new snapshot but not in old', async () => {
    // Previous snapshot has no files
    mockSnapshotFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        files: [],
      }),
    } as never);

    // Current scan finds one file
    mockFs.readdirSync.mockReturnValue([
      { name: 'new-file.ts', isDirectory: () => false, isFile: () => true },
    ] as never);
    mockFs.statSync.mockReturnValue({ mtimeMs: 1000, size: 500 } as never);

    const result = await detectLocalChanges(PROJECT_ID, DIR_PATH);
    expect(result).toHaveLength(1);
    expect(result[0].action).toBe('added');
    expect(result[0].contributor_id).toBeNull();
    expect(result[0].contributor_name).toBeNull();
  });

  it('returns FileChange[] with action "modified" for files with changed mtimes between snapshots', async () => {
    mockSnapshotFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        files: [{ path: 'existing.ts', mtime: 1000, size: 500 }],
      }),
    } as never);

    mockFs.readdirSync.mockReturnValue([
      { name: 'existing.ts', isDirectory: () => false, isFile: () => true },
    ] as never);
    // Different mtime = modified
    mockFs.statSync.mockReturnValue({ mtimeMs: 2000, size: 500 } as never);

    const result = await detectLocalChanges(PROJECT_ID, DIR_PATH);
    expect(result).toHaveLength(1);
    expect(result[0].action).toBe('modified');
    expect(result[0].path).toBe('existing.ts');
  });

  it('returns FileChange[] with action "deleted" for files present in old snapshot but not in new', async () => {
    mockSnapshotFindOne.mockReturnValue({
      lean: vi.fn().mockResolvedValue({
        files: [{ path: 'old-file.ts', mtime: 1000, size: 500 }],
      }),
    } as never);

    // Current scan finds nothing
    mockFs.readdirSync.mockReturnValue([]);

    const result = await detectLocalChanges(PROJECT_ID, DIR_PATH);
    expect(result).toHaveLength(1);
    expect(result[0].action).toBe('deleted');
    expect(result[0].path).toBe('old-file.ts');
  });
});
