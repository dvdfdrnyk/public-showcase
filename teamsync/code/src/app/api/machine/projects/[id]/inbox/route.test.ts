/**
 * GET /api/machine/projects/:id/inbox: `?page` and `?per_page` are plain whole
 * numbers in range (RANGE.page, RANGE.perPage), checked before the project or
 * GitHub is touched: each distinct page is a GitHub call and a cache row.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const h = vi.hoisted(() => ({
  listIssues: vi.fn(),
  validateProjectAndRepo: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  withAuth:
    (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) =>
    (req: NextRequest, ctx: unknown) =>
      handler(req, ctx, { _id: 'owner-1', role: 'member' }),
}));
vi.mock('@/lib/inbox/issues', () => ({ listIssues: h.listIssues }));
vi.mock('@/app/api/projects/[id]/inbox/_shared', () => ({
  validateProjectAndRepo: h.validateProjectAndRepo,
  mapInboxError: () => NextResponse.json({ error: 'inbox_error' }, { status: 502 }),
}));

import { GET } from './route';

function call(query: string) {
  return GET(new NextRequest(`http://localhost/api/machine/projects/p1/inbox${query}`), {
    params: Promise.resolve({ id: 'p1' }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  h.validateProjectAndRepo.mockResolvedValue({ ok: true, repo: { owner: 'acme', name: 'repo' } });
  h.listIssues.mockResolvedValue([]);
});

describe('GET /api/machine/projects/:id/inbox paging', () => {
  it('defaults to page 1 of 30 when neither is given', async () => {
    expect((await call('')).status).toBe(200);
    expect(h.listIssues).toHaveBeenCalledWith(expect.objectContaining({ page: 1, per_page: 30, state: 'open' }));
  });

  it('takes the edges of each range: page 1 and 1,000, per_page 1 and 100', async () => {
    for (const [query, page, per_page] of [
      ['?page=1&per_page=1', 1, 1],
      ['?page=1000&per_page=100', 1000, 100],
    ] as const) {
      h.listIssues.mockClear();
      expect((await call(query)).status, query).toBe(200);
      expect(h.listIssues).toHaveBeenCalledWith(expect.objectContaining({ page, per_page }));
    }
  });

  it('refuses a page outside 1-1,000 or not a plain whole number, before the project is looked up', async () => {
    for (const page of ['0', '1001', '1.5', '1e3', 'Infinity', '-1', '0x10', '', ' 2']) {
      const res = await call(`?page=${encodeURIComponent(page)}`);
      expect(res.status, page).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_page' });
    }
    expect(h.validateProjectAndRepo).not.toHaveBeenCalled();
    expect(h.listIssues).not.toHaveBeenCalled();
  });

  it('refuses a per_page outside 1-100 or not a plain whole number', async () => {
    for (const perPage of ['0', '101', '2.5', '1e2', 'abc']) {
      const res = await call(`?per_page=${encodeURIComponent(perPage)}`);
      expect(res.status, perPage).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_per_page' });
    }
    expect(h.listIssues).not.toHaveBeenCalled();
  });
});
