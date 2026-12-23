/**
 * Input checks on project sub-routes (security sweep): types, sizes and ids
 * are checked before anything is stored, and malformed input answers 400/404
 * instead of a 500.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { COUNT, TEXT } from '@/lib/limits';

let mongod: MongoMemoryServer;
let cookie: string;
let projectId: string;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'project-input-secret-at-least-32-characters';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  const Account = (await import('@/models/Account')).default;
  const Project = (await import('@/models/Project')).default;
  const { makeAuthCookie } = await import('@/test-utils/auth');
  const member = await Account.create({ name: 'Member', email: 'pi-member@example.com', status: 'active' });
  cookie = await makeAuthCookie(String(member._id));
  projectId = String((await Project.create({ title: 'Inputs', created_by: member._id }))._id);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

function req(url: string, method: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) });

describe('PUT /api/projects/:id/todos', () => {
  async function put(todos: unknown, id = projectId) {
    const { PUT } = await import('@/app/api/projects/[id]/todos/route');
    return PUT(req(`http://localhost/api/projects/${id}/todos`, 'PUT', { todos }), ctx({ id }));
  }

  it('stores a valid list, keeping only the known fields', async () => {
    const res = await put([
      { _id: 'a1', text: 'Ship it', completed: false, completed_at: null, created_at: '2026-12-01T00:00:00.000Z', subtodos: [{ _id: 's1', text: 'Sub', completed: true, completed_at: '2026-12-02T00:00:00.000Z' }], $where: 'x', extra: 1 },
    ]);
    expect(res.status).toBe(200);
    const { todos } = await res.json();
    expect(todos[0]).toMatchObject({ _id: 'a1', text: 'Ship it', completed: false });
    expect(todos[0]).not.toHaveProperty('extra');
    expect(todos[0].subtodos[0]).toMatchObject({ _id: 's1', text: 'Sub', completed: true });
  });

  it('refuses bad shapes, types and sizes, and a malformed project id', async () => {
    expect((await put('nope')).status).toBe(400);
    expect((await put([{ text: '' }])).status).toBe(400);
    expect((await put([{ text: 'x'.repeat(TEXT.todoText + 1) }])).status).toBe(400);
    expect((await put([{ text: 'ok', completed: 'yes' }])).status).toBe(400);
    expect((await put([{ text: 'ok', completed_at: 'not a date' }])).status).toBe(400);
    expect((await put(Array.from({ length: COUNT.todosTopLevel + 1 }, () => ({ text: 't' })))).status).toBe(400);
    expect((await put([{ text: 'ok', subtodos: 'x' }])).status).toBe(400);
    expect((await put([], 'not-an-id')).status).toBe(404);
  });

  it('PATCH/DELETE of one todo: malformed ids are 404 and completed must be a boolean', async () => {
    const { PATCH, DELETE } = await import('@/app/api/projects/[id]/todos/[todoId]/route');
    const base = `http://localhost/api/projects/${projectId}/todos`;
    expect((await PATCH(req(`${base}/bad`, 'PATCH', { completed: true }), ctx({ id: projectId, todoId: 'bad' }))).status).toBe(404);
    expect((await PATCH(req(`${base}/bad`, 'PATCH', { completed: 'yes' }), ctx({ id: projectId, todoId: 'bad' }))).status).toBe(400);
    expect((await DELETE(req(`${base}/bad`, 'DELETE'), ctx({ id: projectId, todoId: 'bad' }))).status).toBe(404);
  });
});

describe('tags, section claims, activity', () => {
  it('POST tags: needs a short label with a slug, on a project that exists', async () => {
    const { POST } = await import('@/app/api/projects/[id]/tags/route');
    const post = (label: unknown, id = projectId) => POST(req(`http://localhost/api/projects/${id}/tags`, 'POST', { label }), ctx({ id }));
    expect((await post('Frontend')).status).toBe(201);
    expect((await post('')).status).toBe(400);
    expect((await post('!!!')).status).toBe(400);
    expect((await post('x'.repeat(TEXT.tagLabel + 1))).status).toBe(400);
    expect((await post({ $ne: 1 })).status).toBe(400);
    expect((await post('Real', new mongoose.Types.ObjectId().toString())).status).toBe(404);
    expect((await post('Real', 'bad')).status).toBe(404);
  });

  it('DELETE tags/:slug: a malformed project id is 404', async () => {
    const { DELETE } = await import('@/app/api/projects/[id]/tags/[slug]/route');
    expect((await DELETE(req('http://localhost/api/projects/bad/tags/x', 'DELETE'), ctx({ id: 'bad', slug: 'x' }))).status).toBe(404);
  });

  it('PATCH section-claims: headings are short strings, extra_headings a short list', async () => {
    const { PATCH } = await import('@/app/api/projects/[id]/section-claims/route');
    const patch = (body: unknown) => PATCH(req(`http://localhost/api/projects/${projectId}/section-claims`, 'PATCH', body), ctx({ id: projectId }));
    expect((await patch({ heading: 'Intro', action: 'claim' })).status).toBe(200);
    expect((await patch({ heading: 42, action: 'claim' })).status).toBe(400);
    expect((await patch({ heading: 'x'.repeat(TEXT.sectionHeading + 1), action: 'claim' })).status).toBe(400);
    expect((await patch({ heading: 'Intro', action: 'unclaim', extra_headings: 'abc' })).status).toBe(400);
    expect((await patch({ heading: 'Intro', action: 'unclaim', extra_headings: [1, 2] })).status).toBe(400);
    // Unclaiming a large task sends every descendant id: well over 50 is normal.
    const descendants = Array.from({ length: 600 }, (_, i) => `sub-${i}`);
    expect((await patch({ heading: 'Intro', action: 'unclaim', extra_headings: descendants })).status).toBe(200);
    expect((await patch({ heading: 'Intro', action: 'unclaim', extra_headings: Array(2_001).fill('x') })).status).toBe(400);
  });

  it('GET activity: ?days=abc falls back to 90 days instead of a 500', async () => {
    const { GET } = await import('@/app/api/projects/[id]/activity/route');
    const res = await GET(req(`http://localhost/api/projects/${projectId}/activity?days=abc`, 'GET'), ctx({ id: projectId }));
    expect(res.status).toBe(200);
    expect((await res.json()).activity).toHaveLength(90);
  });
});

describe('POST /api/projects/:id/updates', () => {
  async function post(body: unknown, id = projectId) {
    const { POST } = await import('@/app/api/projects/[id]/updates/route');
    return POST(req(`http://localhost/api/projects/${id}/updates`, 'POST', body), ctx({ id }));
  }

  it('refuses a malformed or unknown project, a non-string body and an over-long synopsis', async () => {
    expect((await post({ synopsis: 'Hi' }, 'bad')).status).toBe(404);
    expect((await post({ synopsis: 'Hi' }, new mongoose.Types.ObjectId().toString())).status).toBe(404);
    expect((await post({ synopsis: 'Hi', body: { $gt: '' } })).status).toBe(400);
    expect((await post({ synopsis: 'x'.repeat(TEXT.synopsis + 1) })).status).toBe(400);
    const Update = (await import('@/models/Update')).default;
    expect(await Update.countDocuments({})).toBe(0);
  });
});

describe('inbox create caps', () => {
  it('caps context_files, labels and assignees like the update body', async () => {
    const { CreateIssueBodySchema } = await import('@/app/api/projects/[id]/inbox/_shared');
    const base = { title: 'T', body: '' };
    expect(CreateIssueBodySchema.safeParse({ ...base, frontmatter: { context_files: ['a.md'] } }).success).toBe(true);
    expect(CreateIssueBodySchema.safeParse({ ...base, frontmatter: { context_files: Array(COUNT.contextFiles + 1).fill('a.md') } }).success).toBe(false);
    expect(CreateIssueBodySchema.safeParse({ ...base, frontmatter: { context_files: ['x'.repeat(TEXT.contextPath + 1)] } }).success).toBe(false);
    expect(CreateIssueBodySchema.safeParse({ ...base, labels: ['x'.repeat(TEXT.issueLabel + 1)] }).success).toBe(false);
    expect(CreateIssueBodySchema.safeParse({ ...base, assignees: ['x'.repeat(40)] }).success).toBe(false);
    // Unknown keys are rejected, not silently dropped (T-17-09).
    expect(CreateIssueBodySchema.safeParse({ ...base, milestone: 3 }).success).toBe(false);
  });
});

describe('POST /api/projects/import: the same field limits as a created project', () => {
  it('refuses an over-long title, a bad description or tags, and unsafe detected sections, before any GitHub call', async () => {
    const { POST } = await import('@/app/api/projects/import/route');
    const base = {
      url: 'https://github.com/acme/repo',
      classification: 'coding',
      title: 'Imported',
      _import_meta: { owner: 'acme', name: 'repo', default_branch: 'main' },
    };
    const post = (body: unknown) => POST(req('http://localhost/api/projects/import', 'POST', body), ctx({}));
    for (const bad of [
      { ...base, title: 'x'.repeat(TEXT.projectTitle + 1) },
      { ...base, description: { $ne: '' } },
      { ...base, description: 'x'.repeat(TEXT.projectDescription + 1) },
      { ...base, tags: 'frontend' },
      { ...base, tags: [{ slug: '!!!', label: 'x' }] },
      { ...base, _import_meta: { ...base._import_meta, detected_sections: 'all' } },
      { ...base, _import_meta: { ...base._import_meta, detected_sections: [{ name: 'Docs', path: '../secrets', render: 'list' }] } },
      { ...base, _import_meta: { ...base._import_meta, detected_sections: [{ name: 'Docs', path: 'docs', render: 'list\nevil: true' }] } },
      { ...base, _import_meta: { ...base._import_meta, detected_sections: [{ name: 'a\nb', path: 'docs', render: 'list' }] } },
    ]) {
      expect((await post(bad)).status, JSON.stringify(bad).slice(0, 120)).toBe(422);
    }
  });
});
