import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

// Real folders, real links: detectLocalChanges must never scan a folder that
// a link inside TRACKED_PATHS_ROOT leads out of the root to. Folder links are
// junctions, which Windows allows without admin rights (elsewhere 'junction'
// is ignored and a plain symlink is made). Only the database is mocked.

vi.mock('@/lib/db', () => ({
  connectDB: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/models/Snapshot', () => ({
  default: {
    findOne: vi.fn(),
    findOneAndReplace: vi.fn(),
  },
}));

import { connectDB } from '@/lib/db';
import Snapshot from '@/models/Snapshot';
import { detectLocalChanges } from './local-detection';

const mockConnectDB = vi.mocked(connectDB);
const mockFindOne = vi.mocked(Snapshot.findOne);
const mockFindOneAndReplace = vi.mocked(Snapshot.findOneAndReplace);

const PROJECT_ID = '507f1f77bcf86cd799439011';

let base: string;
let root: string;
let outside: string;

/** The file list the job stored for today's snapshot. */
function storedFiles(): string[] {
  const replacement = mockFindOneAndReplace.mock.calls[0][1] as unknown as { files: { path: string }[] };
  return replacement.files.map((f) => f.path.split(path.sep).join('/')).sort();
}

beforeEach(() => {
  vi.clearAllMocks();
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'teamsync-localdet-'));
  root = path.join(base, 'root');
  outside = path.join(base, 'outside');
  fs.mkdirSync(path.join(root, 'app', 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'app', 'src', 'index.ts'), 'export {};');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'environ'), 'JWT_SECRET=do-not-leak');
  process.env.TRACKED_PATHS_ROOT = root;
  // No snapshot from yesterday: the job stores today's and returns [].
  mockFindOne.mockReturnValue({ lean: vi.fn().mockResolvedValue(null) } as never);
  mockFindOneAndReplace.mockResolvedValue({} as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.TRACKED_PATHS_ROOT;
  fs.rmSync(base, { recursive: true, force: true });
});

describe('detectLocalChanges and links', () => {
  it('skips a tracked folder that is a junction inside the root pointing out of it: nothing is scanned or stored', async () => {
    const escape = path.join(root, 'escape');
    fs.symlinkSync(outside, escape, 'junction');

    expect(await detectLocalChanges(PROJECT_ID, escape)).toEqual([]);
    expect(mockConnectDB).not.toHaveBeenCalled();
    expect(mockFindOne).not.toHaveBeenCalled();
    expect(mockFindOneAndReplace).not.toHaveBeenCalled();
  });

  it('skips a tracked folder that does not exist', async () => {
    expect(await detectLocalChanges(PROJECT_ID, path.join(root, 'gone'))).toEqual([]);
    expect(mockFindOneAndReplace).not.toHaveBeenCalled();
  });

  it('scans the real folder of a link that stays inside the root, and keys the snapshot by the stored path', async () => {
    const alias = path.join(root, 'alias');
    fs.symlinkSync(path.join(root, 'app'), alias, 'junction');
    const readdir = vi.spyOn(fs, 'readdirSync');

    await detectLocalChanges(PROJECT_ID, alias);

    // The scan starts at the real folder, not at the link.
    expect(String(readdir.mock.calls[0][0])).toBe(fs.realpathSync.native(path.join(root, 'app')));
    expect(storedFiles()).toEqual(['src/index.ts']);
    const filter = mockFindOneAndReplace.mock.calls[0][0] as unknown as { project_path: string };
    expect(filter.project_path).toBe(alias);
  });

  it('does not follow a junction nested inside a scanned folder out of the root', async () => {
    fs.symlinkSync(outside, path.join(root, 'app', 'escape'), 'junction');

    await detectLocalChanges(PROJECT_ID, path.join(root, 'app'));

    expect(storedFiles()).toEqual(['src/index.ts']);
  });
});
