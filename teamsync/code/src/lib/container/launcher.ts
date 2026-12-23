import type { ChildProcess, SpawnOptions } from 'child_process';
import { DEMO_USER, REAL_USER, demoConfigured, demoEnv, realEnv } from './env-split';

/**
 * The container's entry (container-start.ts): starts the real copy and, when
 * the demo is configured, the demo copy, each as its own OS user with its own
 * environment (env-split.ts), and looks after them.
 *
 * - The real copy is the container: if it exits, the demo copy is stopped and
 *   the container exits with it (App Runner starts a new one).
 * - The demo copy restarts on its own after a crash, waiting longer each time
 *   (up to 30 s); the real copy keeps serving meanwhile, and the front door
 *   answers its visitors with the "demo is down" page.
 * - SIGTERM/SIGINT go to both; after 10 s anything left is killed.
 *
 * Switching users needs root. On Linux without root the demo copy is not
 * started at all (sharing a user would let it read the real copy's
 * environment). Only a local run on Windows (never the container) runs both
 * as the same user, with a warning.
 */

export type Spawn = (command: string, args: string[], options: SpawnOptions) => ChildProcess;

export interface LauncherOptions {
  env: NodeJS.ProcessEnv;
  spawn: Spawn;
  /** The bundled server (server.js in the image). */
  entry: string;
  cwd: string;
  execPath?: string;
  platform?: NodeJS.Platform;
  isRoot?: boolean;
  log?: (line: string) => void;
  /** Called once with the real copy's exit code; the container should exit with it. */
  onExit?: (code: number) => void;
}

const RESTART_MIN_MS = 1_000;
const RESTART_MAX_MS = 30_000;
/** A demo copy that ran this long before exiting starts again at the shortest wait. */
const STABLE_MS = 60_000;
const STOP_GRACE_MS = 10_000;

export interface Launched {
  /** Whether the demo copy runs here. */
  demo: boolean;
  /** Stops both copies (SIGTERM, then SIGKILL after a grace period). */
  stop(signal?: NodeJS.Signals): void;
}

export function launchCopies(options: LauncherOptions): Launched {
  const { env, spawn, entry, cwd } = options;
  const log = options.log ?? ((line: string) => console.log(line));
  const execPath = options.execPath ?? process.execPath;
  const platform = options.platform ?? process.platform;
  const isRoot = options.isRoot ?? (typeof process.getuid === 'function' && process.getuid() === 0);
  const switchUsers = platform !== 'win32' && isRoot;

  let demo = demoConfigured(env);
  if (demo && !switchUsers) {
    if (platform === 'win32') {
      log('> Local run on Windows: the demo copy runs as this same user (the container runs it as its own user)');
    } else {
      log('> The demo copy is NOT started: it needs its own OS user, and this launcher is not root');
      demo = false;
    }
  }

  const asUser = (user: { uid: number; gid: number }) => (switchUsers ? { uid: user.uid, gid: user.gid } : {});
  let stopping = false;
  let real: ChildProcess | null = null;
  let demoChild: ChildProcess | null = null;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  let restartWait = RESTART_MIN_MS;

  const startDemo = () => {
    const started = Date.now();
    demoChild = spawn(execPath, [entry], { cwd, env: demoEnv(env), stdio: 'inherit', ...asUser(DEMO_USER) });
    demoChild.on('exit', (code, signal) => {
      demoChild = null;
      if (stopping) return;
      if (Date.now() - started >= STABLE_MS) restartWait = RESTART_MIN_MS;
      log(`> The demo copy exited (${signal ?? code}); starting it again in ${restartWait / 1000}s`);
      restartTimer = setTimeout(startDemo, restartWait);
      restartWait = Math.min(restartWait * 2, RESTART_MAX_MS);
    });
  };

  const stop = (signal: NodeJS.Signals = 'SIGTERM') => {
    if (stopping) return;
    stopping = true;
    if (restartTimer) clearTimeout(restartTimer);
    for (const child of [real, demoChild]) child?.kill(signal);
    const force = setTimeout(() => {
      for (const child of [real, demoChild]) child?.kill('SIGKILL');
    }, STOP_GRACE_MS);
    force.unref?.();
  };

  real = spawn(execPath, [entry], { cwd, env: realEnv(env, { demo }), stdio: 'inherit', ...asUser(REAL_USER) });
  real.on('exit', (code, signal) => {
    if (!stopping) log(`> The real copy exited (${signal ?? code}); stopping the container`);
    stop();
    const finish = () => options.onExit?.(typeof code === 'number' ? code : 1);
    if (demoChild) demoChild.once('exit', finish);
    else finish();
  });
  if (demo) startDemo();
  log(demo ? '> Started the real copy and the demo copy' : '> Started the real copy (no demo copy)');
  return { demo, stop };
}
