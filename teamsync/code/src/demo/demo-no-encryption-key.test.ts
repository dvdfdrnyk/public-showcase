import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'crypto';
import { readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { runWithRequestContext } from '@/lib/request-context';
import { setDemoCodeKeys, signInWithCode, throughFrontDoor } from '@/test-utils/demo-session';

/**
 * The demo copy never holds DEMO_CODE_ENCRYPTION_KEY (spec step 4): only the
 * real copy decrypts codes, to show them in Settings. Here the demo copy runs
 * a whole visit (sign-in, pages' data, a save) with the hash key alone, and
 * no source file but lib/demo-admin.ts decrypts a code.
 */

let mongod: MongoMemoryServer;
let code: string;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri('teamsync-demo-no-key-test');
  process.env.JWT_SECRET = 'test-secret-demo-no-key-0123456789abcdef';
  process.env.DEMO_MODE = 'true';
  // The code is made as the real copy would make it (both keys)...
  setDemoCodeKeys();
  const { createDemoCode } = await import('@/lib/demo-codes');
  ({ code } = await runWithRequestContext({ requestId: randomUUID(), path: '/setup' }, () => createDemoCode('No-key test')));
  // ...and the demo copy runs with the hash key only.
  delete process.env.DEMO_CODE_ENCRYPTION_KEY;
}, 120_000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongod?.stop();
  for (const k of ['MONGODB_URI', 'JWT_SECRET', 'DEMO_MODE', 'DEMO_CODE_HASH_KEY', 'DEMO_CODE_ENCRYPTION_KEY']) delete process.env[k];
});

describe('the demo copy without DEMO_CODE_ENCRYPTION_KEY', () => {
  it('signs in, reads and saves', async () => {
    expect(process.env.DEMO_CODE_ENCRYPTION_KEY).toBeUndefined();
    const cookie = await signInWithCode(code);
    const projects = await import('@/app/api/projects/route');
    const list = await throughFrontDoor(cookie, '/api/projects', () =>
      projects.GET(new NextRequest('http://localhost/api/projects', { headers: { cookie } }), { params: Promise.resolve({}) } as never),
    );
    expect(list.status).toBe(200);
    const made = await throughFrontDoor(cookie, '/api/projects', () =>
      projects.POST(
        new NextRequest('http://localhost/api/projects', {
          method: 'POST',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ title: 'Made without the key', tracking_mode: 'manual' }),
        }),
        { params: Promise.resolve({}) } as never,
      ),
    );
    expect(made.status).toBe(201);
    expect(made.headers.get('x-demo-saved')).toBe('1');
  });

  it('no source file but lib/demo-admin.ts decrypts an access code', () => {
    const root = path.resolve(__dirname, '..');
    const users: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && readFileSync(full, 'utf8').includes('decryptAccessCode')) {
          users.push(path.relative(root, full).split(path.sep).join('/'));
        }
      }
    };
    walk(root);
    expect(users.sort()).toEqual(['lib/demo-admin.ts', 'lib/demo-codes.ts']);
    // demo-codes.ts only defines it.
    expect(readFileSync(path.join(root, 'lib/demo-codes.ts'), 'utf8').match(/decryptAccessCode\(/g)).toHaveLength(1);
  });
});
