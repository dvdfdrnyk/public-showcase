import { describe, it, expect, afterEach } from 'vitest';
import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { readFileSync } from 'fs';
import path from 'path';
import { listenHost, demoListenHost, serverListenHost } from './listen-host';
import { demoEnv, realEnv, DEMO_INTERNAL_PORT } from './container/env-split';

const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;

describe('listen host', () => {
  it('the real copy listens on every interface unless LISTEN_HOST names one', () => {
    expect(listenHost(env({}))).toBeUndefined();
    expect(listenHost(env({ LISTEN_HOST: '  ' }))).toBeUndefined();
    expect(listenHost(env({ LISTEN_HOST: '127.0.0.1' }))).toBe('127.0.0.1');
    expect(serverListenHost(env({}))).toBeUndefined();
  });

  it('the demo copy (pnpm demo, or behind the front door) listens on 127.0.0.1 unless LISTEN_HOST says otherwise', () => {
    expect(demoListenHost(env({}))).toBe('127.0.0.1');
    expect(serverListenHost(env({ DEMO_MODE: 'true' }))).toBe('127.0.0.1');
    expect(serverListenHost(env({ DEMO_MODE: 'true', LISTEN_HOST: '0.0.0.0' }))).toBe('0.0.0.0');
  });

  it('in the container: the real copy on every interface, the demo copy on 127.0.0.1:3100', () => {
    const container = env({
      MONGODB_URI: 'mongodb://live',
      JWT_SECRET: 'real',
      DEMO_MONGODB_URI: 'mongodb://demo',
      DEMO_JWT_SECRET: 'demo',
      DEMO_CODE_HASH_KEY: 'hash',
      PORT: '8080',
    });
    expect(serverListenHost(realEnv(container, { demo: true }))).toBeUndefined();
    const demo = demoEnv(container);
    expect(demo.PORT).toBe(String(DEMO_INTERNAL_PORT));
    expect(DEMO_INTERNAL_PORT).toBe(3100);
    expect(serverListenHost(demo)).toBe('127.0.0.1');
    // A LISTEN_HOST meant for the real copy is not passed to the demo copy.
    expect(serverListenHost(demoEnv({ ...container, LISTEN_HOST: '0.0.0.0' }))).toBe('127.0.0.1');
  });
});

describe('what the address means on a real socket', () => {
  let server: Server | null = null;
  afterEach(async () => {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = null;
  });

  it('the demo copy’s address is loopback only', async () => {
    server = createServer();
    await new Promise<void>((resolve) => server!.listen(0, serverListenHost(env({ DEMO_MODE: 'true' })), () => resolve()));
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1');
  });

  // F2: at 86731c7 server.ts called server.listen(port) with no host, so inside
  // the container the demo copy listened on every interface (:::3100) and was
  // reachable from the Docker network around the front door.
  it('under exactly the environment the launcher gives the demo copy, it listens on 127.0.0.1 only', async () => {
    const container = env({
      NODE_ENV: 'production',
      PORT: '8080',
      HOSTNAME: 'a1b2c3d4e5f6', // Docker sets the container's own hostname
      LISTEN_HOST: '0.0.0.0', // even a LISTEN_HOST meant for the real copy
      MONGODB_URI: 'mongodb://live',
      JWT_SECRET: 'real',
      DEMO_MONGODB_URI: 'mongodb://demo',
      DEMO_JWT_SECRET: 'demo',
      DEMO_CODE_HASH_KEY: 'hash',
      PATH: '/usr/bin',
    });
    const launched = demoEnv(container);
    expect(launched.HOSTNAME).toBe('127.0.0.1');
    expect(launched.LISTEN_HOST).toBeUndefined();
    server = createServer();
    await new Promise<void>((resolve) => server!.listen(0, serverListenHost(launched), () => resolve()));
    const bound = server.address() as AddressInfo;
    expect(bound.address).toBe('127.0.0.1');
    expect(bound.family).toBe('IPv4');
  });

  it('server.ts listens on that address, never with no host', () => {
    const source = readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    expect(source).toMatch(/const listenOn = serverListenHost\(\);/);
    expect(source).toMatch(/if \(listenOn\) server\.listen\(port, listenOn, onListening\);/);
    // The only host-less listen is the real copy's, when no address is configured.
    expect(source.match(/server\.listen\(port, onListening\)/g)).toHaveLength(1);
    expect(serverListenHost(env({ DEMO_MODE: 'true' }))).toBe('127.0.0.1');
  });
});
