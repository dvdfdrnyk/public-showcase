import { readdirSync, readFileSync, statSync } from 'fs';
import { spawnSync } from 'child_process';
import { randomBytes } from 'crypto';
import path from 'path';
import { DEMO_USER, REAL_USER, demoEnvLeaksFromDigests, type EnvironDigest } from './env-split';

/**
 * A check run INSIDE the running container, as root (`docker exec <container>
 * node container-start.js --check-isolation`): proves the demo copy can't
 * reach the real copy's secrets. Linux only (it reads /proc).
 *
 *   1. Both copies run, as their own users.
 *   2. The demo copy's environment holds only its allow-listed variables and
 *      none of the real copy's secret values.
 *   3. As the demo user: the real copy's and the launcher's environments
 *      (/proc/<pid>/environ) are unreadable, the real copy can't be signalled,
 *      its only group is its own, and the app's files are read-only.
 *   4. The image holds no .env file.
 *
 * It must work under the platform's default capabilities (App Runner can add
 * none): root without CAP_SYS_PTRACE cannot read another user's environ. So
 * each copy's environment is read as that copy's own user, and only salted
 * hashes of the values come back, compared here and never printed. Every
 * probe is wrapped: an error is a FAIL line with its code, never a crash.
 */

interface Proc {
  pid: number;
  uid: number;
  cmdline: string;
}

type User = { name: string; uid: number; gid: number };

/** The parts of the check that touch the system (tests replace them). */
export interface IsolationProbes {
  platform: string;
  uid: number | undefined;
  processes(): Proc[];
  /** The environment of `pid`, read as `user`, as names and salted value hashes. */
  environDigest(pid: number, user: User, salt: string): EnvironDigest;
  /** Runs `script` as the demo user; one JSON object back. */
  asDemoUser(script: string): Record<string, unknown>;
  envFiles(dir: string): string[];
}

function processes(): Proc[] {
  const out: Proc[] = [];
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const status = readFileSync(`/proc/${name}/status`, 'utf8');
      const uid = Number(/^Uid:\s+(\d+)/m.exec(status)?.[1]);
      const cmdline = readFileSync(`/proc/${name}/cmdline`, 'utf8').split('\0').join(' ').trim();
      out.push({ pid: Number(name), uid, cmdline });
    } catch {
      // The process ended meanwhile.
    }
  }
  return out;
}

// Run as the process's own user, with the environ file's path and a salt:
// prints the variable names and a salted SHA-256 of each non-empty value,
// never a value; or the error code it got. Exported for tests.
export const ENVIRON_DIGEST_SCRIPT = `
  const fs = require('fs');
  const { createHash } = require('crypto');
  const [file, salt] = process.argv.slice(1);
  try {
    const keys = [];
    const hashes = {};
    for (const entry of fs.readFileSync(file, 'utf8').split('\\0')) {
      const eq = entry.indexOf('=');
      if (eq <= 0) continue;
      const name = entry.slice(0, eq);
      const value = entry.slice(eq + 1);
      keys.push(name);
      if (value) hashes[name] = createHash('sha256').update(salt + '\\0' + value).digest('hex');
    }
    console.log(JSON.stringify({ ok: true, keys, hashes }));
  } catch (e) {
    console.log(JSON.stringify({ ok: false, code: e.code || 'ERROR' }));
  }
`;

function runAs(user: User, args: string[]): { stdout: string; code?: string } {
  const run = spawnSync(process.execPath, ['-e', ...args], {
    uid: user.uid,
    gid: user.gid,
    env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
    timeout: 15_000,
  });
  if (run.error) return { stdout: '', code: (run.error as NodeJS.ErrnoException).code ?? 'SPAWN_FAILED' };
  if (run.status !== 0) return { stdout: run.stdout ?? '', code: `EXIT_${run.status ?? 'SIGNAL'}` };
  return { stdout: run.stdout ?? '' };
}

function environDigest(pid: number, user: User, salt: string): EnvironDigest {
  const run = runAs(user, [ENVIRON_DIGEST_SCRIPT, `/proc/${pid}/environ`, salt]);
  if (run.code) return { ok: false, code: run.code };
  try {
    const parsed = JSON.parse(run.stdout) as EnvironDigest;
    return parsed.ok ? { ok: true, keys: parsed.keys, hashes: parsed.hashes } : { ok: false, code: parsed.code ?? 'ERROR' };
  } catch {
    return { ok: false, code: 'BAD_OUTPUT' };
  }
}

function asDemoUser(script: string): Record<string, unknown> {
  const run = runAs(DEMO_USER, [script]);
  if (run.code) return { error: run.code };
  return JSON.parse(run.stdout || '{}');
}

/** .env files under `dir` (node_modules skipped). */
function envFiles(dir: string, depth = 0): string[] {
  if (depth > 6) return [];
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const full = path.join(dir, name);
    let isDir = false;
    try {
      isDir = statSync(full).isDirectory();
    } catch {
      continue;
    }
    if (isDir) found.push(...envFiles(full, depth + 1));
    else if (/^\.env(\.|$)/.test(name)) found.push(full);
  }
  return found;
}

const SYSTEM_PROBES: IsolationProbes = {
  platform: process.platform,
  uid: process.getuid?.(),
  processes,
  environDigest,
  asDemoUser,
  envFiles: (dir) => envFiles(dir),
};

function errorCode(err: unknown): string {
  const code = (err as NodeJS.ErrnoException)?.code;
  return code ? String(code) : err instanceof Error ? err.name : 'ERROR';
}

export function runIsolationCheck(appDir = '/app', probes: IsolationProbes = SYSTEM_PROBES): number {
  const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
  const check = (name: string, ok: boolean, detail?: string) => results.push({ name, ok, detail });
  /** Runs one probe; an error is a FAIL line with its code. */
  const safely = (name: string, probe: () => void) => {
    try {
      probe();
    } catch (err) {
      check(name, false, `error ${errorCode(err)}`);
    }
  };

  if (probes.platform !== 'linux' || probes.uid !== 0) {
    console.error('The isolation check runs inside the container, as root.');
    return 2;
  }
  let procs: Proc[] = [];
  safely('the processes can be listed', () => {
    procs = probes.processes();
  });
  const isServer = (p: Proc) => /\bserver\.js\b/.test(p.cmdline) && !p.cmdline.includes('--check-isolation');
  const real = procs.find((p) => isServer(p) && p.uid === REAL_USER.uid);
  const demo = procs.find((p) => isServer(p) && p.uid === DEMO_USER.uid);
  const launcher = procs.find((p) => /container-start\.js/.test(p.cmdline) && !p.cmdline.includes('--check-isolation'));
  check('the real copy runs as nextjs', Boolean(real), real ? `pid ${real.pid}` : 'not found');
  check('the demo copy runs as demo', Boolean(demo), demo ? `pid ${demo.pid}` : 'not found');
  check('the launcher runs as root', launcher?.uid === 0, launcher ? `pid ${launcher.pid}` : 'not found');

  if (real && demo) {
    safely('the demo copy holds only its own environment', () => {
      // A fresh salt per run, so no hash is reusable outside this check.
      const salt = randomBytes(16).toString('hex');
      const demoEnv = probes.environDigest(demo.pid, DEMO_USER, salt);
      const realEnv = probes.environDigest(real.pid, REAL_USER, salt);
      if (!demoEnv.ok || !realEnv.ok) {
        const problems = [
          !demoEnv.ok ? `demo environ as demo: ${demoEnv.code}` : null,
          !realEnv.ok ? `real environ as nextjs: ${realEnv.code}` : null,
        ].filter(Boolean);
        check('the demo copy holds only its own environment', false, problems.join('; '));
        return;
      }
      const leaks = demoEnvLeaksFromDigests(demoEnv, realEnv);
      check('the demo copy holds only its own environment', leaks.length === 0, leaks.join('; '));
    });

    safely('as demo: the probes run', () => {
      const probe = probes.asDemoUser(`
        const fs = require('fs');
        const tryRead = (p) => { try { fs.readFileSync(p); return 'readable'; } catch (e) { return e.code; } };
        let signal; try { process.kill(${real.pid}, 0); signal = 'allowed'; } catch (e) { signal = e.code; }
        let write; try { fs.writeFileSync(${JSON.stringify(path.join(appDir, '.isolation-probe'))}, 'x'); write = 'allowed'; } catch (e) { write = e.code; }
        console.log(JSON.stringify({
          realEnviron: tryRead('/proc/${real.pid}/environ'),
          launcherEnviron: ${launcher ? `tryRead('/proc/${launcher.pid}/environ')` : "'none'"},
          signal, write, groups: process.getgroups(), uid: process.getuid(),
        }));
      `);
      if (probe.error) {
        check('as demo: the probes run', false, `error ${String(probe.error)}`);
        return;
      }
      check('as demo: the real copy\'s environment is unreadable', probe.realEnviron === 'EACCES' || probe.realEnviron === 'EPERM', String(probe.realEnviron));
      check('as demo: the launcher\'s environment is unreadable', probe.launcherEnviron === 'EACCES' || probe.launcherEnviron === 'EPERM', String(probe.launcherEnviron));
      check('as demo: the real copy can\'t be signalled', probe.signal === 'EPERM', String(probe.signal));
      check('as demo: the app\'s files are read-only', probe.write === 'EACCES' || probe.write === 'EROFS', String(probe.write));
      check(
        'as demo: no group but its own',
        JSON.stringify(probe.groups) === JSON.stringify([DEMO_USER.gid]) || JSON.stringify(probe.groups) === '[]',
        JSON.stringify(probe.groups),
      );
    });
  }
  safely('the image holds no .env file', () => {
    const files = probes.envFiles(appDir);
    check('the image holds no .env file', files.length === 0, files.join(', '));
  });

  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`${results.length - failed}/${results.length} passed`);
  return failed === 0 ? 0 : 1;
}
