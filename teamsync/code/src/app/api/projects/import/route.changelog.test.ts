import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * v2.0.5 P5 regression tests for POST /api/projects/import — the changelog
 * versioning fields (changelog_mode / changelog_cadence_days / changelog_label).
 *
 * Before the fix the import create path OMITTED these fields, so imported
 * projects silently fell back to the schema default (changelog_mode:'date').
 * These tests pin the two halves of the fix:
 *   1. VALIDATE — bad values are rejected with 400, mirroring the PATCH
 *      /api/projects/[id] boundary check (enum / positive-integer / ≤50-char).
 *   2. PERSIST — well-formed values are passed into Project.create; absent
 *      fields are NOT set (so the model defaults apply → backward-compatible).
 *
 * Follows the repo's route-test convention (see notifications/poll/route.test.ts):
 * mock `withAuth` + the lib-gates so we assert the route's HTTP contract without
 * GitHub or Mongo. Lives in a sibling file to leave the it.todo scaffold in
 * route.test.ts (and its MongoMemoryServer setup) untouched.
 */

// ── Auth: pass-through wrapper injecting a synthetic user ──────────────────
let mockUser: { _id: string };
vi.mock('@/lib/auth', () => ({
  withAuth:
    (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) =>
    async (req: NextRequest, ctx: unknown) =>
      handler(req, ctx, mockUser),
}));

// ── DB / audit no-ops ──────────────────────────────────────────────────────
vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/audit', () => ({ recordAudit: vi.fn().mockResolvedValue(undefined) }));
// The per-account limiter needs a database; these tests stub it out.
vi.mock('@/lib/rate-limit', () => ({ rateLimitResponse: async () => null }));

// ── GitHub-app lib-gate stubs ──────────────────────────────────────────────
const checkAppInstalledOnRepoMock = vi.fn();
const getRepoFileContentMock = vi.fn();
const putRepoFileContentsMock = vi.fn();
const checkRepoAccessMock = vi.fn();
vi.mock('@/lib/github-app', () => ({
  checkAppInstalledOnRepo: (...a: unknown[]) => checkAppInstalledOnRepoMock(...a),
  getRepoFileContent: (...a: unknown[]) => getRepoFileContentMock(...a),
  putRepoFileContents: (...a: unknown[]) => putRepoFileContentsMock(...a),
  checkRepoAccess: (...a: unknown[]) => checkRepoAccessMock(...a),
  withFreshToken: (_account: unknown, op: (token: string) => Promise<unknown>) => op('user-token'),
}));

// The caller has a stored GitHub token (lib/github-tokens.ts).
vi.mock('@/lib/github-tokens', () => ({ hasGitHubToken: async () => true }));

// ── Project model: findOne (duplicate check) + create (capture doc) ─────────
const findOneMock = vi.fn();
const createMock = vi.fn();
vi.mock('@/models/Project', () => ({
  default: {
    findOne: (...a: unknown[]) => findOneMock(...a),
    create: (...a: unknown[]) => createMock(...a),
  },
}));

import { POST } from './route';

function makeReq(body: unknown) {
  return new NextRequest('http://localhost:3000/api/projects/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const CTX = { params: Promise.resolve({}) };

/** A minimal valid import body (yml already exists → no write path). */
function baseBody(overrides: Record<string, unknown> = {}) {
  return {
    url: 'https://github.com/acme/widgets',
    classification: 'coding',
    title: 'Widgets',
    description: 'a widget factory',
    paths: [],
    tags: [],
    tracking_mode: 'manual',
    _import_meta: {
      owner: 'acme',
      name: 'widgets',
      default_branch: 'main',
      yml_exists: true,
      yml_was_malformed: false,
      detected_sections: [],
    },
    ...overrides,
  };
}

describe('POST /api/projects/import — changelog versioning (v2.0.5 P5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { _id: 'acct-1' };
    checkRepoAccessMock.mockResolvedValue({ access: true, default_branch: 'main', can_push: true });
    checkAppInstalledOnRepoMock.mockResolvedValue(true);
    // Non-null → ymlExistsNow=true → putRepoFileContents is skipped.
    getRepoFileContentMock.mockResolvedValue({ content: 'x' });
    putRepoFileContentsMock.mockResolvedValue({});
    // No duplicate project linked to the repo.
    findOneMock.mockReturnValue({
      select: () => ({ lean: () => Promise.resolve(null) }),
    });
    createMock.mockResolvedValue({ _id: 'newproj' });
  });

  it('persists changelog_mode/cadence/label into Project.create when present', async () => {
    const res = await POST(
      makeReq(
        baseBody({
          changelog_mode: 'version',
          changelog_cadence_days: 14,
          changelog_label: 'rc',
        }),
      ),
      CTX,
    );
    expect(res.status).toBe(201);
    expect(createMock).toHaveBeenCalledTimes(1);
    const doc = createMock.mock.calls[0][0] as Record<string, unknown>;
    expect(doc.changelog_mode).toBe('version');
    expect(doc.changelog_cadence_days).toBe(14);
    expect(doc.changelog_label).toBe('rc');
  });

  it('omits changelog fields from Project.create when absent (model defaults apply)', async () => {
    const res = await POST(makeReq(baseBody()), CTX);
    expect(res.status).toBe(201);
    const doc = createMock.mock.calls[0][0] as Record<string, unknown>;
    expect('changelog_mode' in doc).toBe(false);
    expect('changelog_cadence_days' in doc).toBe(false);
    expect('changelog_label' in doc).toBe(false);
  });

  it('returns 400 when changelog_mode is not "version" | "date"', async () => {
    const res = await POST(makeReq(baseBody({ changelog_mode: 'bogus' })), CTX);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('This project could not be saved. Check the form and try again.');
    expect(createMock).not.toHaveBeenCalled();
  });

  it('returns 400 when changelog_cadence_days is not a positive integer', async () => {
    const res = await POST(makeReq(baseBody({ changelog_cadence_days: 0 })), CTX);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Cadence must be a positive whole number of days.');
    expect(createMock).not.toHaveBeenCalled();
  });

  it('returns 400 when changelog_label exceeds TEXT.changelogLabel (40) chars', async () => {
    const res = await POST(
      makeReq(baseBody({ changelog_label: 'x'.repeat(41) })),
      CTX,
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Changelog label must be 40 characters or fewer.');
    expect(createMock).not.toHaveBeenCalled();
  });

  it('accepts a 40-character changelog_label and a 365-day cadence; refuses 366 days and a label with a control character', async () => {
    expect((await POST(makeReq(baseBody({ changelog_label: 'x'.repeat(40), changelog_cadence_days: 365 })), CTX)).status).toBe(201);
    const longCadence = await POST(makeReq(baseBody({ changelog_cadence_days: 366 })), CTX);
    expect(longCadence.status).toBe(400);
    expect((await longCadence.json()).error).toBe('This project could not be saved. Check the form and try again.');
    expect((await POST(makeReq(baseBody({ changelog_label: 'mvp\u202e' })), CTX)).status).toBe(400);
    expect(createMock).toHaveBeenCalledTimes(1);
  });
});
