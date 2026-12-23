import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  readAllChangelogs,
  readChangelogNarrative,
  readChangelogVersion,
  sortChangelogEntries,
} from './changelog-ingest';

let repo: string;

function changelogDir(): string {
  return path.join(repo, '.teamsync', 'changelog');
}

function writeBucket(name: string, content: string): void {
  const dir = changelogDir();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), content);
}

// Mirrors the exact shape `.claude/teamsync/changelog.cjs` render() emits.
function rendered(heading: string, body: string): string {
  return `# Changelog — ${heading}\n\n${body}\n`;
}

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'teamsync-cl-'));
  // The readers only open folders inside TRACKED_PATHS_ROOT (lib/tracked-paths.ts).
  process.env.TRACKED_PATHS_ROOT = repo;
});

afterEach(() => {
  delete process.env.TRACKED_PATHS_ROOT;
  fs.rmSync(repo, { recursive: true, force: true });
});

describe('folders outside TRACKED_PATHS_ROOT', () => {
  it('are never read, and nothing is read when no root is set', () => {
    writeBucket('2026-11-09.md', rendered('Week of 2026-11-09', '## Added\n- Shipped the thing'));
    expect(readChangelogNarrative(repo)).not.toBeNull();
    expect(readAllChangelogs(repo)).toHaveLength(1);

    process.env.TRACKED_PATHS_ROOT = path.join(repo, 'elsewhere');
    expect(readChangelogNarrative(repo)).toBeNull();
    expect(readAllChangelogs(repo)).toEqual([]);

    delete process.env.TRACKED_PATHS_ROOT;
    expect(readChangelogNarrative(repo)).toBeNull();
    expect(readChangelogVersion(repo)).toBeNull();
    expect(readAllChangelogs(repo)).toEqual([]);
  });
});

// ─── Links never lead the readers out of TRACKED_PATHS_ROOT ────────────────
//
// Folder links are junctions, which Windows allows without admin rights
// (elsewhere 'junction' is ignored and a plain symlink is made). File symlinks
// need Developer Mode on Windows, so those cases are skipped when the probe
// gets EPERM; the simulated case below covers the same check everywhere.

function fileSymlinksWork(): boolean {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'teamsync-n3-probe-'));
  try {
    fs.writeFileSync(path.join(dir, 'target'), '');
    fs.symlinkSync(path.join(dir, 'target'), path.join(dir, 'link'), 'file');
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EPERM') return false;
    throw err;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const FILE_SYMLINKS = fileSymlinksWork();

describe('links out of TRACKED_PATHS_ROOT', () => {
  let root: string;
  let outside: string;
  const SECRET = rendered('Week of 2026-11-09', '## Added\n- JWT_SECRET=do-not-leak');
  const REAL = rendered('Week of 2026-11-01', '## Added\n- The real entry');

  function bucketIn(dir: string, name: string, content: string): void {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }

  function expectNothingRead(repoPath: string): void {
    expect(readChangelogNarrative(repoPath)).toBeNull();
    expect(readChangelogVersion(repoPath)).toBeNull();
    expect(readAllChangelogs(repoPath)).toEqual([]);
  }

  beforeEach(() => {
    // `repo` (made above) is the scratch base; the root and the outside folder sit in it.
    root = path.join(repo, 'root');
    outside = path.join(repo, 'outside');
    fs.mkdirSync(root);
    fs.mkdirSync(outside);
    process.env.TRACKED_PATHS_ROOT = root;
  });

  it('reads a checkout inside the root, also through a link that stays inside it', () => {
    bucketIn(path.join(root, 'app', '.teamsync', 'changelog'), '2026-11-01.md', REAL);
    fs.symlinkSync(path.join(root, 'app'), path.join(root, 'alias'), 'junction');
    expect(readChangelogNarrative(path.join(root, 'app'))).toBe('## Added\n- The real entry');
    expect(readChangelogNarrative(path.join(root, 'alias'))).toBe('## Added\n- The real entry');
    expect(readAllChangelogs(path.join(root, 'alias'))).toHaveLength(1);
  });

  it('does not read a checkout that is a junction inside the root pointing out of it', () => {
    bucketIn(path.join(outside, 'app', '.teamsync', 'changelog'), '2026-11-09.md', SECRET);
    fs.symlinkSync(path.join(outside, 'app'), path.join(root, 'app'), 'junction');
    expectNothingRead(path.join(root, 'app'));
  });

  it('does not read a .teamsync/changelog folder that is a junction pointing out of the root', () => {
    bucketIn(path.join(outside, 'changelog'), '2026-11-09.md', SECRET);
    fs.mkdirSync(path.join(root, 'app', '.teamsync'), { recursive: true });
    fs.symlinkSync(path.join(outside, 'changelog'), path.join(root, 'app', '.teamsync', 'changelog'), 'junction');
    expectNothingRead(path.join(root, 'app'));
  });

  it.skipIf(!FILE_SYMLINKS)('does not read a bucket file that is a symlink, even one to a file inside the root', () => {
    const dir = path.join(root, 'app', '.teamsync', 'changelog');
    bucketIn(dir, '2026-11-01.md', REAL);
    fs.writeFileSync(path.join(outside, 'environ'), SECRET);
    fs.writeFileSync(path.join(root, 'notes.md'), SECRET);
    fs.symlinkSync(path.join(outside, 'environ'), path.join(dir, '2026-11-09.md'), 'file');
    fs.symlinkSync(path.join(root, 'notes.md'), path.join(dir, '2026-11-10.md'), 'file');

    // The newer link buckets neither count nor hide the older real one.
    expect(readChangelogNarrative(path.join(root, 'app'))).toBe('## Added\n- The real entry');
    expect(readChangelogVersion(path.join(root, 'app'))).toEqual({ bucket: '2026-11-01', kind: 'date' });
    expect(readAllChangelogs(path.join(root, 'app')).map((e) => e.bucket)).toEqual(['2026-11-01']);
  });

  it('does not read a bucket file the filesystem reports as a link (simulated, runs without file-symlink rights)', () => {
    const dir = path.join(root, 'app', '.teamsync', 'changelog');
    bucketIn(dir, '2026-11-01.md', REAL);
    bucketIn(dir, '2026-11-09.md', SECRET);
    const realLstat = fs.lstatSync;
    const linkStats = { isFile: () => false, isSymbolicLink: () => true, isDirectory: () => false, mtimeMs: 0 };
    const spy = vi.spyOn(fs, 'lstatSync').mockImplementation(((p: fs.PathLike, opts?: fs.StatSyncOptions) =>
      path.basename(String(p)) === '2026-11-09.md' ? linkStats : realLstat(p, opts)) as never);
    try {
      expect(readChangelogNarrative(path.join(root, 'app'))).toBe('## Added\n- The real entry');
      expect(readChangelogVersion(path.join(root, 'app'))).toEqual({ bucket: '2026-11-01', kind: 'date' });
      expect(readAllChangelogs(path.join(root, 'app')).map((e) => e.bucket)).toEqual(['2026-11-01']);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('readChangelogNarrative', () => {
  it('returns null when there is no .teamsync/changelog dir (never throws)', () => {
    expect(readChangelogNarrative(repo)).toBeNull();
  });

  it('returns null for empty/blank repoPath', () => {
    expect(readChangelogNarrative('')).toBeNull();
    expect(readChangelogNarrative('   ')).toBeNull();
  });

  it('returns null when the dir has only non-bucket files (README.md)', () => {
    writeBucket('README.md', '# The changelog convention\n\n- not a bucket\n');
    expect(readChangelogNarrative(repo)).toBeNull();
  });

  it('reads a single date bucket, stripping the H1 title and returning the body', () => {
    writeBucket('2026-07-06.md', rendered('Week of 2026-07-06', '## Added\n- Dark mode'));
    expect(readChangelogNarrative(repo)).toBe('## Added\n- Dark mode');
  });

  it('returns null when the newest bucket has a heading but no bullets (empty)', () => {
    writeBucket('2026-07-06.md', '# Changelog — Week of 2026-07-06\n');
    expect(readChangelogNarrative(repo)).toBeNull();
  });

  it('keeps H2 section headings while stripping only the leading H1', () => {
    writeBucket(
      '2026-07-06.md',
      rendered('Week of 2026-07-06', '## Added\n- One\n\n## Fixed\n- Two'),
    );
    expect(readChangelogNarrative(repo)).toBe('## Added\n- One\n\n## Fixed\n- Two');
  });

  it('normalizes CRLF line endings', () => {
    writeBucket('2026-07-06.md', '# Changelog — Week of 2026-07-06\r\n\r\n## Added\r\n- CRLF bullet\r\n');
    expect(readChangelogNarrative(repo)).toBe('## Added\n- CRLF bullet');
  });

  it('picks the newest date bucket among several', () => {
    writeBucket('2026-07-01.md', rendered('Week of 2026-07-01', '## Added\n- Old'));
    writeBucket('2026-07-08.md', rendered('Week of 2026-07-08', '## Added\n- New'));
    expect(readChangelogNarrative(repo)).toBe('## Added\n- New');
  });

  it('picks the highest version bucket using numeric (not lexical) compare', () => {
    writeBucket('v2.0.4.md', rendered('v2.0.4', '## Added\n- Older'));
    writeBucket('v2.0.10.md', rendered('v2.0.10', '## Added\n- Newer'));
    // Lexical sort would rank "2.0.4" > "2.0.10"; numeric must pick 2.0.10.
    expect(readChangelogNarrative(repo)).toBe('## Added\n- Newer');
  });

  it('handles date buckets carrying an optional label', () => {
    writeBucket('2026-07-06-mvp.md', rendered('Week of 2026-07-06 — mvp', '## Changed\n- Labeled bucket'));
    expect(readChangelogNarrative(repo)).toBe('## Changed\n- Labeled bucket');
  });

  it('ranks a version bucket above a date bucket in a mixed dir', () => {
    writeBucket('2026-07-08.md', rendered('Week of 2026-07-08', '## Added\n- From date bucket'));
    writeBucket('v2.0.5.md', rendered('v2.0.5', '## Added\n- From version bucket'));
    expect(readChangelogNarrative(repo)).toBe('## Added\n- From version bucket');
  });
});

// E-11 P5 (v2.0.6): the header "current changelog version" derivation.
describe('readChangelogVersion', () => {
  it('returns null when there is no changelog dir / blank path (never throws)', () => {
    expect(readChangelogVersion(repo, 'version')).toBeNull();
    expect(readChangelogVersion('', 'date')).toBeNull();
  });

  it('returns the newest version bucket (numeric compare) with kind for version mode', () => {
    writeBucket('v2.0.4.md', rendered('v2.0.4', '## Added\n- Old'));
    writeBucket('v2.0.10.md', rendered('v2.0.10', '## Added\n- New'));
    expect(readChangelogVersion(repo, 'version')).toEqual({ bucket: 'v2.0.10', kind: 'version' });
  });

  it('returns the latest date bucket with kind for date mode', () => {
    writeBucket('2026-07-01.md', rendered('Week of 2026-07-01', '## Added\n- Old'));
    writeBucket('2026-07-08.md', rendered('Week of 2026-07-08', '## Added\n- New'));
    expect(readChangelogVersion(repo, 'date')).toEqual({ bucket: '2026-07-08', kind: 'date' });
  });

  it('is mode-aware in a mixed dir: version mode prefers the version bucket', () => {
    writeBucket('2026-07-08.md', rendered('Week of 2026-07-08', '## Added\n- date'));
    writeBucket('v2.0.5.md', rendered('v2.0.5', '## Added\n- version'));
    expect(readChangelogVersion(repo, 'version')).toEqual({ bucket: 'v2.0.5', kind: 'version' });
  });

  it('is mode-aware in a mixed dir: date mode prefers the date bucket', () => {
    writeBucket('2026-07-08.md', rendered('Week of 2026-07-08', '## Added\n- date'));
    writeBucket('v2.0.5.md', rendered('v2.0.5', '## Added\n- version'));
    expect(readChangelogVersion(repo, 'date')).toEqual({ bucket: '2026-07-08', kind: 'date' });
  });

  it('falls back to the other class when the preferred one is empty', () => {
    // version-mode project but only date buckets exist → still surfaces one.
    writeBucket('2026-07-06.md', rendered('Week of 2026-07-06', '## Added\n- only date'));
    expect(readChangelogVersion(repo, 'version')).toEqual({ bucket: '2026-07-06', kind: 'date' });
  });

  it('preserves an optional label suffix in the bucket key', () => {
    writeBucket('2026-07-06-mvp.md', rendered('Week of 2026-07-06 — mvp', '## Changed\n- labeled'));
    expect(readChangelogVersion(repo, 'date')).toEqual({ bucket: '2026-07-06-mvp', kind: 'date' });
  });
});

// v2.0.6: the project-detail Changelogs tab reads ALL buckets, newest-first, with content.
describe('readAllChangelogs', () => {
  it('returns [] when there is no changelog dir / blank path (never throws)', () => {
    expect(readAllChangelogs(repo)).toEqual([]);
    expect(readAllChangelogs('')).toEqual([]);
    expect(readAllChangelogs('   ')).toEqual([]);
  });

  it('excludes non-bucket files (README.md)', () => {
    writeBucket('README.md', '# The changelog convention\n\n- not a bucket\n');
    expect(readAllChangelogs(repo)).toEqual([]);
  });

  it('returns a single bucket with its raw markdown content + kind', () => {
    writeBucket('v2.0.5.md', rendered('v2.0.5', '## Added\n- Thing'));
    const all = readAllChangelogs(repo);
    expect(all).toHaveLength(1);
    expect(all[0]).toEqual({
      bucket: 'v2.0.5',
      kind: 'version',
      content: '# Changelog — v2.0.5\n\n## Added\n- Thing\n',
    });
  });

  it('sorts version buckets newest-first using numeric (not lexical) compare', () => {
    writeBucket('v2.0.4.md', rendered('v2.0.4', '## Added\n- Older'));
    writeBucket('v2.0.10.md', rendered('v2.0.10', '## Added\n- Newer'));
    writeBucket('v2.1.0.md', rendered('v2.1.0', '## Added\n- Newest'));
    expect(readAllChangelogs(repo).map((c) => c.bucket)).toEqual(['v2.1.0', 'v2.0.10', 'v2.0.4']);
  });

  it('sorts date buckets newest-first', () => {
    writeBucket('2026-07-01.md', rendered('Week of 2026-07-01', '## Added\n- Old'));
    writeBucket('2026-07-08.md', rendered('Week of 2026-07-08', '## Added\n- New'));
    expect(readAllChangelogs(repo).map((c) => c.bucket)).toEqual(['2026-07-08', '2026-07-01']);
  });

  it('ranks version buckets above date buckets in a mixed dir', () => {
    writeBucket('2026-07-08.md', rendered('Week of 2026-07-08', '## Added\n- date'));
    writeBucket('v2.0.5.md', rendered('v2.0.5', '## Added\n- version'));
    expect(readAllChangelogs(repo).map((c) => c.bucket)).toEqual(['v2.0.5', '2026-07-08']);
  });

  it('normalizes CRLF content to LF', () => {
    writeBucket('2026-07-06.md', '# Changelog — Week\r\n\r\n## Added\r\n- CRLF\r\n');
    expect(readAllChangelogs(repo)[0].content).toBe('# Changelog — Week\n\n## Added\n- CRLF\n');
  });
});

// v2.0.6: the pure, source-agnostic sorter shared by the fs reader
// (readAllChangelogs) and the GitHub reader (readGitHubChangelogs). GitHub
// supplies `{ name, content }` with NO mtime, so ordering must be fully
// deterministic from the filename alone.
describe('sortChangelogEntries (shared, mtime-free)', () => {
  it('returns [] for empty input', () => {
    expect(sortChangelogEntries([])).toEqual([]);
  });

  it('excludes non-bucket files (README.md, stray notes)', () => {
    const out = sortChangelogEntries([
      { name: 'README.md', content: '# The changelog convention\n\n- not a bucket\n' },
      { name: 'notes.txt', content: 'nope' },
      { name: 'v2.0.5.md', content: '# Changelog — v2.0.5\n\n## Added\n- Real\n' },
    ]);
    expect(out.map((c) => c.bucket)).toEqual(['v2.0.5']);
    expect(out[0].kind).toBe('version');
  });

  it('maps to ChangelogEntry with kind + CRLF→LF normalized content', () => {
    const out = sortChangelogEntries([
      { name: '2026-07-06.md', content: '# Changelog — Week\r\n\r\n## Added\r\n- CRLF\r\n' },
    ]);
    expect(out).toEqual([
      { bucket: '2026-07-06', kind: 'date', content: '# Changelog — Week\n\n## Added\n- CRLF\n' },
    ]);
  });

  it('sorts version buckets newest-first with numeric (not lexical) compare', () => {
    const out = sortChangelogEntries([
      { name: 'v2.0.4.md', content: 'a' },
      { name: 'v2.0.10.md', content: 'b' },
      { name: 'v2.1.0.md', content: 'c' },
    ]);
    expect(out.map((c) => c.bucket)).toEqual(['v2.1.0', 'v2.0.10', 'v2.0.4']);
  });

  it('sorts date buckets newest-first', () => {
    const out = sortChangelogEntries([
      { name: '2026-07-01.md', content: 'a' },
      { name: '2026-07-08.md', content: 'b' },
    ]);
    expect(out.map((c) => c.bucket)).toEqual(['2026-07-08', '2026-07-01']);
  });

  it('ranks version buckets above date buckets in a mixed dir', () => {
    const out = sortChangelogEntries([
      { name: '2026-07-08.md', content: 'a' },
      { name: 'v2.0.5.md', content: 'b' },
    ]);
    expect(out.map((c) => c.bucket)).toEqual(['v2.0.5', '2026-07-08']);
  });

  it('breaks a same-date tie deterministically by filename DESC (no mtime)', () => {
    // Same dateKey (2026-07-06) → the filename-descending tiebreak decides.
    // Input order is intentionally reversed to prove ordering is not incidental.
    const out = sortChangelogEntries([
      { name: '2026-07-06-alpha.md', content: 'a' },
      { name: '2026-07-06-beta.md', content: 'b' },
    ]);
    expect(out.map((c) => c.bucket)).toEqual(['2026-07-06-beta', '2026-07-06-alpha']);
  });

  it('is input-order independent (deterministic regardless of listing order)', () => {
    const files = [
      { name: 'v2.0.4.md', content: 'a' },
      { name: 'v2.1.0.md', content: 'c' },
      { name: 'v2.0.10.md', content: 'b' },
    ];
    const forward = sortChangelogEntries([...files]).map((c) => c.bucket);
    const reversed = sortChangelogEntries([...files].reverse()).map((c) => c.bucket);
    expect(forward).toEqual(['v2.1.0', 'v2.0.10', 'v2.0.4']);
    expect(reversed).toEqual(forward);
  });
});
