import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { LoginThrottle } from '../src/auth/login-throttle';
import { resolveJwtSecret } from '../src/auth/auth.module';
import { parserEnv, sanitizeParsedRecord } from '../src/deals/application-parse.service';
import { hasPdfHeader, isInsideRoot } from '../src/deals/upload.config';
import { createRateLimitMiddleware } from '../src/common/rate-limit.middleware';
import { toParseJobView } from '../src/parse-jobs/parse-jobs.controller';

/**
 * Unit coverage for the security review's fixes that need no database: the login brute-force
 * throttle, the production JWT-secret gate, the parser subprocess environment, validation of the
 * application parser's output, upload content sniffing, the uploads-root guard on deletes, the
 * per-client rate limiter and the client view of a parse job.
 */

describe('LoginThrottle', () => {
  afterEach(() => jest.restoreAllMocks());

  it('blocks an address + email after 10 failures, and only that account', () => {
    const t = new LoginThrottle();
    for (let i = 0; i < 9; i++) t.recordFailure('1.2.3.4', 'a@example.test');
    expect(t.isBlocked('1.2.3.4', 'a@example.test')).toBe(false);
    t.recordFailure('1.2.3.4', 'A@Example.test'); // case-insensitive email key
    expect(t.isBlocked('1.2.3.4', 'a@example.test')).toBe(true);
    expect(t.isBlocked('1.2.3.4', 'b@example.test')).toBe(false);
    expect(t.isBlocked('5.6.7.8', 'a@example.test')).toBe(false);
  });

  it('blocks an address spraying many emails after 50 failures', () => {
    const t = new LoginThrottle();
    for (let i = 0; i < 50; i++) t.recordFailure('9.9.9.9', `user${i}@example.test`);
    expect(t.isBlocked('9.9.9.9', 'fresh@example.test')).toBe(true);
  });

  it('a success clears the account key, and the window expires', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const t = new LoginThrottle();
    for (let i = 0; i < 10; i++) t.recordFailure('1.1.1.1', 'a@example.test');
    expect(t.isBlocked('1.1.1.1', 'a@example.test')).toBe(true);
    now.mockReturnValue(1_000_000 + 15 * 60 * 1000 + 1);
    expect(t.isBlocked('1.1.1.1', 'a@example.test')).toBe(false);

    for (let i = 0; i < 5; i++) t.recordFailure('1.1.1.1', 'b@example.test');
    t.recordSuccess('1.1.1.1', 'b@example.test');
    for (let i = 0; i < 9; i++) t.recordFailure('1.1.1.1', 'b@example.test');
    expect(t.isBlocked('1.1.1.1', 'b@example.test')).toBe(false);
  });
});

describe('resolveJwtSecret', () => {
  it('refuses a missing, short or placeholder secret in production', () => {
    expect(() => resolveJwtSecret({ NODE_ENV: 'production' })).toThrow(/required/);
    expect(() => resolveJwtSecret({ NODE_ENV: 'production', SUS_JWT_SECRET: 'short' })).toThrow(
      /too weak/,
    );
    expect(() =>
      resolveJwtSecret({ NODE_ENV: 'production', SUS_JWT_SECRET: 'local-dev-secret-change-me' }),
    ).toThrow(/too weak/);
    const strong = 'x'.repeat(48);
    expect(resolveJwtSecret({ NODE_ENV: 'production', SUS_JWT_SECRET: strong })).toBe(strong);
  });

  it('falls back to a random per-process secret outside production', () => {
    const a = resolveJwtSecret({ NODE_ENV: 'development' });
    const b = resolveJwtSecret({ NODE_ENV: 'development' });
    expect(a).toHaveLength(64);
    expect(a).not.toBe(b);
    // A placeholder from .env.example is treated as unset, never used to sign.
    const c = resolveJwtSecret({ NODE_ENV: 'development', SUS_JWT_SECRET: 'change-me' });
    expect(c).not.toBe('change-me');
    expect(c).toHaveLength(64);
    expect(resolveJwtSecret({ NODE_ENV: 'development', SUS_JWT_SECRET: 'my-own-dev-secret' })).toBe(
      'my-own-dev-secret',
    );
  });
});

describe('parserEnv', () => {
  it('passes the interpreter basics and never a secret', () => {
    const env = parserEnv({
      PATH: '/usr/bin',
      HOME: '/home/app',
      SUS_DATABASE_URL: 'postgresql://u:p@db/x',
      SUS_JWT_SECRET: 'top-secret',
      AWS_SECRET_ACCESS_KEY: 'k',
    });
    expect(env).toEqual({ PATH: '/usr/bin', HOME: '/home/app' });
  });
});

describe('sanitizeParsedRecord (application parser output)', () => {
  it('keeps valid fields unchanged', () => {
    const out = sanitizeParsedRecord(
      { legalName: 'Summit Ridge Cafe LLC', ein: '84-2210037', entityType: 'LLC', state: 'VT' },
      {
        owners: [
          { firstName: 'Dana', lastName: 'Whitfield', email: 'dana@example.test', phone: '555', ownershipPct: 100 },
        ],
        business: { city: 'Burlington', requestedAmount: '75000.00' },
      },
    );
    expect(out.scalars).toEqual({
      legalName: 'Summit Ridge Cafe LLC',
      ein: '84-2210037',
      entityType: 'LLC',
      state: 'VT',
    });
    expect(out.recordDetails!.owners[0]).toEqual({
      firstName: 'Dana',
      lastName: 'Whitfield',
      email: 'dana@example.test',
      phone: '555',
      ownershipPct: 100,
    });
    expect(out.recordDetails!.business).toEqual({ city: 'Burlington', requestedAmount: '75000.00' });
  });

  it('drops malformed, oversized and unknown values from a crafted application', () => {
    const out = sanitizeParsedRecord(
      {
        legalName: 'x'.repeat(5000),
        ein: 'not-an-ein',
        state: 'Atlantis',
        entityType: 'Trust',
        naics: '5411',
        orgId: 'org_other',
      } as never,
      {
        owners: [
          { firstName: 'Ok', lastName: 'y'.repeat(500), email: 'bad', phone: '1', ownershipPct: 900 },
        ],
        business: { city: 'Town', zip: 'z'.repeat(100), injected: 'value' } as never,
      },
    );
    expect(out.scalars).toEqual({ naics: '5411' });
    expect(out.recordDetails!.owners).toEqual([
      { firstName: 'Ok', lastName: '', email: '', phone: '1', ownershipPct: null },
    ]);
    expect(out.recordDetails!.business).toEqual({ city: 'Town' });
  });

  it('caps the number of owners', () => {
    const owners = Array.from({ length: 50 }, (_, i) => ({
      firstName: `O${i}`,
      lastName: '',
      email: '',
      phone: '',
      ownershipPct: null,
    }));
    const out = sanitizeParsedRecord(undefined, { owners });
    expect(out.recordDetails!.owners).toHaveLength(20);
    expect(out.scalars).toBeUndefined();
  });
});

describe('upload helpers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sus-sec-unit-'));

  it('hasPdfHeader accepts a PDF and rejects other bytes declared as one', async () => {
    const pdf = join(dir, 'a.pdf');
    const fake = join(dir, 'b.pdf');
    writeFileSync(pdf, '%PDF-1.4\n%%EOF\n');
    writeFileSync(fake, '<html><script>alert(1)</script></html>');
    expect(await hasPdfHeader(pdf)).toBe(true);
    expect(await hasPdfHeader(fake)).toBe(false);
  });

  it('isInsideRoot only allows paths under the uploads root', () => {
    const root = join(dir, 'uploads');
    expect(isInsideRoot(root, join(root, 'org', 'deal', 'f.pdf'))).toBe(true);
    expect(isInsideRoot(root, join(root, '..', 'elsewhere.pdf'))).toBe(false);
    expect(isInsideRoot(root, root)).toBe(false);
    expect(isInsideRoot(root, join(dir, 'uploads-evil', 'f.pdf'))).toBe(false);
  });
});

describe('createRateLimitMiddleware', () => {
  function run(mw: ReturnType<typeof createRateLimitMiddleware>, path = '/deals', ip = '10.0.0.1') {
    const res = {
      statusCode: 200,
      headers: {} as Record<string, string>,
      body: undefined as unknown,
      setHeader(k: string, v: string) {
        this.headers[k] = v;
      },
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(b: unknown) {
        this.body = b;
        return this;
      },
    };
    const next = jest.fn() as unknown as NextFunction;
    mw({ path, ip, socket: {} } as unknown as Request, res as unknown as Response, next);
    return { res, next: next as unknown as jest.Mock };
  }

  it('answers 429 with Retry-After past the limit, per client, and never on /health', () => {
    const mw = createRateLimitMiddleware({ max: 3, windowMs: 60_000 });
    for (let i = 0; i < 3; i++) expect(run(mw).next).toHaveBeenCalled();
    const over = run(mw);
    expect(over.next).not.toHaveBeenCalled();
    expect(over.res.statusCode).toBe(429);
    expect(over.res.headers['Retry-After']).toBeDefined();
    expect(over.res.body).toEqual({
      error: 'rate_limited',
      code: 'rate_limited',
      message: 'Rate limit exceeded.',
    });
    expect(run(mw, '/deals', '10.0.0.2').next).toHaveBeenCalled();
    expect(run(mw, '/health').next).toHaveBeenCalled();
  });
});

describe('toParseJobView', () => {
  it('returns status and outcome, never the worker id, lease or failure reason', () => {
    const view = toParseJobView({
      id: 'j1',
      dealId: 'd1',
      dealFileId: 'f1',
      status: 'needs_attention',
      attempts: 1,
      latencyMs: 12,
      createdAt: new Date(0),
      completedAt: new Date(1),
      warnings: {
        outcome: {
          state: 'needs_attention',
          manual_entry_available: true,
          reason: 'parse failed | path=/data/sus-uploads/org/deal/x.pdf | detail=java stack',
        },
      },
      ...({ workerId: 'host-1', visibleAt: new Date(2) } as object),
    } as never);
    expect(view.outcome).toEqual({ state: 'needs_attention', manualEntryAvailable: true });
    const json = JSON.stringify(view);
    expect(json).not.toMatch(/sus-uploads|java stack|host-1|workerId|visibleAt|reason/);
  });
});
