/**
 * Input limits on the project routes (lib/limits.ts, release v2.0.9): every
 * field at its limit passes, one over is refused with the right status and
 * sentence, and the stored lists (tags, section claims, the task tree) stay
 * within their counts. Real routes, real auth, an in-memory database.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { COUNT, TEXT } from '@/lib/limits';
import { PROJECT_NOT_SAVED } from '@/lib/project-save-error';

let mongod: MongoMemoryServer;
let cookie: string;
let memberId: mongoose.Types.ObjectId;
let Project: any;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'project-input-limits-secret-at-least-32-characters';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  const Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  const { makeAuthCookie } = await import('@/test-utils/auth');
  const member = await Account.create({ name: 'Member', email: 'limits-member@example.com', status: 'active' });
  memberId = member._id as mongoose.Types.ObjectId;
  cookie = await makeAuthCookie(String(member._id));
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

function req(url: string, method: string, body?: unknown, raw?: string) {
  return new NextRequest(url, {
    method,
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    ...(raw !== undefined ? { body: raw } : body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) });
async function newProject(fields: Record<string, unknown> = {}): Promise<string> {
  return String((await Project.create({ title: `P ${Math.random()}`, created_by: memberId, ...fields }))._id);
}
async function errorOf(res: Response): Promise<string> {
  return (await res.json()).error;
}

// ─────────────────────────────────────────────────────────────────────────────
describe('POST /api/projects', () => {
  async function create(body: unknown, raw?: string) {
    const { POST } = await import('@/app/api/projects/route');
    return POST(req('http://localhost/api/projects', 'POST', body, raw), ctx({}));
  }

  it('title: at most TEXT.projectTitle characters, one line', async () => {
    expect((await create({ title: 'x'.repeat(TEXT.projectTitle) })).status).toBe(201);
    const long = await create({ title: 'x'.repeat(TEXT.projectTitle + 1) });
    expect(long.status).toBe(400);
    expect(await errorOf(long)).toBe('Title must be 120 characters or fewer.');
    const missing = await create({ title: '   ' });
    expect(await errorOf(missing)).toBe('Title is required and must be 120 characters or fewer.');
    for (const title of ['evil\u202etxt', 'tab\there', 'zero\u200bwidth', 'line\nbreak']) {
      const res = await create({ title });
      expect(res.status, JSON.stringify(title)).toBe(400);
      expect(await errorOf(res)).toBe(PROJECT_NOT_SAVED);
    }
    // Zero-width joiners stay allowed (emoji sequences).
    expect((await create({ title: 'Team 👩‍💻' })).status).toBe(201);
  });

  it('malformed JSON is a 400, not a 500', async () => {
    const res = await create(undefined, '{"title": "unterminated');
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toBe(PROJECT_NOT_SAVED);
  });

  it('description and project_body: at most TEXT.projectDescription and TEXT.projectBody characters', async () => {
    expect((await create({ title: 'D', description: 'x'.repeat(TEXT.projectDescription) })).status).toBe(201);
    const longDescription = await create({ title: 'D', description: 'x'.repeat(TEXT.projectDescription + 1) });
    expect(longDescription.status).toBe(400);
    expect(await errorOf(longDescription)).toBe('Description must be 5,000 characters or fewer.');
    expect((await create({ title: 'B', project_body: 'x'.repeat(TEXT.projectBody) })).status).toBe(201);
    const longBody = await create({ title: 'B', project_body: 'x'.repeat(TEXT.projectBody + 1) });
    expect(longBody.status).toBe(400);
    expect(await errorOf(longBody)).toBe('Body must be 20,000 characters or fewer.');
  });

  it('tags: at most COUNT.tagsPerProject, labels of at most TEXT.tagLabel, one line', async () => {
    const tags = (n: number) => Array.from({ length: n }, (_, i) => ({ slug: `t-${i}`, label: `T ${i}` }));
    expect((await create({ title: 'Tags', tags: tags(COUNT.tagsPerProject) })).status).toBe(201);
    const tooMany = await create({ title: 'Tags', tags: tags(COUNT.tagsPerProject + 1) });
    expect(tooMany.status).toBe(400);
    expect(await errorOf(tooMany)).toBe('A project can have at most 20 tags.');

    const label = 'l'.repeat(TEXT.tagLabel);
    expect((await create({ title: 'Tags', tags: [{ slug: label, label }] })).status).toBe(201);
    const longLabel = await create({ title: 'Tags', tags: [{ slug: 'ok', label: `${label}l` }] });
    expect(longLabel.status).toBe(400);
    expect(await errorOf(longLabel)).toBe('Tags must be 40 characters or fewer.');
    const longSlug = await create({ title: 'Tags', tags: [{ slug: 's'.repeat(TEXT.tagSlug + 1), label: 'ok' }] });
    expect(await errorOf(longSlug)).toBe('Tags must be 40 characters or fewer.');
    for (const bad of [[{ slug: 'x', label: 'bi\u202edi' }], [{ slug: '!!!', label: 'x' }], [{ slug: 'x', label: '   ' }], ['frontend']]) {
      const res = await create({ title: 'Tags', tags: bad });
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(await errorOf(res)).toBe(PROJECT_NOT_SAVED);
    }
  });

  it('tags are rebuilt as { slug, label }: slug normalized (from the slug, else the label), label trimmed, deduplicated by slug', async () => {
    const res = await create({
      title: 'Rebuilt',
      tags: [
        { slug: 'Foo Bar!', label: '  Foo Bar  ' },
        { slug: 'foo-bar', label: 'Duplicate' },
        { label: 'No Slug Given' },
        { slug: 'x', label: 'X', _id: 'not-an-object-id', evil: { $gt: '' } },
      ],
    });
    expect(res.status).toBe(201);
    const { project } = await res.json();
    const stored = await Project.findById(project._id).lean();
    expect(stored.tags.map((t: { slug: string; label: string }) => ({ slug: t.slug, label: t.label }))).toEqual([
      { slug: 'foo-bar', label: 'Foo Bar' },
      { slug: 'no-slug-given', label: 'No Slug Given' },
      { slug: 'x', label: 'X' },
    ]);
    expect(stored.tags[2]).not.toHaveProperty('evil');
  });

  it('changelog_cadence_days within RANGE.changelogCadenceDays; changelog_label at most TEXT.changelogLabel, one line', async () => {
    expect((await create({ title: 'C', changelog_cadence_days: 1 })).status).toBe(201);
    expect((await create({ title: 'C', changelog_cadence_days: 365 })).status).toBe(201);
    const over = await create({ title: 'C', changelog_cadence_days: 366 });
    expect(over.status).toBe(400);
    expect(await errorOf(over)).toBe(PROJECT_NOT_SAVED);
    for (const cadence of [0, -1, 1.5, '7', 1e308]) {
      expect((await create({ title: 'C', changelog_cadence_days: cadence })).status, String(cadence)).toBe(400);
    }
    expect((await create({ title: 'C', changelog_label: 'l'.repeat(TEXT.changelogLabel) })).status).toBe(201);
    const longLabel = await create({ title: 'C', changelog_label: 'l'.repeat(TEXT.changelogLabel + 1) });
    expect(await errorOf(longLabel)).toBe('Changelog label must be 40 characters or fewer.');
    expect((await create({ title: 'C', changelog_label: 'a\tb' })).status).toBe(400);
  });
});

describe('GET /api/projects: enum and id filters', () => {
  async function list(query: string) {
    const { GET } = await import('@/app/api/projects/route');
    return GET(req(`http://localhost/api/projects${query}`, 'GET'), ctx({}));
  }

  it('refuses a status or tracking_mode outside its enum, and a contributed_by that is not 24 hex', async () => {
    expect((await list('?status=bogus')).status).toBe(400);
    expect((await list('?status[$ne]=x')).status).toBe(200); // a different param name: ignored
    expect((await list('?tracking_mode=everything')).status).toBe(400);
    expect((await list('?contributed_by=abcdefghijkl')).status).toBe(400);
    expect((await list('?contributed_by=0123456789ab')).status).toBe(400);
    expect((await list('?status=archived&tracking_mode=hybrid')).status).toBe(200);
    expect((await list(`?contributed_by=${memberId}`)).status).toBe(200);
  });
});

describe('PATCH /api/projects/:id', () => {
  it('malformed JSON is a 400, and the title limit holds on update', async () => {
    const id = await newProject();
    const { PATCH } = await import('@/app/api/projects/[id]/route');
    const url = `http://localhost/api/projects/${id}`;
    const broken = await PATCH(req(url, 'PATCH', undefined, 'not json'), ctx({ id }));
    expect(broken.status).toBe(400);
    expect(await errorOf(broken)).toBe(PROJECT_NOT_SAVED);
    expect((await PATCH(req(url, 'PATCH', { title: 'x'.repeat(TEXT.projectTitle + 1) }), ctx({ id }))).status).toBe(400);
    expect((await PATCH(req(url, 'PATCH', { changelog_cadence_days: 366 }), ctx({ id }))).status).toBe(400);
    expect((await PATCH(req(url, 'PATCH', { title: 'x'.repeat(TEXT.projectTitle), changelog_cadence_days: 365 }), ctx({ id }))).status).toBe(200);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('POST /api/projects/:id/tags and DELETE .../tags/:slug', () => {
  async function addTag(id: string, label: unknown) {
    const { POST } = await import('@/app/api/projects/[id]/tags/route');
    return POST(req(`http://localhost/api/projects/${id}/tags`, 'POST', { label }), ctx({ id }));
  }

  it('a label is at most TEXT.tagLabel characters (trimmed) and one line', async () => {
    const id = await newProject();
    expect((await addTag(id, 'l'.repeat(TEXT.tagLabel))).status).toBe(201);
    expect((await addTag(id, `  ${'m'.repeat(TEXT.tagLabel)}  `)).status).toBe(201);
    const long = await addTag(id, 'n'.repeat(TEXT.tagLabel + 1));
    expect(long.status).toBe(400);
    expect(await errorOf(long)).toBe('Tags must be 40 characters or fewer.');
    expect((await addTag(id, 'bi\u202edi')).status).toBe(400);
  });

  it(`a project holds at most COUNT.tagsPerProject tags: the next one is a 400, capped in the update filter`, async () => {
    const tags = Array.from({ length: COUNT.tagsPerProject - 1 }, (_, i) => ({ slug: `full-${i}`, label: `Full ${i}` }));
    const id = await newProject({ tags });
    expect((await addTag(id, 'Last')).status).toBe(201);
    const over = await addTag(id, 'One More');
    expect(over.status).toBe(400);
    expect(await errorOf(over)).toBe('A project can have at most 20 tags.');
    // A slug it already has is fine (idempotent).
    expect((await addTag(id, 'Full 3')).status).toBe(201);
    expect((await Project.findById(id).lean()).tags).toHaveLength(COUNT.tagsPerProject);
    expect((await addTag(new mongoose.Types.ObjectId().toString(), 'Any')).status).toBe(404);
  });

  it('DELETE: any slug up to 100 characters (tags saved before the 40-character limit stay removable)', async () => {
    const id = await newProject({ tags: [{ slug: 'keep', label: 'Keep' }, { slug: 'drop', label: 'Drop' }] });
    const { DELETE } = await import('@/app/api/projects/[id]/tags/[slug]/route');
    const del = (slug: string) => DELETE(req(`http://localhost/api/projects/${id}/tags/x`, 'DELETE'), ctx({ id, slug }));
    for (const slug of ['', 'd'.repeat(101)]) {
      expect((await del(slug)).status, slug).toBe(404);
    }
    expect((await del('d'.repeat(TEXT.tagSlug))).status).toBe(200);
    const res = await del('drop');
    expect(res.status).toBe(200);
    expect((await res.json()).project.tags.map((t: { slug: string }) => t.slug)).toEqual(['keep']);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('PATCH /api/projects/:id/section-claims', () => {
  async function claim(id: string, body: unknown) {
    const { PATCH } = await import('@/app/api/projects/[id]/section-claims/route');
    return PATCH(req(`http://localhost/api/projects/${id}/section-claims`, 'PATCH', body), ctx({ id }));
  }

  it('a heading is at most TEXT.sectionHeading characters and one line', async () => {
    const id = await newProject();
    expect((await claim(id, { heading: 'h'.repeat(TEXT.sectionHeading), action: 'claim' })).status).toBe(200);
    expect((await claim(id, { heading: 'h'.repeat(TEXT.sectionHeading + 1), action: 'claim' })).status).toBe(400);
    for (const heading of ['Intro\u202e', 'Intro\nEvil', 'Tab\tbed']) {
      expect((await claim(id, { heading, action: 'claim' })).status, JSON.stringify(heading)).toBe(400);
    }
  });

  it('entries nobody claims any more are dropped', async () => {
    const id = await newProject({ section_claims: [{ heading: 'Stale', account_ids: [] }] });
    expect((await claim(id, { heading: 'Intro', action: 'claim' })).status).toBe(200);
    const res = await claim(id, { heading: 'Intro', action: 'unclaim' });
    expect(res.status).toBe(200);
    expect((await res.json()).section_claims).toEqual([]);
    expect((await Project.findById(id).lean()).section_claims).toEqual([]);
  });

  it(`refuses a new heading once COUNT.sectionClaims entries exist; claiming an existing one still works`, async () => {
    const other = new mongoose.Types.ObjectId().toString();
    const claims = Array.from({ length: COUNT.sectionClaims }, (_, i) => ({ heading: `h-${i}`, account_ids: [other] }));
    const id = await newProject({ section_claims: claims });
    for (const action of ['claim', 'claim-single']) {
      const res = await claim(id, { heading: 'one-more', action });
      expect(res.status).toBe(400);
      expect(await errorOf(res)).toBe('A project can have at most 2,000 claims.');
    }
    expect((await claim(id, { heading: 'h-7', action: 'claim' })).status).toBe(200);
    // An emptied entry frees its place.
    await Project.updateOne({ _id: id }, { $set: { 'section_claims.0.account_ids': [] } });
    expect((await claim(id, { heading: 'one-more', action: 'claim' })).status).toBe(200);
    expect((await Project.findById(id).lean()).section_claims).toHaveLength(COUNT.sectionClaims);
  });

  it('a value another field held before the limits existed never blocks a claim (validateModifiedOnly)', async () => {
    const id = await newProject();
    await Project.collection.updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: { status: 'legacy-value' } });
    expect((await claim(id, { heading: 'Intro', action: 'claim' })).status).toBe(200);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('PUT /api/projects/:id/todos', () => {
  async function put(id: string, todos: unknown) {
    const { PUT } = await import('@/app/api/projects/[id]/todos/route');
    return PUT(req(`http://localhost/api/projects/${id}/todos`, 'PUT', { todos }), ctx({ id }));
  }
  const tasks = (n: number, extra: Record<string, unknown> = {}) =>
    Array.from({ length: n }, (_, i) => ({ text: `t${i}`, ...extra }));

  it('top level: at most COUNT.todosTopLevel tasks', async () => {
    const id = await newProject();
    expect((await put(id, tasks(COUNT.todosTopLevel))).status).toBe(200);
    const over = await put(id, tasks(COUNT.todosTopLevel + 1));
    expect(over.status).toBe(400);
    expect(await errorOf(over)).toBe('A project can have at most 200 task headers.');
  });

  it('each nested list (subtasks, child sections, their subtasks): at most COUNT.todosNested', async () => {
    const id = await newProject();
    const full = tasks(COUNT.todosNested);
    const over = tasks(COUNT.todosNested + 1);
    expect((await put(id, [{ text: 'T', subtodos: full }])).status).toBe(200);
    expect((await put(id, [{ text: 'T', children: [{ text: 'C', subtodos: full }] }])).status).toBe(200);
    for (const tree of [
      [{ text: 'T', subtodos: over }],
      [{ text: 'T', children: over }],
      [{ text: 'T', children: [{ text: 'C', subtodos: over }] }],
    ]) {
      const res = await put(id, tree);
      expect(res.status).toBe(400);
      expect(await errorOf(res)).toBe('A task can have at most 100 subtasks.');
    }
  });

  it(`the whole tree: at most COUNT.todoNodes tasks, subtasks and child sections together`, async () => {
    const id = await newProject();
    // 20 tasks × (1 + 99 subtasks) = 2,000 nodes.
    const atLimit = Array.from({ length: 20 }, (_, i) => ({ text: `t${i}`, subtodos: tasks(99) }));
    expect((await put(id, atLimit)).status).toBe(200);
    const over = [...atLimit.slice(0, 19), { text: 't19', subtodos: tasks(99), children: [{ text: 'one more' }] }];
    const res = await put(id, over);
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toBe('A project can have at most 2,000 tasks.');
  });

  it('text: at most TEXT.todoText characters, one line; _id at most 64; dates real ISO timestamps within RANGE.year', async () => {
    const id = await newProject();
    expect((await put(id, [{ text: 'x'.repeat(TEXT.todoText) }])).status).toBe(200);
    const long = await put(id, [{ text: 'x'.repeat(TEXT.todoText + 1) }]);
    expect(long.status).toBe(400);
    expect(await errorOf(long)).toBe('Task must be 500 characters or fewer.');
    // One stray tab or invisible character never blocks saving the whole list:
    // tabs and line breaks become spaces, the rest is removed.
    const cleaned = await put(id, [{ text: 'evil\u202etxt' }, { text: 'line\nbreak' }, { text: 'Legacy\ttask' }]);
    expect(cleaned.status).toBe(200);
    const stored = await Project.findById(id).lean();
    expect((stored?.todos ?? []).map((t: { text: string }) => t.text)).toEqual(['eviltxt', 'line break', 'Legacy task']);
    expect((await put(id, [{ text: '\u200b\t' }])).status).toBe(400);
    expect((await put(id, [{ _id: 'i'.repeat(64), text: 'ok' }])).status).toBe(200);
    expect((await put(id, [{ _id: 'i'.repeat(65), text: 'ok' }])).status).toBe(400);
    for (const completed_at of ['1999-12-31T23:59:59.000Z', '2101-01-01T00:00:00Z', 'Tue Dec 01 2026', '2026-12-01T25:00:00Z']) {
      expect((await put(id, [{ text: 'ok', completed: true, completed_at }])).status, completed_at).toBe(400);
    }
    expect((await put(id, [{ text: 'ok', completed: true, completed_at: '2026-12-01T10:00:00.000Z', created_at: '2026-11-30' }])).status).toBe(200);
    expect((await put(id, [{ text: 'ok', completed_at: null }])).status).toBe(200);
  });

  it('stores the browser\'s UUID task ids with the update validators on (no runValidators: false)', async () => {
    const id = await newProject();
    const uuid = '3f2c1a9e-7b4d-4e8f-9a1b-2c3d4e5f6a7b';
    const res = await put(id, [{ _id: uuid, text: 'UUID task', subtodos: [{ _id: `${uuid.slice(0, 35)}0`, text: 'Sub' }] }]);
    expect(res.status).toBe(200);
    const stored = await Project.findById(id).lean();
    expect(stored.todos[0]._id).toBe(uuid);
    expect(stored.todos[0].subtodos[0].text).toBe('Sub');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('POST /api/projects/:id/updates', () => {
  async function post(id: string, body: unknown) {
    const { POST } = await import('@/app/api/projects/[id]/updates/route');
    return POST(req(`http://localhost/api/projects/${id}/updates`, 'POST', body), ctx({ id }));
  }

  it('synopsis: at most TEXT.synopsis characters (trimmed), one line (a line break allowed)', async () => {
    const id = await newProject();
    expect((await post(id, { synopsis: 's'.repeat(TEXT.synopsis) })).status).toBe(201);
    expect((await post(id, { synopsis: `  ${'s'.repeat(TEXT.synopsis)}  ` })).status).toBe(201);
    const long = await post(id, { synopsis: 's'.repeat(TEXT.synopsis + 1) });
    expect(long.status).toBe(400);
    expect(await errorOf(long)).toBe('Synopsis must be 2,000 characters or fewer.');
    expect((await post(id, { synopsis: 'two\nlines' })).status).toBe(201);
    // Tabs and line breaks are fine (a generated synopsis is markdown); other controls are not.
    expect((await post(id, { synopsis: 'tab\tbed' })).status).toBe(201);
    for (const synopsis of ['evil\u202etxt', 'nul\u0000']) {
      const res = await post(id, { synopsis });
      expect(res.status, JSON.stringify(synopsis)).toBe(400);
      expect(await errorOf(res)).toBe('invalid_body');
    }
  });

  it('body: at most TEXT.threadBody characters', async () => {
    const id = await newProject();
    expect((await post(id, { synopsis: 'S', body: 'b'.repeat(TEXT.threadBody) })).status).toBe(201);
    const long = await post(id, { synopsis: 'S', body: 'b'.repeat(TEXT.threadBody + 1) });
    expect(long.status).toBe(400);
    expect(await errorOf(long)).toBe('Body must be 20,000 characters or fewer.');
    expect((await post(id, { synopsis: 'S', body: 42 })).status).toBe(400);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('GET /api/digest', () => {
  it('?date must be a real calendar date within RANGE.year', async () => {
    const { GET } = await import('@/app/api/digest/route');
    const get = (query: string) => GET(req(`http://localhost/api/digest${query}`, 'GET'), ctx({}));
    for (const date of ['2026-02-31', '0001-01-01', '2026-13-01', 'yesterday', '2026-1-1', `2026-01-01${'x'.repeat(1000)}`]) {
      const res = await get(`?date=${encodeURIComponent(date)}`);
      expect(res.status, date.slice(0, 20)).toBe(400);
      expect(await errorOf(res)).toBe('invalid_date');
    }
    const ok = await get('?date=2028-02-29');
    expect(ok.status).toBe(200);
    expect((await ok.json()).date).toBe('2028-02-29');
    expect((await get('')).status).toBe(200);
  });
});
