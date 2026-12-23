import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest } from 'next/server';
import { makeAuthCookie } from '@/test-utils/auth';

let mongod: MongoMemoryServer;
let Account: any;
let Project: any;
let Update: any;
let Notification: any;
let testCookie: string;
let testUserId: mongoose.Types.ObjectId;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.JWT_SECRET = 'test-secret-project-id-route';

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  Update = (await import('@/models/Update')).default;
  Notification = (await import('@/models/Notification')).default;

  const account = await Account.create({
    name: 'Test User',
    email: 'test-project-id-route@example.com',
    status: 'active',
  });
  testUserId = account._id;
  testCookie = await makeAuthCookie(account._id.toString());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
});

beforeEach(async () => {
  await Project.deleteMany({});
  await Update.deleteMany({});
  await Notification.deleteMany({});
});

describe('GET /api/projects/[id]', () => {
  it('returns a single project by id', async () => {
    const { GET } = await import('./route');

    const project = await Project.create({
      title: 'Test Project',
      status: 'active',
      tracking_mode: 'manual',
      created_by: testUserId,
    });

    const req = new NextRequest(`http://localhost/api/projects/${project._id}`, {
      headers: { Cookie: testCookie },
    });
    const res = await GET(req, { params: Promise.resolve({ id: project._id.toString() }) });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.project._id.toString()).toBe(project._id.toString());
    expect(body.project.title).toBe('Test Project');
  });

  it('returns 404 for nonexistent project', async () => {
    const { GET } = await import('./route');

    const fakeId = new mongoose.Types.ObjectId().toString();
    const req = new NextRequest(`http://localhost/api/projects/${fakeId}`, {
      headers: { Cookie: testCookie },
    });
    const res = await GET(req, { params: Promise.resolve({ id: fakeId }) });

    expect(res.status).toBe(404);
  });
});

describe('PATCH /api/projects/[id]', () => {
  it('updates project metadata and returns updated document', async () => {
    const { PATCH } = await import('./route');

    const project = await Project.create({
      title: 'Original Title',
      status: 'active',
      tracking_mode: 'manual',
      created_by: testUserId,
    });

    const req = new NextRequest(`http://localhost/api/projects/${project._id}`, {
      method: 'PATCH',
      headers: {
        Cookie: testCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Updated Title', description: 'New description' }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: project._id.toString() }) });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.project.title).toBe('Updated Title');
    expect(body.project.description).toBe('New description');
  });

  it('returns 404 for nonexistent project', async () => {
    const { PATCH } = await import('./route');

    const fakeId = new mongoose.Types.ObjectId().toString();
    const req = new NextRequest(`http://localhost/api/projects/${fakeId}`, {
      method: 'PATCH',
      headers: {
        Cookie: testCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Updated' }),
    });
    const res = await PATCH(req, { params: Promise.resolve({ id: fakeId }) });

    expect(res.status).toBe(404);
  });

  it('archives then restores a project (soft archive round-trip)', async () => {
    // Archive = PATCH {status:'archived'} (the ARCHIVE icon's confirm), and
    // restore = PATCH {status:'active'} (the import modal's "Restore project"
    // action). The project doc — and its threads — must survive both hops.
    const { PATCH } = await import('./route');

    const project = await Project.create({
      title: 'Round Trip',
      status: 'active',
      tracking_mode: 'manual',
      created_by: testUserId,
    });
    await Update.create({
      project_id: project._id,
      date: '2026-07-02',
      source: 'manual',
      authorship: { origin: 'manual' },
      synopsis: 'survives archive',
    });

    function patchReq(status: string) {
      return new NextRequest(`http://localhost/api/projects/${project._id}`, {
        method: 'PATCH',
        headers: {
          Cookie: testCookie,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ status }),
      });
    }
    const params = () => ({ params: Promise.resolve({ id: project._id.toString() }) });

    const archiveRes = await PATCH(patchReq('archived'), params());
    expect(archiveRes.status).toBe(200);
    expect((await archiveRes.json()).project.status).toBe('archived');

    const restoreRes = await PATCH(patchReq('active'), params());
    expect(restoreRes.status).toBe(200);
    expect((await restoreRes.json()).project.status).toBe('active');

    // Doc and threads intact after the round trip
    const inDb = await Project.findById(project._id);
    expect(inDb).not.toBeNull();
    expect(inDb!.status).toBe('active');
    expect(await Update.countDocuments({ project_id: project._id })).toBe(1);
  });

  // ── E-11 Phase 5 (§4.7): changelog versioning fields ──────────────────────
  function changelogPatch(id: string, patch: Record<string, unknown>) {
    return new NextRequest(`http://localhost/api/projects/${id}`, {
      method: 'PATCH',
      headers: { Cookie: testCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
  }

  it('persists changelog_mode, changelog_cadence_days, and changelog_label', async () => {
    const { PATCH } = await import('./route');
    const project = await Project.create({
      title: 'Changelog Edit',
      status: 'active',
      tracking_mode: 'manual',
      created_by: testUserId,
    });
    const res = await PATCH(
      changelogPatch(project._id.toString(), {
        changelog_mode: 'version',
        changelog_cadence_days: 14,
        changelog_label: 'mvp',
      }),
      { params: Promise.resolve({ id: project._id.toString() }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.project.changelog_mode).toBe('version');
    expect(body.project.changelog_cadence_days).toBe(14);
    expect(body.project.changelog_label).toBe('mvp');
  });

  it('rejects an invalid changelog_mode with 400', async () => {
    const { PATCH } = await import('./route');
    const project = await Project.create({
      title: 'Bad Mode Edit',
      status: 'active',
      tracking_mode: 'manual',
      created_by: testUserId,
    });
    const res = await PATCH(
      changelogPatch(project._id.toString(), { changelog_mode: 'weekly' }),
      { params: Promise.resolve({ id: project._id.toString() }) },
    );
    expect(res.status).toBe(400);
    // The invalid value must not have been written.
    const inDb = await Project.findById(project._id);
    expect(inDb!.changelog_mode).toBe('date');
  });

  it('rejects a non-positive / non-integer cadence with 400', async () => {
    const { PATCH } = await import('./route');
    const project = await Project.create({
      title: 'Bad Cadence Edit',
      status: 'active',
      tracking_mode: 'manual',
      created_by: testUserId,
    });
    for (const bad of [0, -3, 2.5]) {
      const res = await PATCH(
        changelogPatch(project._id.toString(), { changelog_cadence_days: bad }),
        { params: Promise.resolve({ id: project._id.toString() }) },
      );
      expect(res.status).toBe(400);
    }
  });

  it('rejects a label longer than TEXT.changelogLabel (40) characters with 400', async () => {
    const { PATCH } = await import('./route');
    const project = await Project.create({
      title: 'Bad Label Edit',
      status: 'active',
      tracking_mode: 'manual',
      created_by: testUserId,
    });
    const ok = await PATCH(
      changelogPatch(project._id.toString(), { changelog_label: 'x'.repeat(40) }),
      { params: Promise.resolve({ id: project._id.toString() }) },
    );
    expect(ok.status).toBe(200);
    const res = await PATCH(
      changelogPatch(project._id.toString(), { changelog_label: 'x'.repeat(41) }),
      { params: Promise.resolve({ id: project._id.toString() }) },
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Changelog label must be 40 characters or fewer.');
  });
});

describe('DELETE /api/projects/[id]', () => {
  it('hard-deletes the project and cascades its threads and notifications', async () => {
    const { DELETE } = await import('./route');

    const project = await Project.create({
      title: 'To Be Deleted',
      status: 'active',
      tracking_mode: 'manual',
      created_by: testUserId,
    });
    // A second project verifies cascade scoping — its rows must survive.
    const otherProject = await Project.create({
      title: 'Bystander',
      status: 'active',
      tracking_mode: 'manual',
      created_by: testUserId,
    });

    await Update.create([
      {
        project_id: project._id,
        date: '2026-07-01',
        source: 'manual',
        authorship: { origin: 'manual' },
        synopsis: 'thread one',
        replies: [
          {
            author_id: testUserId,
            body: 'reply with attachment',
            attachments: [
              {
                // Nonexistent GridFS id — deleteFromGridFS must tolerate it
                // (Promise.allSettled) without failing the cascade.
                file_id: new mongoose.Types.ObjectId().toString(),
                filename: 'shot.png',
                mime_type: 'image/png',
                size_bytes: 123,
                url: '/api/files/x',
              },
            ],
          },
        ],
      },
      {
        project_id: project._id,
        date: '2026-07-02',
        source: 'auto',
        authorship: { origin: 'auto' },
        synopsis: 'thread two',
      },
      {
        project_id: otherProject._id,
        date: '2026-07-02',
        source: 'manual',
        authorship: { origin: 'manual' },
        synopsis: 'bystander thread',
      },
    ]);

    await Notification.create([
      {
        recipient_id: testUserId,
        type: 'manual_thread_created',
        project_id: project._id,
        title: 'doomed notification',
      },
      {
        recipient_id: testUserId,
        type: 'manual_thread_created',
        project_id: otherProject._id,
        title: 'bystander notification',
      },
    ]);

    const req = new NextRequest(`http://localhost/api/projects/${project._id}`, {
      method: 'DELETE',
      headers: { Cookie: testCookie },
    });
    const res = await DELETE(req, { params: Promise.resolve({ id: project._id.toString() }) });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.project.title).toBe('To Be Deleted');
    expect(body._cascade.errors).toBe(0);

    // Project doc is GONE (hard delete, not archived)
    expect(await Project.findById(project._id)).toBeNull();
    // Cascade: its threads and project-scoped notifications are gone
    expect(await Update.countDocuments({ project_id: project._id })).toBe(0);
    expect(await Notification.countDocuments({ project_id: project._id })).toBe(0);
    // Scoping: the bystander project's rows are untouched
    expect(await Project.findById(otherProject._id)).not.toBeNull();
    expect(await Update.countDocuments({ project_id: otherProject._id })).toBe(1);
    expect(await Notification.countDocuments({ project_id: otherProject._id })).toBe(1);
  });

  it("deletes its threads' attachment files, but keeps a file another project's reply or a profile picture still uses", async () => {
    const { DELETE } = await import('./route');
    const { uploadToGridFS, getGridFSBucket } = await import('@/lib/gridfs');
    const upload = async () =>
      (await uploadToGridFS(Buffer.from('png-bytes'), 'shot.png', 'image/png', testUserId)).file_id;
    const fileExists = async (fileId: string) =>
      (await getGridFSBucket().find({ _id: new mongoose.Types.ObjectId(fileId) }).toArray()).length > 0;
    const replyWith = (fileIds: string[]) => ({
      author_id: testUserId,
      body: 'see attached',
      attachments: fileIds.map((id) => ({
        file_id: id,
        filename: 'shot.png',
        mime_type: 'image/png',
        size_bytes: 9,
        url: `/api/files/${id}`,
      })),
    });

    const onlyHere = await upload();
    const sharedWithOtherProject = await upload();
    const avatar = await upload();
    const project = await Project.create({ title: 'Deleted With Files', status: 'active', tracking_mode: 'manual', created_by: testUserId });
    const otherProject = await Project.create({ title: 'Keeps Its Files', status: 'active', tracking_mode: 'manual', created_by: testUserId });
    await Update.create([
      {
        project_id: project._id,
        date: '2026-12-14',
        source: 'manual',
        authorship: { origin: 'manual' },
        synopsis: 'doomed thread',
        replies: [replyWith([onlyHere, sharedWithOtherProject, avatar])],
      },
      {
        project_id: otherProject._id,
        date: '2026-12-14',
        source: 'manual',
        authorship: { origin: 'manual' },
        synopsis: 'surviving thread',
        replies: [replyWith([sharedWithOtherProject])],
      },
    ]);
    await Account.updateOne({ _id: testUserId }, { $set: { avatar_url: `/api/files/${avatar}` } });

    const req = new NextRequest(`http://localhost/api/projects/${project._id}`, {
      method: 'DELETE',
      headers: { Cookie: testCookie },
    });
    const res = await DELETE(req, { params: Promise.resolve({ id: project._id.toString() }) });
    expect(res.status).toBe(200);
    expect((await res.json())._cascade.errors).toBe(0);

    expect(await fileExists(onlyHere)).toBe(false);
    expect(await fileExists(sharedWithOtherProject)).toBe(true);
    expect(await fileExists(avatar)).toBe(true);
  });

  it('returns 404 for nonexistent project', async () => {
    const { DELETE } = await import('./route');

    const fakeId = new mongoose.Types.ObjectId().toString();
    const req = new NextRequest(`http://localhost/api/projects/${fakeId}`, {
      method: 'DELETE',
      headers: { Cookie: testCookie },
    });
    const res = await DELETE(req, { params: Promise.resolve({ id: fakeId }) });

    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/projects/[id]: the creator or a host only', () => {
  let hostCookie: string;
  let otherCookie: string;
  let creatorId: mongoose.Types.ObjectId;

  beforeAll(async () => {
    const host = await Account.create({ name: 'Delete Host', email: 'delete-host@example.com', status: 'active', role: 'host' });
    const other = await Account.create({ name: 'Other Member', email: 'delete-other@example.com', status: 'active' });
    hostCookie = await makeAuthCookie(String(host._id));
    otherCookie = await makeAuthCookie(String(other._id));
    creatorId = testUserId;
  });

  async function remove(projectId: string, cookie?: string) {
    const { DELETE } = await import('./route');
    const req = new NextRequest(`http://localhost/api/projects/${projectId}`, {
      method: 'DELETE',
      headers: cookie ? { Cookie: cookie } : {},
    });
    return DELETE(req, { params: Promise.resolve({ id: projectId }) });
  }

  async function makeProject(title: string) {
    const project = await Project.create({ title, status: 'active', tracking_mode: 'manual', created_by: creatorId });
    await Update.create({
      project_id: project._id,
      date: '2026-07-01',
      source: 'manual',
      authorship: { origin: 'manual' },
      synopsis: `${title} thread`,
    });
    return String(project._id);
  }

  it('the creator can delete it', async () => {
    const id = await makeProject('Creator Deletes');
    const res = await remove(id, testCookie);
    expect(res.status).toBe(200);
    expect(await Project.findById(id)).toBeNull();
  });

  it('a host can delete it', async () => {
    const id = await makeProject('Host Deletes');
    const res = await remove(id, hostCookie);
    expect(res.status).toBe(200);
    expect(await Project.findById(id)).toBeNull();
  });

  it('any other member gets 403, and nothing is deleted', async () => {
    const id = await makeProject('Not Yours');
    const res = await remove(id, otherCookie);
    expect(res.status).toBe(403);
    expect(await Project.findById(id)).not.toBeNull();
    expect(await Update.countDocuments({ project_id: id })).toBe(1);
  });

  it('without a session the answer is 401, and nothing is deleted', async () => {
    const id = await makeProject('Anonymous Try');
    const res = await remove(id);
    expect(res.status).toBe(401);
    expect(await Project.findById(id)).not.toBeNull();
  });

  it('a malformed id answers 404', async () => {
    expect((await remove('not-an-id', hostCookie)).status).toBe(404);
  });
});

describe('PATCH /api/projects/[id]: collaborative fields only', () => {
  async function patch(projectId: string, body: unknown) {
    const { PATCH } = await import('./route');
    const req = new NextRequest(`http://localhost/api/projects/${projectId}`, {
      method: 'PATCH',
      headers: { Cookie: testCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return PATCH(req, { params: Promise.resolve({ id: projectId }) });
  }

  it('still applies what the project form edits', async () => {
    const project = await Project.create({ title: 'Form Edit', status: 'active', tracking_mode: 'manual', created_by: testUserId });
    process.env.TRACKED_PATHS_ROOT = '/srv/checkouts';
    const res = await patch(String(project._id), {
      title: 'Form Edit Renamed',
      description: 'd',
      project_body: '# Brief',
      tracking_mode: 'hybrid',
      paths: [{ path: '/srv/checkouts/form-edit', type: 'local', branch: null }],
      changelog_mode: 'version',
      status: 'paused',
    });
    delete process.env.TRACKED_PATHS_ROOT;
    expect(res.status).toBe(200);
    const stored = await Project.findById(project._id).lean();
    expect(stored).toMatchObject({ title: 'Form Edit Renamed', project_body: '# Brief', tracking_mode: 'hybrid', changelog_mode: 'version', status: 'paused' });
    expect(stored.paths).toHaveLength(1);
  });

  it('ignores active_workers, contributors, created_by and github_repos in the body', async () => {
    const stranger = new mongoose.Types.ObjectId();
    const project = await Project.create({ title: 'Managed Fields', status: 'active', tracking_mode: 'manual', created_by: testUserId });
    const res = await patch(String(project._id), {
      title: 'Managed Fields Kept',
      active_workers: [stranger],
      contributors: [stranger],
      created_by: stranger,
      github_repos: [{ owner: 'some-org', name: 'private-repo', default_branch: 'main' }],
      classification: 'coding',
      slug: 'hijacked',
    });
    expect(res.status).toBe(200);
    const stored = await Project.findById(project._id).lean();
    expect(stored.title).toBe('Managed Fields Kept');
    expect(stored.active_workers).toEqual([]);
    expect(stored.contributors).toEqual([]);
    expect(String(stored.created_by)).toBe(String(testUserId));
    expect(stored.github_repos).toEqual([]);
    expect(stored.classification).toBeNull();
    expect(stored.slug).not.toBe('hijacked');
  });

  it('keeps a project with paths stored before the path rules editable', async () => {
    // A GitHub import used to store the repo's folders (src, docs) as paths, and the
    // edit form sends a project's paths back on every save.
    const project = await Project.create({
      title: 'Imported Earlier',
      status: 'active',
      tracking_mode: 'manual',
      created_by: testUserId,
      paths: [{ path: 'src', type: 'git', branch: 'main' }],
    });
    const id = String(project._id);
    const res = await patch(id, { title: 'Imported Earlier, Renamed', paths: [{ path: 'src', type: 'local', branch: null }] });
    expect(res.status).toBe(200);
    expect((await Project.findById(project._id).lean()).title).toBe('Imported Earlier, Renamed');

    // A new path still gets every check (tracked folders are off with no TRACKED_PATHS_ROOT).
    const added = await patch(id, {
      paths: [
        { path: 'src', type: 'local', branch: null },
        { path: '/srv/new', type: 'local', branch: null },
      ],
    });
    expect(added.status).toBe(400);
    expect((await added.json()).error).toMatch(/Tracked folders are switched off/);
  });

  it('refuses unsafe paths, a bad status and operator objects', async () => {
    const project = await Project.create({ title: 'Guarded', status: 'active', tracking_mode: 'manual', created_by: testUserId });
    const id = String(project._id);
    expect((await patch(id, { paths: [{ path: '/srv/app', type: 'git', branch: '$(id)' }] })).status).toBe(400);
    expect((await patch(id, { status: 'deleted' })).status).toBe(400);
    expect((await patch(id, { title: { $set: 'x' } })).status).toBe(400);
    expect((await patch('not-an-id', { title: 'x' })).status).toBe(404);
    expect((await Project.findById(project._id).lean()).title).toBe('Guarded');
  });
});
