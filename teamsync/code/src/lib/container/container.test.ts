import { describe, it, expect, vi, afterEach } from 'vitest';
import { EventEmitter } from 'events';
import type { ChildProcess, SpawnOptions } from 'child_process';
import { DEMO_ENV_KEYS, DEMO_USER, REAL_USER, demoConfigured, demoEnv, demoEnvLeaks, realEnv } from './env-split';
import { launchCopies, type Spawn } from './launcher';

/**
 * The two copies in one container (spec step 5): what each process gets, and
 * how the launcher starts and looks after them. The isolation itself (another
 * OS user, /proc/<pid>/environ unreadable) is checked inside the running
 * container by `node container-start.js --check-isolation`.
 */

const CONTAINER: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  PATH: '/usr/local/bin:/usr/bin:/bin',
  HOSTNAME: '0.0.0.0',
  PORT: '3000',
  MONGODB_URI: 'mongodb+srv://live-user:live-pass@live.example/teamsync',
  JWT_SECRET: 'real-jwt-secret-0123456789abcdef0123456789',
  GITHUB_OAUTH_ENC_KEY: 'gh-enc',
  GITHUB_APP_ID: '123',
  GITHUB_APP_PRIVATE_KEY: '-----BEGIN KEY-----',
  GITHUB_OAUTH_CLIENT_ID: 'cid',
  GITHUB_OAUTH_CLIENT_SECRET: 'csecret',
  ANTHROPIC_API_KEY: 'sk-ant-xyz',
  EMAIL_PROVIDER: 'ses',
  EMAIL_FROM: 'noreply@example.com',
  NEXT_PUBLIC_APP_URL: 'https://teamsync.example',
  APP_URL: 'https://teamsync.example',
  TRUST_PROXY: '1',
  DEMO_MONGODB_URI: 'mongodb+srv://demo-user:demo-pass@demo.example/',
  DEMO_JWT_SECRET: 'demo-jwt-secret-0123456789abcdef0123456789',
  DEMO_CODE_HASH_KEY: 'a'.repeat(64),
  DEMO_CODE_ENCRYPTION_KEY: 'b'.repeat(64),
  DEMO_SLOT_CAP: '65',
  DEMO_ACCESS_CODES: 'true',
};

describe('what each copy gets', () => {
  it('the demo copy: its own database, session key and hash key, plain settings, and nothing else', () => {
    const env = demoEnv(CONTAINER);
    expect(Object.keys(env).sort()).toEqual(
      [
        'APP_URL',
        'DEMO_CODE_HASH_KEY',
        'DEMO_MODE',
        'DEMO_REPOS_DIR',
        'HOME',
        'HOSTNAME',
        'JWT_SECRET',
        'MONGODB_URI',
        'NEXT_PUBLIC_APP_URL',
        'NEXT_TELEMETRY_DISABLED',
        'NODE_ENV',
        'NODE_OPTIONS',
        'PATH',
        'PORT',
        'TRUST_PROXY',
      ].sort(),
    );
    expect(env).toMatchObject({
      DEMO_MODE: 'true',
      MONGODB_URI: CONTAINER.DEMO_MONGODB_URI,
      JWT_SECRET: CONTAINER.DEMO_JWT_SECRET,
      DEMO_CODE_HASH_KEY: CONTAINER.DEMO_CODE_HASH_KEY,
      HOSTNAME: '127.0.0.1',
      PORT: '3100',
      TRUST_PROXY: '1',
      HOME: '/home/demo',
      DEMO_REPOS_DIR: '/app/demo-repos',
    });
    for (const key of Object.keys(env)) expect(DEMO_ENV_KEYS as readonly string[]).toContain(key);
    expect(demoEnvLeaks(env, CONTAINER)).toEqual([]);
    const values = Object.values(env).join('\n');
    for (const secret of ['live-pass', CONTAINER.JWT_SECRET!, 'gh-enc', 'csecret', 'sk-ant-xyz', 'b'.repeat(64)]) {
      expect(values).not.toContain(secret);
    }
  });

  it('the real copy: the container\'s environment, the front door pointed at the demo copy, never demo mode', () => {
    const env = realEnv({ ...CONTAINER, DEMO_MODE: 'true' }, { demo: true });
    expect(env.DEMO_MODE).toBeUndefined();
    expect(env.DEMO_UPSTREAM).toBe('http://127.0.0.1:3100');
    expect(env.MONGODB_URI).toBe(CONTAINER.MONGODB_URI);
    expect(env.DEMO_CODE_ENCRYPTION_KEY).toBe(CONTAINER.DEMO_CODE_ENCRYPTION_KEY);
    expect(env.NODE_OPTIONS).toBe('--max-old-space-size=384');
    expect(realEnv(CONTAINER, { demo: false }).DEMO_UPSTREAM).toBeUndefined();
  });

  it('the demo runs only with all three of its secrets', () => {
    expect(demoConfigured(CONTAINER)).toBe(true);
    for (const missing of ['DEMO_MONGODB_URI', 'DEMO_JWT_SECRET', 'DEMO_CODE_HASH_KEY']) {
      expect(demoConfigured({ ...CONTAINER, [missing]: '' }), missing).toBe(false);
    }
  });

  it('the leak check names an unexpected variable, or a real secret\'s value under any name', () => {
    const leaky = { ...demoEnv(CONTAINER), GITHUB_APP_ID: '123', SOMETHING: CONTAINER.MONGODB_URI } as NodeJS.ProcessEnv;
    expect(demoEnvLeaks(leaky, CONTAINER)).toEqual([
      'unexpected variable GITHUB_APP_ID',
      'unexpected variable SOMETHING',
      'holds the value of MONGODB_URI',
      'holds the value of GITHUB_APP_ID',
    ]);
  });
});

class FakeChild extends EventEmitter {
  killed: string[] = [];
  kill(signal?: string) {
    this.killed.push(signal ?? 'SIGTERM');
    return true;
  }
}

function fakeSpawn() {
  const calls: Array<{ options: SpawnOptions; child: FakeChild }> = [];
  const spawn: Spawn = (_cmd, _args, options) => {
    const child = new FakeChild();
    calls.push({ options, child });
    return child as unknown as ChildProcess;
  };
  return { spawn, calls };
}

describe('the launcher', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('as root on Linux: the real copy as nextjs, the demo copy as demo, each with its own environment', () => {
    const { spawn, calls } = fakeSpawn();
    const launched = launchCopies({ env: CONTAINER, spawn, entry: 'server.js', cwd: '/app', platform: 'linux', isRoot: true, log: () => {} });
    expect(launched.demo).toBe(true);
    expect(calls).toHaveLength(2);
    const [real, demo] = calls.map((c) => c.options);
    expect([real.uid, real.gid]).toEqual([REAL_USER.uid, REAL_USER.gid]);
    expect([demo.uid, demo.gid]).toEqual([DEMO_USER.uid, DEMO_USER.gid]);
    expect((real.env as NodeJS.ProcessEnv).DEMO_UPSTREAM).toBe('http://127.0.0.1:3100');
    expect(demo.env).toEqual(demoEnv(CONTAINER));
  });

  it('without root on Linux the demo copy is not started (it would share the real copy\'s user)', () => {
    const { spawn, calls } = fakeSpawn();
    const lines: string[] = [];
    const launched = launchCopies({ env: CONTAINER, spawn, entry: 'server.js', cwd: '/app', platform: 'linux', isRoot: false, log: (l) => lines.push(l) });
    expect(launched.demo).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0].options.uid).toBeUndefined();
    expect((calls[0].options.env as NodeJS.ProcessEnv).DEMO_UPSTREAM).toBeUndefined();
    expect(lines.join('\n')).toMatch(/NOT started/);
  });

  it('with no demo secrets, the real copy alone, as before', () => {
    const { spawn, calls } = fakeSpawn();
    const env = { ...CONTAINER, DEMO_MONGODB_URI: undefined } as NodeJS.ProcessEnv;
    expect(launchCopies({ env, spawn, entry: 'server.js', cwd: '/app', platform: 'linux', isRoot: true, log: () => {} }).demo).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it('a crashed demo copy starts again, waiting longer each time; the real copy carries on', () => {
    vi.useFakeTimers();
    const { spawn, calls } = fakeSpawn();
    launchCopies({ env: CONTAINER, spawn, entry: 'server.js', cwd: '/app', platform: 'linux', isRoot: true, log: () => {} });
    calls[1].child.emit('exit', 1, null);
    vi.advanceTimersByTime(999);
    expect(calls).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(calls).toHaveLength(3);
    calls[2].child.emit('exit', 1, null);
    vi.advanceTimersByTime(1_999);
    expect(calls).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(calls).toHaveLength(4);
    expect(calls[0].child.killed).toEqual([]);
  });

  it('when the real copy exits, the demo copy is stopped and the container exits with its code', () => {
    const { spawn, calls } = fakeSpawn();
    const exits: number[] = [];
    launchCopies({ env: CONTAINER, spawn, entry: 'server.js', cwd: '/app', platform: 'linux', isRoot: true, log: () => {}, onExit: (c) => exits.push(c) });
    calls[0].child.emit('exit', 3, null);
    expect(calls[1].child.killed).toEqual(['SIGTERM']);
    expect(exits).toEqual([]);
    calls[1].child.emit('exit', null, 'SIGTERM');
    expect(exits).toEqual([3]);
    expect(calls).toHaveLength(2); // no restart while stopping
  });

  it('stop() passes the signal to both copies', () => {
    const { spawn, calls } = fakeSpawn();
    const launched = launchCopies({ env: CONTAINER, spawn, entry: 'server.js', cwd: '/app', platform: 'linux', isRoot: true, log: () => {} });
    launched.stop('SIGINT');
    expect(calls.map((c) => c.child.killed)).toEqual([['SIGINT'], ['SIGINT']]);
  });
});
