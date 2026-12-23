import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import { spawnSync } from 'child_process';
import os from 'os';
import path from 'path';
import { ENVIRON_DIGEST_SCRIPT, runIsolationCheck, type IsolationProbes } from './isolation-check';
import { demoEnvLeaksFromDigests, DEMO_USER, REAL_USER, type EnvironDigest } from './env-split';

/**
 * `node container-start.js --check-isolation`, run as root inside the
 * container. Under Docker's (and App Runner's) default capabilities root can't
 * read another user's /proc/<pid>/environ, and the old check threw EACCES and
 * crashed. It now reads each copy's environment as that copy's own user, gets
 * back names and salted value hashes only, and turns any error into a FAIL line.
 */

const SECRET = 'real-jwt-secret-value-never-printed';

/** Runs the digest script on a file, as the check does (minus the user switch). */
function digestOf(entries: string[], salt: string): EnvironDigest {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'teamsync-environ-'));
  try {
    const file = path.join(dir, 'environ');
    writeFileSync(file, entries.join('\0') + '\0');
    const run = spawnSync(process.execPath, ['-e', ENVIRON_DIGEST_SCRIPT, file, salt], { encoding: 'utf8' });
    return JSON.parse(run.stdout) as EnvironDigest;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('the environment digest', () => {
  it('gives the names and a salted hash of each non-empty value, never a value', () => {
    const digest = digestOf([`JWT_SECRET=${SECRET}`, 'EMPTY=', 'PATH=/usr/bin'], 'salt-1');
    expect(digest.ok).toBe(true);
    if (!digest.ok) return;
    expect(digest.keys).toEqual(['JWT_SECRET', 'EMPTY', 'PATH']);
    expect(Object.keys(digest.hashes)).toEqual(['JWT_SECRET', 'PATH']);
    expect(JSON.stringify(digest)).not.toContain(SECRET);
    // Salted: the same value hashes differently under another salt.
    const other = digestOf([`JWT_SECRET=${SECRET}`], 'salt-2');
    expect(other.ok && other.hashes.JWT_SECRET).not.toBe(digest.hashes.JWT_SECRET);
  });

  it('reports the error code when the file cannot be read (as root without ptrace, for another user)', () => {
    const run = spawnSync(process.execPath, ['-e', ENVIRON_DIGEST_SCRIPT, path.join(os.tmpdir(), 'no-such-environ-file'), 's'], { encoding: 'utf8' });
    expect(JSON.parse(run.stdout)).toEqual({ ok: false, code: 'ENOENT' });
  });

  it('finds an unexpected variable or a real secret value in the demo copy, from the digests alone', () => {
    const salt = 'salt-3';
    const real = digestOf([`JWT_SECRET=${SECRET}`, 'MONGODB_URI=mongodb://live', 'SMTP_PASS='], salt);
    const clean = digestOf(['DEMO_MODE=true', 'JWT_SECRET=the-demo-key', 'MONGODB_URI=mongodb://demo', 'PATH=/usr/bin'], salt);
    const leaky = digestOf(['DEMO_MODE=true', `JWT_SECRET=${SECRET}`, 'GITHUB_APP_PRIVATE_KEY=x', 'SMTP_USER='], salt);
    if (!real.ok || !clean.ok || !leaky.ok) throw new Error('digest failed');
    expect(demoEnvLeaksFromDigests(clean, real)).toEqual([]);
    const leaks = demoEnvLeaksFromDigests(leaky, real);
    expect(leaks).toContain('unexpected variable GITHUB_APP_PRIVATE_KEY');
    expect(leaks).toContain('unexpected variable SMTP_USER');
    expect(leaks).toContain('holds the value of JWT_SECRET');
    // An empty real secret is not a match for an empty demo value.
    expect(leaks.some((l) => l.includes('SMTP_PASS'))).toBe(false);
  });
});

describe('runIsolationCheck under default capabilities', () => {
  const lines: string[] = [];
  afterEach(() => {
    lines.length = 0;
    vi.restoreAllMocks();
  });
  const capture = () => vi.spyOn(console, 'log').mockImplementation((line: unknown) => void lines.push(String(line)));

  const procs = [
    { pid: 10, uid: 0, cmdline: 'node container-start.js' },
    { pid: 11, uid: REAL_USER.uid, cmdline: 'node server.js' },
    { pid: 12, uid: DEMO_USER.uid, cmdline: 'node server.js' },
  ];
  const goodProbe = { realEnviron: 'EACCES', launcherEnviron: 'EACCES', signal: 'EPERM', write: 'EROFS', groups: [DEMO_USER.gid] };
  const probes = (over: Partial<IsolationProbes>): IsolationProbes => ({
    platform: 'linux',
    uid: 0,
    processes: () => procs,
    environDigest: () => ({ ok: true, keys: ['DEMO_MODE'], hashes: { DEMO_MODE: 'h1' } }),
    asDemoUser: () => goodProbe,
    envFiles: () => [],
    ...over,
  });

  it('reads each copy as its own user, and passes', () => {
    capture();
    const asUsers: number[] = [];
    const code = runIsolationCheck('/app', probes({
      environDigest: (pid, user): EnvironDigest => {
        asUsers.push(user.uid);
        return pid === 12 ? { ok: true, keys: ['DEMO_MODE'], hashes: { DEMO_MODE: 'h1' } } : { ok: true, keys: ['JWT_SECRET'], hashes: { JWT_SECRET: 'h2' } };
      },
    }));
    expect(asUsers.sort()).toEqual([REAL_USER.uid, DEMO_USER.uid].sort());
    expect(code).toBe(0);
    expect(lines.at(-1)).toMatch(/^(\d+)\/\1 passed$/);
  });

  it('an unreadable environment is a FAIL line with its code, not a crash', () => {
    capture();
    const code = runIsolationCheck('/app', probes({ environDigest: () => ({ ok: false, code: 'EACCES' }) }));
    expect(code).toBe(1);
    expect(lines).toContainEqual(expect.stringMatching(/^FAIL {2}the demo copy holds only its own environment .*EACCES/));
    expect(lines.at(-1)).toMatch(/passed$/);
  });

  it('a probe that throws is a FAIL line with its code; the other checks still run', () => {
    capture();
    const code = runIsolationCheck('/app', probes({
      environDigest: () => {
        throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
      },
      envFiles: () => {
        throw Object.assign(new Error('nope'), { code: 'ENOENT' });
      },
    }));
    expect(code).toBe(1);
    expect(lines).toContainEqual(expect.stringMatching(/^FAIL {2}the demo copy holds only its own environment {2}\(error EACCES\)/));
    expect(lines).toContainEqual(expect.stringMatching(/^FAIL {2}the image holds no \.env file {2}\(error ENOENT\)/));
    // The demo-user probes still ran and passed.
    expect(lines).toContainEqual(expect.stringMatching(/^PASS {2}as demo: the real copy can't be signalled/));
  });

  it('a failed run as the demo user is a FAIL line too', () => {
    capture();
    expect(runIsolationCheck('/app', probes({ asDemoUser: () => ({ error: 'EPERM' }) }))).toBe(1);
    expect(lines).toContainEqual(expect.stringMatching(/^FAIL {2}as demo: the probes run {2}\(error EPERM\)/));
  });
});
