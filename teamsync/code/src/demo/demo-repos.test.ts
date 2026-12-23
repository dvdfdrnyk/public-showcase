import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'crypto';
import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { runWithRequestContext } from '@/lib/request-context';
import { setDemoCodeKeys, signInWithCode, throughFrontDoor } from '@/test-utils/demo-session';

/**
 * The demo copy's repos (spec R2-1): GitHub-backed screens read the shared
 * snapshots in demo_base, with each copy's task changes (repo_changes) laid
 * over them. Covers the repo tab, wikilinks, changelogs, tasks and sub-tasks,
 * the timeline's rollup data, "My Inbox", importing and linking a curated
 * repo, two codes never sharing changes, the return-visit move, the
 * blocked repo writes, and that nothing reaches GitHub.
 */

const outbound: string[] = [];

let mongod: MongoMemoryServer;
let client: MongoClient;
let addressSeq = 0;
const freshAddress = () => `198.51.100.${++addressSeq}`;

function control<T>(fn: () => Promise<T>): Promise<T> {
  return runWithRequestContext({ requestId: randomUUID(), path: '/test' }, fn);
}

async function visitor(): Promise<{ codeId: string; cookie: string }> {
  const { createDemoCode } = await import('@/lib/demo-codes');
  const { code, codeId } = await control(() => createDemoCode('Repos test'));
  return { codeId, cookie: await signInWithCode(code, freshAddress()) };
}

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

async function call(
  handler: Handler,
  method: string,
  path: string,
  cookie: string,
  { body, params }: { body?: unknown; params?: Record<string, string> } = {},
): Promise<Response> {
  return throughFrontDoor(cookie, path, () =>
    handler(
      new NextRequest(`http://localhost${path}`, {
        method,
        headers: { cookie, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
      (params ? { params: Promise.resolve(params) } : {}) as never,
    ),
  );
}

const copy = (codeId: string) => client.db(`demo_code_${codeId}`);
async function projectId(codeId: string, slug: string): Promise<string> {
  return String((await copy(codeId).collection('projects').findOne({ slug }))!._id);
}
const today = () => new Date().toISOString().slice(0, 10);
const dayFrom = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri('teamsync-demo-repos-test');
  process.env.JWT_SECRET = 'test-secret-demo-repos-0123456789abcdef';
  process.env.DEMO_MODE = 'true';
  setDemoCodeKeys();
  client = await MongoClient.connect(mongod.getUri());
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  // Anything that tried GitHub would go through fetch (Octokit included).
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      outbound.push(String(input));
      return new Response('{}', { status: 500 });
    }),
  );
}, 120_000);

afterAll(async () => {
  vi.unstubAllGlobals();
  await client?.close();
  await mongoose.disconnect();
  await mongod?.stop();
  for (const k of ['MONGODB_URI', 'JWT_SECRET', 'DEMO_MODE', 'DEMO_CODE_HASH_KEY', 'DEMO_CODE_ENCRYPTION_KEY']) delete process.env[k];
});

describe('demo_base', () => {
  it('the captured public repos carry no third-party text, no test or spam issues, and no real logins', async () => {
    const { bundledSnapshots } = await import('@/lib/demo-base');
    const { PUBLIC_EXCLUDED_FILES, PUBLIC_EXCLUDED_ISSUES, PUBLIC_AUTHOR_PLACEHOLDER } = await import('@/demo/repos/public-clean');
    const publics = bundledSnapshots().filter((s) => s.kind === 'public');
    expect(publics).toHaveLength(2);
    for (const s of publics) {
      const repo = `${s.owner}/${s.name}`;
      const paths = new Set(s.files.map((f) => f.path));
      for (const p of PUBLIC_EXCLUDED_FILES[repo] ?? []) expect(paths.has(p), p).toBe(false);
      const numbers = new Set(s.issues.map((i) => i.number));
      for (const n of PUBLIC_EXCLUDED_ISSUES[repo] ?? []) expect(numbers.has(n), `${repo}#${n}`).toBe(false);
      expect(new Set(s.issues.map((i) => i.user))).toEqual(new Set([PUBLIC_AUTHOR_PLACEHOLDER]));
      expect(s.issues.flatMap((i) => i.assignees)).toEqual([]);
      expect(s.files.some((f) => /Kevin Kelly/.test(f.content ?? '') && (f.content ?? '').length > 2_000)).toBe(false);
      // Each issue's body is only the approved capture line (text pass row 129).
      for (const i of s.issues) {
        expect(i.body, `${repo}#${i.number}`).toBe(
          `Captured from [${repo}#${i.number}](https://github.com/${repo}/issues/${i.number}). The full discussion is on GitHub.`,
        );
      }
    }
  });

  it('loads the 7 sample repos and the captured public ones once, and again only when they change', async () => {
    const { demoBaseVersion, forgetDemoBase, baseRepos } = await import('@/lib/demo-base');
    const v = await control(() => demoBaseVersion());
    const repos = await control(() => baseRepos());
    expect(repos.filter((r) => r.kind === 'sample')).toHaveLength(7);
    expect(repos.filter((r) => r.kind === 'public').map((r) => `${r.owner}/${r.name}`).sort()).toEqual(['kepano/kepano-obsidian', 'pmndrs/zustand']);
    for (const r of repos.filter((x) => x.kind === 'public')) {
      expect(r.license?.spdx).toBe('MIT');
      expect(await client.db('demo_base').collection('repo_files').findOne({ v, repo: `${r.owner}/${r.name}`, path: r.license!.path })).toBeTruthy();
    }
    const meta = await client.db('demo_base').collection('meta').findOne({ _id: 'manifest' as never });
    forgetDemoBase();
    expect(await control(() => demoBaseVersion())).toBe(v);
    const again = await client.db('demo_base').collection('meta').findOne({ _id: 'manifest' as never });
    expect(again!.loaded_at.getTime()).toBe(meta!.loaded_at.getTime());
  });
});

describe('the repo tab', () => {
  it('every sample repo has the coding scaffold, so none shows the deviation banner', async () => {
    const { SAMPLE_REPOS } = await import('@/demo/repos/sample');
    const { detectDeviations } = await import('@/lib/github/conventions');
    for (const repo of SAMPLE_REPOS) {
      const entries = repo.files.map((f) => ({ path: f.path, type: 'blob' as const, sha: f.sha }));
      const report = detectDeviations({ classification: 'coding', tree_entries: entries, truncated: false });
      expect([repo.name, report.deviations]).toEqual([repo.name, []]);
    }
  });

  it('serves the structure, files, wikilinks, backlinks and changelogs from the snapshot, read-only', async () => {
    const { codeId, cookie } = await visitor();
    const id = await projectId(codeId, 'harbor-mobile-2');
    const params = { id };

    const structure = await import('@/app/api/projects/[id]/repo/structure/route');
    const s = await call(structure.GET as Handler, 'GET', `/api/projects/${id}/repo/structure`, cookie, { params });
    expect(s.status).toBe(200);
    const body = await s.json();
    expect(body.deviations.deviations).toEqual([]); // no "deviates from the canonical structure" banner
    const sections = body.sections as Array<{ name: string; files: Array<{ path: string }> }>;
    expect(sections.find((x) => x.name === 'Tests')!.files.map((f) => f.path)).toEqual(['tests/sync/queue.test.ts']);
    expect(sections.find((x) => x.name === 'Docs')!.files.map((f) => f.path)).toContain('docs/offline-sync.md');

    const fileRoute = await import('@/app/api/projects/[id]/repo/file/route');
    const f = await call(fileRoute.GET as Handler, 'GET', `/api/projects/${id}/repo/file?path=docs/offline-sync.md`, cookie, { params });
    expect(f.status).toBe(200);
    expect((await f.json()).content).toContain('# Offline sync');

    const backlinks = await import('@/app/api/projects/[id]/wikilinks/backlinks/route');
    const b = await call(backlinks.GET as Handler, 'GET', `/api/projects/${id}/wikilinks/backlinks?path=docs/photo-capture.md`, cookie, { params });
    expect((await b.json()).backlinks.map((x: { source_path: string }) => x.source_path)).toEqual(expect.arrayContaining(['docs/offline-sync.md', 'README.md']));

    const resolve = await import('@/app/api/projects/[id]/wikilinks/resolve/route');
    const r = await call(resolve.GET as Handler, 'GET', `/api/projects/${id}/wikilinks/resolve?target=decisions`, cookie, { params });
    expect(await r.json()).toEqual({ kind: 'resolved', path: 'docs/decisions.md' });

    const changelog = await import('@/app/api/projects/[id]/changelog/route');
    const c = await call(changelog.GET as Handler, 'GET', `/api/projects/${id}/changelog`, cookie, { params });
    expect((await c.json()).changelogs.map((e: { bucket: string }) => e.bucket)).toEqual(['v2.0.0-beta.2', 'v2.0.0-beta.1']);

    const permissions = await import('@/app/api/projects/[id]/repo/permissions/route');
    expect(await (await call(permissions.GET as Handler, 'GET', `/api/projects/${id}/repo/permissions?branch=main`, cookie, { params })).json()).toEqual({
      canPush: false,
      branchProtected: false,
    });
    const refresh = await import('@/app/api/projects/[id]/repo/refresh/route');
    const rf = await call(refresh.POST as Handler, 'POST', `/api/projects/${id}/repo/refresh`, cookie, { params });
    expect(rf.status).toBe(200);
    expect((await rf.json()).updated).toBe(false);
    const access = await import('@/app/api/projects/[id]/github/check-access/route');
    const ca = await call(access.POST as Handler, 'POST', `/api/projects/${id}/github/check-access`, cookie, { params });
    expect((await ca.json()).access).toBe(true);
    // Reads sent as POSTs: no save toast, nothing logged or counted as a save.
    expect([rf.headers.get('x-demo-saved'), ca.headers.get('x-demo-saved')]).toEqual([null, null]);
    expect(await client.db('demo_control').collection('demo_actions').countDocuments({ code_id: codeId, outcome: 'saved' })).toBe(0);
  });

  it('a date-named changelog bucket moves to the copy’s now', async () => {
    const { codeId, cookie } = await visitor();
    const id = await projectId(codeId, 'design-tokens');
    const changelog = await import('@/app/api/projects/[id]/changelog/route');
    const c = await call(changelog.GET as Handler, 'GET', `/api/projects/${id}/changelog`, cookie, { params: { id } });
    // Written one day before the snapshot's capture; read one day before the copy's seeding.
    expect((await c.json()).changelogs.map((e: { bucket: string }) => e.bucket)).toEqual([dayFrom(today(), -1)]);
  });

  it('repo file writes and the GitHub-only writes stay blocked with the toast', async () => {
    const { codeId, cookie } = await visitor();
    const id = await projectId(codeId, 'harbor-mobile-2');
    const params = { id };
    const write = await import('@/app/api/projects/[id]/repo/file/write/route');
    const w = await call(write.PUT as Handler, 'PUT', `/api/projects/${id}/repo/file/write`, cookie, { body: { path: 'README.md', content: 'x' }, params });
    expect([w.status, w.headers.get('x-demo-blocked')]).toEqual([403, 'repoFiles']);
    const preview = await import('@/app/api/projects/[id]/github/preview/route');
    const p = await call(preview.POST as Handler, 'POST', `/api/projects/${id}/github/preview`, cookie, { body: {}, params });
    expect([p.status, p.headers.get('x-demo-blocked')]).toEqual([403, 'migrate']);
    const obsidian = await import('@/app/api/projects/[id]/obsidian-mode/route');
    const o = await call(obsidian.PATCH as Handler, 'PATCH', `/api/projects/${id}/obsidian-mode`, cookie, { body: { mode: 'committed' }, params });
    expect([o.status, o.headers.get('x-demo-blocked')]).toEqual([403, 'github']);
  });
});

describe('tasks', () => {
  it('lists the sample tasks with their front matter, due dates relative to the copy’s now', async () => {
    const { codeId, cookie } = await visitor();
    const id = await projectId(codeId, 'harbor-mobile-2');
    const inbox = await import('@/app/api/projects/[id]/inbox/route');
    const res = await call(inbox.GET as Handler, 'GET', `/api/projects/${id}/inbox?state=all&include=frontmatter&per_page=100`, cookie, { params: { id } });
    expect(res.status).toBe(200);
    const items = (await res.json()).items as Array<{ issue_number: number; due_date?: string; estimated_time?: unknown; sub_issue_numbers?: number[]; assignees: Array<{ login: string; avatar_url: string }>; state: string }>;
    expect(items).toHaveLength(17);
    const crash = items.find((i) => i.issue_number === 8)!;
    expect(crash.due_date).toBe(today()); // due on the snapshot's capture day
    expect(items.find((i) => i.issue_number === 6)!.due_date).toBe(dayFrom(today(), -1));
    expect(items.find((i) => i.issue_number === 4)!.sub_issue_numbers).toEqual([5, 6, 7]);
    expect(crash.assignees[0]).toMatchObject({ login: 'jonah-vell-demo' });
    expect(crash.assignees[0].avatar_url).toMatch(/^data:image\/svg\+xml/);
    expect(items.find((i) => i.issue_number === 10)!.state).toBe('closed');
  });

  it('create, edit, close with actual time, reopen and nest: saved in the copy only', async () => {
    const { codeId, cookie } = await visitor();
    const id = await projectId(codeId, 'harbor-mobile-2');
    const params = { id };
    const inbox = await import('@/app/api/projects/[id]/inbox/route');
    const one = await import('@/app/api/projects/[id]/inbox/[issueNumber]/route');
    const subs = await import('@/app/api/projects/[id]/inbox/[issueNumber]/sub-issues/route');

    const created = await call(inbox.POST as Handler, 'POST', `/api/projects/${id}/inbox`, cookie, {
      body: { title: 'Visitor task', body: 'Check the queue', frontmatter: { due_date: dayFrom(today(), 5), estimated_time: { manual: { value: 3, unit: 'hours' } } }, labels: ['feature'], assignees: ['teamsync-demo-visitor'] },
      params,
    });
    expect(created.status).toBe(201);
    expect(created.headers.get('x-demo-saved')).toBe('1');
    const n = (await created.json()).issue_number as number;
    expect(n).toBe(18); // the next number after the snapshot's 17

    const patch = (number: number, body: unknown) =>
      call(one.PATCH as Handler, 'PATCH', `/api/projects/${id}/inbox/${number}`, cookie, { body, params: { id, issueNumber: String(number) } });
    expect((await patch(n, { title: 'Visitor task, renamed' })).status).toBe(200);
    expect((await patch(n, { state: 'closed', actual_time: { value: 2, unit: 'hours' } })).status).toBe(200);
    const detail = await (await call(one.GET as Handler, 'GET', `/api/projects/${id}/inbox/${n}`, cookie, { params: { id, issueNumber: String(n) } })).json();
    expect(detail.issue).toMatchObject({ title: 'Visitor task, renamed', state: 'closed' });
    expect(detail.issue.frontmatter).toMatchObject({ actual_time: { value: 2, unit: 'hours' }, due_date: dayFrom(today(), 5) });
    expect((await patch(n, { state: 'open' })).status).toBe(200);
    // A sample task edited too: #13 (the after-close sync) is open in the snapshot.
    expect((await patch(13, { state: 'closed' })).status).toBe(200);

    const child = detail.issue.id as number;
    const linked = await call(subs.POST as Handler, 'POST', `/api/projects/${id}/inbox/4/sub-issues`, cookie, { body: { child_issue_id: child }, params: { id, issueNumber: '4' } });
    expect(linked.status).toBe(200);
    const children = await (await call(subs.GET as Handler, 'GET', `/api/projects/${id}/inbox/4/sub-issues`, cookie, { params: { id, issueNumber: '4' } })).json();
    expect(children.items.map((c: { issue_number: number }) => c.issue_number)).toEqual([5, 6, 7, n]);
    expect(children.items.at(-1).frontmatter.estimated_time.manual).toEqual({ value: 3, unit: 'hours' });

    const changes = await copy(codeId).collection('repo_changes').find({}).toArray();
    expect(changes.map((c) => c.number).sort((a, b) => a - b)).toEqual([4, 13, n]);
    expect(await client.db('demo_base').collection('repo_issues').countDocuments({ repo: 'teamsync-sample-co/harbor-mobile', number: n })).toBe(0);
  });

  it('two codes never see each other’s task changes', async () => {
    const a = await visitor();
    const b = await visitor();
    const inbox = await import('@/app/api/projects/[id]/inbox/route');
    const one = await import('@/app/api/projects/[id]/inbox/[issueNumber]/route');
    const idA = await projectId(a.codeId, 'billing-service');
    const idB = await projectId(b.codeId, 'billing-service');
    const list = async (id: string, cookie: string) =>
      (await (await call(inbox.GET as Handler, 'GET', `/api/projects/${id}/inbox?state=all&per_page=100`, cookie, { params: { id } })).json()).items as Array<{ title: string; issue_number: number; state: string }>;
    // #8 (the rounding rule) is open in the snapshot, so a close in A is a real change.
    expect((await list(idA, a.cookie)).find((i) => i.issue_number === 8)!.state).toBe('open');
    await call(inbox.POST as Handler, 'POST', `/api/projects/${idA}/inbox`, a.cookie, { body: { title: 'Only in A', body: '' }, params: { id: idA } });
    await call(one.PATCH as Handler, 'PATCH', `/api/projects/${idA}/inbox/8`, a.cookie, { body: { state: 'closed' }, params: { id: idA, issueNumber: '8' } });
    const inA = await list(idA, a.cookie);
    const inB = await list(idB, b.cookie);
    expect(inA.some((i) => i.title === 'Only in A')).toBe(true);
    expect(inB.some((i) => i.title === 'Only in A')).toBe(false);
    expect(inA.find((i) => i.issue_number === 8)!.state).toBe('closed');
    expect(inB.find((i) => i.issue_number === 8)!.state).toBe('open');
  });

  it('a return visit moves the snapshot’s dates and the copy’s own changes together (R2-2)', async () => {
    const { codeId, cookie } = await visitor();
    const id = await projectId(codeId, 'harbor-mobile-2');
    const inbox = await import('@/app/api/projects/[id]/inbox/route');
    await call(inbox.POST as Handler, 'POST', `/api/projects/${id}/inbox`, cookie, {
      body: { title: 'Due in three days', body: '', frontmatter: { due_date: dayFrom(today(), 3) } },
      params: { id },
    });
    const DemoCode = (await import('@/models/DemoCode')).default;
    const { forgetDemoCodeState } = await import('@/lib/demo-codes');
    const away = 30 * 3_600_000;
    const lastUse = new Date(Date.now() - away);
    await control(() => DemoCode.updateOne({ code_id: codeId }, { $set: { last_used_at: lastUse } }));
    forgetDemoCodeState(codeId);
    const days = Math.floor(Date.now() / 86_400_000) - Math.floor(lastUse.getTime() / 86_400_000);
    const res = await call(inbox.GET as Handler, 'GET', `/api/projects/${id}/inbox?state=all&per_page=100`, cookie, { params: { id } });
    const items = (await res.json()).items as Array<{ issue_number: number; title: string; due_date?: string }>;
    expect(items.find((i) => i.issue_number === 8)!.due_date).toBe(dayFrom(today(), days));
    expect(items.find((i) => i.title === 'Due in three days')!.due_date).toBe(dayFrom(today(), 3 + days));
  });
});

describe('importing, linking and My Inbox', () => {
  it('imports a curated public repo; its tasks link to the original; other repos are refused', async () => {
    const { codeId, cookie } = await visitor();
    const preview = await import('@/app/api/github/import/preview/route');
    const p = await call(preview.POST as Handler, 'POST', '/api/github/import/preview', cookie, { body: { url: 'https://github.com/pmndrs/zustand' } });
    expect(p.status).toBe(200);
    expect(p.headers.get('x-demo-saved')).toBeNull();
    expect(await p.json()).toMatchObject({ owner: 'pmndrs', name: 'zustand', access: true, can_push: false, readme_present: true });
    const notCurated = await call(preview.POST as Handler, 'POST', '/api/github/import/preview', cookie, { body: { url: 'https://github.com/vercel/next.js' } });
    expect(notCurated.status).toBe(404);

    const importRoute = await import('@/app/api/projects/import/route');
    const created = await call(importRoute.POST as Handler, 'POST', '/api/projects/import', cookie, {
      body: {
        url: 'https://github.com/pmndrs/zustand',
        classification: 'coding',
        title: 'zustand',
        paths: [],
        tags: [],
        tracking_mode: 'manual',
        _import_meta: { owner: 'pmndrs', name: 'zustand', default_branch: 'main', yml_exists: false, yml_was_malformed: false, detected_sections: [] },
      },
    });
    expect(created.status).toBe(201);
    const id = String((await created.json()).project_id);
    expect((await copy(codeId).collection('projects').findOne({ title: 'zustand' }))!.github_repos[0]).toMatchObject({ owner: 'pmndrs', name: 'zustand' });
    const inbox = await import('@/app/api/projects/[id]/inbox/route');
    const items = (await (await call(inbox.GET as Handler, 'GET', `/api/projects/${id}/inbox?state=all&per_page=100`, cookie, { params: { id } })).json()).items as Array<{ html_url: string }>;
    expect(items.length).toBeGreaterThan(50);
    expect(items[0].html_url).toMatch(/^https:\/\/github\.com\/pmndrs\/zustand\/issues\/\d+$/);
  });

  it('links a sample repo to a project and unlinks it, as saves', async () => {
    const { cookie } = await visitor();
    const projects = await import('@/app/api/projects/route');
    const made = await call(projects.POST as Handler, 'POST', '/api/projects', cookie, { body: { title: 'Mine', tracking_mode: 'manual' } });
    const id = String((await made.json()).project._id);
    const link = await import('@/app/api/projects/[id]/github/link/route');
    const l = await call(link.POST as Handler, 'POST', `/api/projects/${id}/github/link`, cookie, {
      body: { catalog_id: 'teamsync-sample-co/design-tokens' },
      params: { id },
    });
    expect(l.status).toBe(200);
    expect(l.headers.get('x-demo-saved')).toBe('1');
    expect((await l.json()).project.github_repos[0]).toMatchObject({ owner: 'teamsync-sample-co', name: 'design-tokens', default_branch: 'main' });
    const unlink = await import('@/app/api/projects/[id]/github/unlink/route');
    const u = await call(unlink.POST as Handler, 'POST', `/api/projects/${id}/github/unlink`, cookie, { params: { id } });
    expect(u.status).toBe(200);
    expect((await u.json()).project.github_repos).toEqual([]);
  });

  it('links only a repo named by its catalog id: a tampered or old-style request is refused and links nothing', async () => {
    const { codeId, cookie } = await visitor();
    const projects = await import('@/app/api/projects/route');
    const made = await call(projects.POST as Handler, 'POST', '/api/projects', cookie, { body: { title: 'Tamper target', tracking_mode: 'manual' } });
    const id = String((await made.json()).project._id);
    const link = await import('@/app/api/projects/[id]/github/link/route');
    const send = (body: unknown) => call(link.POST as Handler, 'POST', `/api/projects/${id}/github/link`, cookie, { body, params: { id } });
    for (const body of [
      { catalog_id: 'vercel/next.js' }, // a real repo, not in the catalog
      { catalog_id: 'teamsync-sample-co/design-tokens/../../vercel/next.js' },
      { catalog_id: 'TEAMSYNC-SAMPLE-CO/DESIGN-TOKENS' }, // not the exact id
      { catalog_id: ['teamsync-sample-co/design-tokens'] },
      { catalog_id: { owner: 'teamsync-sample-co', name: 'design-tokens' } },
      { owner: 'teamsync-sample-co', name: 'design-tokens', classification: 'coding', scaffold_files: [] }, // the old request shape
      {},
    ]) {
      const res = await send(body);
      expect([res.status, (await res.json()).error], JSON.stringify(body)).toEqual([400, 'not_in_catalog']);
    }
    expect((await copy(codeId).collection('projects').findOne({ title: 'Tamper target' }))!.github_repos ?? []).toEqual([]);
    // The catalog decides the repo, branch and classification, whatever else is sent.
    const ok = await send({ catalog_id: 'pmndrs/zustand', owner: 'vercel', name: 'next.js', classification: 'outreach', default_branch: 'evil' });
    expect(ok.status).toBe(200);
    const linked = (await ok.json()).project;
    expect(linked.github_repos).toHaveLength(1);
    expect(linked.github_repos[0]).toMatchObject({ owner: 'pmndrs', name: 'zustand', default_branch: 'main' });
    expect(linked.classification).toBe('coding');
  });

  it('My Inbox lists the visitor’s open tasks across the repos linked in the copy', async () => {
    const { cookie } = await visitor();
    const search = await import('@/app/api/inbox/search/route');
    const res = await call(search.GET as Handler, 'GET', '/api/inbox/search', cookie);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items.length).toBeGreaterThanOrEqual(8);
    for (const item of body.items) {
      expect(item.state).toBe('open');
      expect(item.assignees.some((a: { login: string }) => a.login === 'teamsync-demo-visitor')).toBe(true);
      expect(item.repository_url).toMatch(/^https:\/\/api\.github\.com\/repos\/teamsync-sample-co\//);
    }
  });
});

describe('nothing reaches GitHub', () => {
  it('no request in this file went out', () => {
    expect(outbound).toEqual([]);
  });
});
