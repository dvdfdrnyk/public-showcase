import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { SignJWT } from 'jose';
import {
  ACCESS_CODE_ALPHABET,
  addressKey,
  codeLookupHash,
  decryptAccessCode,
  encryptAccessCode,
  generateAccessCode,
  newCodeId,
  normalizeAccessCode,
  signDemoSession,
} from './demo-codes';
import { routePattern } from './demo-actions';
import { shiftDocumentDates } from './demo-dates';
import { codeIdFromSession, cookieValue } from './demo-front-door';
import { isCodeId } from './demo-db';

/** Access codes, sessions, the action log's route patterns and the date shift: the parts with no database. */

beforeAll(() => {
  process.env.DEMO_CODE_HASH_KEY = 'a'.repeat(64);
  process.env.DEMO_CODE_ENCRYPTION_KEY = 'b'.repeat(64);
  process.env.JWT_SECRET = 'test-secret-demo-codes-0123456789abcdef';
});

afterAll(() => {
  delete process.env.DEMO_CODE_HASH_KEY;
  delete process.env.DEMO_CODE_ENCRYPTION_KEY;
  delete process.env.JWT_SECRET;
});

describe('access codes', () => {
  it('are XXXX-XXXX from an alphabet without 0, O, 1 or I', () => {
    expect(ACCESS_CODE_ALPHABET).toHaveLength(32);
    expect(ACCESS_CODE_ALPHABET).not.toMatch(/[01OI]/);
    const codes = new Set(Array.from({ length: 200 }, generateAccessCode));
    expect(codes.size).toBe(200);
    for (const code of codes) expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  });

  it('read the same however they are typed, and refuse anything else', () => {
    expect(normalizeAccessCode('abcd-efgh')).toBe('ABCD-EFGH');
    expect(normalizeAccessCode(' ABCDEFGH ')).toBe('ABCD-EFGH');
    expect(normalizeAccessCode('ab cd ef gh')).toBe('ABCD-EFGH');
    for (const bad of ['ABCD-EFG', 'ABCD-EFGHJ', 'ABCD-EFG0', 'OBCD-EFGH', 'ABCD-EFGI', '', 42, null, 'A'.repeat(41)]) {
      expect(normalizeAccessCode(bad)).toBeNull();
    }
  });

  it('are looked up by a keyed hash, and stored encrypted', () => {
    const hash = codeLookupHash('ABCD-EFGH');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(codeLookupHash('ABCD-EFGH')).toBe(hash);
    expect(codeLookupHash('ABCD-EFGJ')).not.toBe(hash);
    process.env.DEMO_CODE_HASH_KEY = 'c'.repeat(64);
    expect(codeLookupHash('ABCD-EFGH')).not.toBe(hash);
    process.env.DEMO_CODE_HASH_KEY = 'a'.repeat(64);

    const sealed = encryptAccessCode('ABCD-EFGH');
    expect(sealed).not.toContain('ABCD');
    expect(encryptAccessCode('ABCD-EFGH')).not.toBe(sealed);
    expect(decryptAccessCode(sealed)).toBe('ABCD-EFGH');
  });

  it('need their keys: the demo copy without the encryption key can hash but not decrypt', () => {
    const sealed = encryptAccessCode('ABCD-EFGH');
    delete process.env.DEMO_CODE_ENCRYPTION_KEY;
    try {
      expect(() => decryptAccessCode(sealed)).toThrow(/DEMO_CODE_ENCRYPTION_KEY/);
      expect(codeLookupHash('ABCD-EFGH')).toMatch(/^[0-9a-f]{64}$/);
    } finally {
      process.env.DEMO_CODE_ENCRYPTION_KEY = 'b'.repeat(64);
    }
    process.env.DEMO_CODE_HASH_KEY = 'short';
    try {
      expect(() => codeLookupHash('ABCD-EFGH')).toThrow(/DEMO_CODE_HASH_KEY/);
    } finally {
      process.env.DEMO_CODE_HASH_KEY = 'a'.repeat(64);
    }
  });

  it('get internal ids that name a database, and client addresses are never kept as such', () => {
    for (let i = 0; i < 50; i++) expect(isCodeId(newCodeId())).toBe(true);
    const key = addressKey('203.0.113.50');
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(key).not.toContain('203');
    expect(addressKey('203.0.113.51')).not.toBe(key);
  });
});

describe('demo sessions', () => {
  it('carry the code’s internal id and counter, never the code, a name or an email', async () => {
    const token = await signDemoSession({ _id: 'acc1', role: 'member', status: 'active' }, 'abcdefgh23456789', 3);
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    expect(payload).toMatchObject({ sub: 'acc1', code: 'abcdefgh23456789', sc: 3, status: 'active' });
    expect(payload.name).toBeUndefined();
    expect(payload.email).toBeUndefined();
    expect(await codeIdFromSession(token)).toBe('abcdefgh23456789');
  });

  it('name no code to the front door when forged, expired, malformed or code-less', async () => {
    const sign = (claims: Record<string, unknown>, secret: string, exp = '1h') =>
      new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setIssuedAt().setExpirationTime(exp).sign(new TextEncoder().encode(secret));
    expect(await codeIdFromSession(await sign({ code: 'abcdefgh' }, 'some-other-secret-0123456789abcdef'))).toBeUndefined();
    expect(await codeIdFromSession(await sign({ code: 'abcdefgh' }, process.env.JWT_SECRET!, '-1s'))).toBeUndefined();
    expect(await codeIdFromSession(await sign({ code: '../admin' }, process.env.JWT_SECRET!))).toBeUndefined();
    expect(await codeIdFromSession(await sign({ sub: 'x' }, process.env.JWT_SECRET!))).toBeUndefined();
    expect(await codeIdFromSession('not-a-jwt')).toBeUndefined();
    expect(await codeIdFromSession(undefined)).toBeUndefined();
  });

  it('are read from the Cookie header by name', () => {
    expect(cookieValue('a=1; token=abc.def; b=2', 'token')).toBe('abc.def');
    expect(cookieValue('mytoken=x; token=y', 'token')).toBe('y');
    expect(cookieValue('a=1', 'token')).toBeUndefined();
    expect(cookieValue(undefined, 'token')).toBeUndefined();
  });
});

describe('the action log’s route pattern', () => {
  it('replaces route parameters with their names', () => {
    expect(routePattern('/api/projects', {})).toBe('/api/projects');
    expect(routePattern('/api/projects/66ab12/updates', { id: '66ab12' })).toBe('/api/projects/:id/updates');
    expect(routePattern('/api/updates/t1/replies/r1', { threadId: 't1', replyId: 'r1' })).toBe(
      '/api/updates/:threadId/replies/:replyId',
    );
    expect(routePattern('/api/projects/p1/repo/a/b.md', { id: 'p1', path: ['a', 'b.md'] })).toBe('/api/projects/:id/repo/:path*');
    expect(routePattern('/api/tags/my%20tag', { slug: 'my tag' })).toBe('/api/tags/:slug');
  });
});

describe('moving a copy’s dates forward', () => {
  it('moves every Date by the gap and every day string by the days, inside arrays and subdocuments', () => {
    const at = new Date('2026-12-10T12:00:00Z');
    const doc = {
      _id: new (class ObjectIdLike {
        hex = 'x';
      })(),
      date: '2026-12-10',
      created_at: at,
      title: '2026-12-10',
      replies: [{ created_at: at, edited_at: null, body: 'hi' }],
      todos: [{ completed_at: at, subtodos: [{ created_at: at }] }],
    };
    const gap = 30 * 3_600_000;
    const out = shiftDocumentDates(doc, gap, 1) as typeof doc;
    expect(out.date).toBe('2026-12-11');
    expect(out.title).toBe('2026-12-10');
    expect(out.created_at.toISOString()).toBe('2026-12-11T18:00:00.000Z');
    expect(out.replies[0].created_at.toISOString()).toBe('2026-12-11T18:00:00.000Z');
    expect(out.replies[0].edited_at).toBeNull();
    expect(out.todos[0].subtodos[0].created_at.toISOString()).toBe('2026-12-11T18:00:00.000Z');
    expect(out._id).toBe(doc._id);
    expect(doc.created_at).toBe(at);
  });
});
