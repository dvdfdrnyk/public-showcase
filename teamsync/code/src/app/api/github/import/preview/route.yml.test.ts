import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * POST /api/github/import/preview, for a repository whose .team-sync.yml has
 * problems: the payload carries each problem's code, variant and values, so
 * the import modal can say what is wrong in plain sentences
 * (lib/yml-problem-text.ts; David, 2026-12-21). The validator's own messages
 * never leave the server.
 */

vi.mock('@/lib/auth', () => ({
  withAuth:
    (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) =>
    async (req: NextRequest, ctx: unknown) =>
      handler(req, ctx, { _id: 'acct-1' }),
}));
vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/rate-limit', () => ({ rateLimitResponse: async () => null }));

let ymlContent: string | null = null;
vi.mock('@/lib/github-app', () => ({
  checkAppInstalledOnRepo: async () => true,
  checkRepoAccess: async () => ({ access: true, default_branch: 'main', can_push: true }),
  getRepoMetadata: async () => ({ default_branch: 'main', description: null }),
  getRepoFileContent: async ({ path }: { path: string }) =>
    path === '.team-sync.yml' && ymlContent !== null ? { content: ymlContent } : null,
  getRepoTreeDepth1: async () => ({ entries: [] }),
  withFreshToken: (_account: unknown, op: (token: string) => Promise<unknown>) => op('user-token'),
}));
vi.mock('@/models/Project', () => ({
  default: {
    findOne: () => ({ select: () => ({ lean: async () => null }) }),
    distinct: async () => [],
  },
}));

import { POST } from './route';
import { ymlProblemSentence, type YmlProblem } from '@/lib/yml-problem-text';

const probe = async () => {
  const res = await POST(
    new NextRequest('http://localhost:3000/api/github/import/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://github.com/acme/repo' }),
    }),
    { params: Promise.resolve({}) },
  );
  return { status: res.status, body: (await res.json()) as { yml_status: string; yml_errors?: YmlProblem[] } };
};

describe('POST /api/github/import/preview: .team-sync.yml problems', () => {
  beforeEach(() => {
    ymlContent = null;
  });

  it('sends codes, variants and values, never the validator\'s message', async () => {
    ymlContent = 'schema_version: 2\nclassification: ""\nwidgets: 3\n';
    const { status, body } = await probe();
    expect(status).toBe(200);
    expect(body.yml_status).toBe('exists_malformed');
    expect(body.yml_errors).toEqual([
      { severity: 'error', code: 'missing_classification', variant: 'empty' },
      { severity: 'error', code: 'unknown_top_level_key', subject: 'widgets' },
    ]);
    const raw = JSON.stringify(body);
    expect(raw).not.toContain('"message"');
    expect(raw).not.toContain('non-empty string');
    expect(raw).not.toContain('Unknown top-level key');
    expect(body.yml_errors!.map(ymlProblemSentence)).toEqual([
      "classification can't be empty. Give it a value such as coding.",
      "TeamSync doesn't know the setting widgets. Remove it or check its spelling.",
    ]);
  });

  it('a syntax error carries its line, not the parser\'s text', async () => {
    ymlContent = 'schema_version: 2\nclassification: [coding\n';
    const { body } = await probe();
    expect(body.yml_status).toBe('exists_malformed');
    const problem = body.yml_errors![0];
    expect(problem.code).toBe('parse_failed');
    expect(problem.variant).toBe('syntax');
    expect(JSON.stringify(body)).not.toContain('"message"');
  });
});
