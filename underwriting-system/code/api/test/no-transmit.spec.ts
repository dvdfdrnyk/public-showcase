// no-transmit.spec.ts — the NO-TRANSMISSION guarantee (Plan 10-13, Task 2 — req 11; T-10-59).
//
// Runs in the FAST unit runner (jest.config.js; *.spec.ts, no live DB). Proves the
// load-bearing SPEC boundary: Phase 10 TRANSMITS NOTHING. A real email send is Phase 11.
//
// Two assertions:
//   1. NO outbound network call is made during `send`: the global fetch + http/https
//      request/get are spied; after a full send (consent present, lender unlocked, package
//      assembled, email body built, SendRecord written) NONE of them is called.
//   2. The API package.json carries NO email-transmission dependency (nodemailer / @sendgrid /
//      aws-sdk SES / postmark / mailgun / emailjs / smtp*) in dependencies or devDependencies
//      — there is no code path that COULD transmit.
//
// ReviewService.send is exercised against a Prisma double + consent/dup/audit doubles so the
// guarantee is asserted directly without seeding/leaking rows. PackageService + EmailBodyService
// are the REAL services (they do file IO into tmp + pure string building — neither transmits).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ReviewService } from '../src/review/review.service';
import { PackageService } from '../src/review/package.service';
import { EmailBodyService } from '../src/review/email-body.service';
import { DealsService } from '../src/deals/deals.service';

const ORG = 'org_aaaa1111';
const DEAL = 'deal_a0001';
const LENDER = 'lender_x';

/** A minimal Prisma double exposing only the delegates the send path touches. */
function makePrismaDouble() {
  return {
    deal: {
      findFirst: jest.fn(() =>
        Promise.resolve({
          id: DEAL,
          orgId: ORG,
          legalName: 'Northgate Provisions LLC',
          dba: null,
          ein: '11-2223333',
          naics: '722511',
          state: 'NY',
          timeInBusinessMonths: 24,
          entityType: 'LLC',
          consentArtifactId: 'consent_file_1', // consent PRESENT -> the gate passes
        }),
      ),
      updateMany: jest.fn(() => Promise.resolve({ count: 1 })),
    },
    dealFile: { findMany: jest.fn(() => Promise.resolve([])) },
    submissionPackage: {
      findFirst: jest.fn(() => Promise.resolve(null)),
      create: jest.fn((arg: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: 'pkg_1', ...arg.data }),
      ),
    },
    lender: {
      findFirst: jest.fn(() =>
        Promise.resolve({ id: LENDER, orgId: ORG, name: 'Apex Funding LLC' }),
      ),
    },
    sendRecord: {
      findFirst: jest.fn(() => Promise.resolve(null)),
      create: jest.fn((arg: { data: Record<string, unknown> }) =>
        Promise.resolve({ id: 'send_1', sentAt: new Date(), ...arg.data }),
      ),
    },
  };
}

/** A dup-guard double: never locked. */
const dupUnlocked = { isLocked: jest.fn(() => Promise.resolve({ locked: false })) };
/** An audit double. */
const auditDouble = { record: jest.fn(() => Promise.resolve()) };

describe('NO-TRANSMISSION guarantee (Plan 10-13, req 11; T-10-59)', () => {
  it('send makes ZERO outbound network calls (no email is transmitted)', async () => {
    // Save + monkeypatch every outbound primitive with a counting spy. (jest.spyOn on the
    // node:http / node:https namespace exports is not portable across Node versions — the
    // exports are non-configurable — so we swap the function refs directly and restore them.)
    // The CommonJS module objects (via require) have WRITABLE properties — unlike the ESM
    // `import * as http` namespace (getter-only), which cannot be monkeypatched.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const http = require('node:http') as Record<string, (...a: unknown[]) => unknown>;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const https = require('node:https') as Record<string, (...a: unknown[]) => unknown>;

    const prevFetch = (globalThis as { fetch?: unknown }).fetch;
    const calls = { fetch: 0, httpReq: 0, httpsReq: 0, httpGet: 0, httpsGet: 0 };

    const fetchSpy = (...args: unknown[]) => {
      calls.fetch++;
      void args;
      return Promise.reject(new Error('network blocked in no-transmit test'));
    };
    (globalThis as { fetch?: unknown }).fetch = fetchSpy;

    const orig = {
      httpReq: http.request,
      httpsReq: https.request,
      httpGet: http.get,
      httpsGet: https.get,
    };
    http.request = (...a: unknown[]) => {
      calls.httpReq++;
      return orig.httpReq.apply(http, a as never);
    };
    https.request = (...a: unknown[]) => {
      calls.httpsReq++;
      return orig.httpsReq.apply(https, a as never);
    };
    http.get = (...a: unknown[]) => {
      calls.httpGet++;
      return orig.httpGet.apply(http, a as never);
    };
    https.get = (...a: unknown[]) => {
      calls.httpsGet++;
      return orig.httpsGet.apply(https, a as never);
    };

    const prisma = makePrismaDouble();
    const packages = new PackageService(prisma as never);
    const emailBody = new EmailBodyService();
    // DealsService.assertConsent is a static gate; the instance is only needed for DI shape.
    const deals = {} as DealsService;
    // The third send-gate (10.5-05) calls countUnresolved; a double returning 0 means no open
    // discrepancy blocks this no-transmission send (the gate is exercised in the e2e suite).
    const discrepanciesDouble = { countUnresolved: async () => 0 };
    const svc = new ReviewService(
      prisma as never,
      packages,
      emailBody,
      deals,
      dupUnlocked as never,
      auditDouble as never,
      discrepanciesDouble as never,
    );

    const result = await svc.send({
      orgId: ORG,
      dealId: DEAL,
      lenderIds: [LENDER],
      actorId: 'user_1',
    });

    // The send produced a per-send record artifact (the lenderIds path returns the records) ...
    const records = result as Array<{ contentsHash: string; recipients: string[] }>;
    expect(records).toHaveLength(1);
    expect(typeof records[0].contentsHash).toBe('string');
    expect(records[0].recipients.length).toBeGreaterThan(0);

    // ... and NOTHING was transmitted (no fetch, no http/https request/get).
    // Restore the primitives FIRST so a failed expectation does not leave them patched.
    http.request = orig.httpReq;
    https.request = orig.httpsReq;
    http.get = orig.httpGet;
    https.get = orig.httpsGet;
    (globalThis as { fetch?: unknown }).fetch = prevFetch;

    expect(calls.fetch).toBe(0);
    expect(calls.httpReq).toBe(0);
    expect(calls.httpsReq).toBe(0);
    expect(calls.httpGet).toBe(0);
    expect(calls.httpsGet).toBe(0);
  });

  it('the API package.json carries NO email-transmission dependency', () => {
    const pkgPath = join(__dirname, '..', 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    const names = Object.keys(allDeps);

    const FORBIDDEN = [
      /^nodemailer/i,
      /^@sendgrid\//i,
      /^postmark/i,
      /^mailgun/i,
      /^@aws-sdk\/client-ses/i,
      /^aws-sdk$/i, // bundles SES
      /^emailjs/i,
      /^@mailchimp\//i,
      /^smtp/i,
    ];
    const offenders = names.filter((n) => FORBIDDEN.some((re) => re.test(n)));
    expect(offenders).toEqual([]);
  });
});
