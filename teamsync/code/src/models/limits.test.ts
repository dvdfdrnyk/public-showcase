import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose, { type Model } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { COUNT, RANGE, TEXT } from '@/lib/limits';

/**
 * The schemas carry the limits of lib/limits.ts (the same values the routes
 * check), and update validators run on every update (lib/db.ts). Each limit:
 * the limit itself is accepted, one over is refused.
 */

let mongod: MongoMemoryServer;
// The models under test, loaded after connect.
let Account: Model<any>;
let Project: Model<any>;
let Update: Model<any>;
let Notification: Model<any>;
let RequestLog: Model<any>;
let ModuleInstall: Model<any>;
let RepoCache: Model<any>;
let InboxCache: Model<any>;
let AuditLog: Model<any>;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  const { connectDB } = await import('@/lib/db');
  await connectDB();
  Account = (await import('@/models/Account')).default;
  Project = (await import('@/models/Project')).default;
  Update = (await import('@/models/Update')).default;
  Notification = (await import('@/models/Notification')).default;
  RequestLog = (await import('@/models/RequestLog')).default;
  ModuleInstall = (await import('@/models/ModuleInstall')).default;
  RepoCache = (await import('@/models/RepoCache')).default;
  InboxCache = (await import('@/models/InboxCache')).default;
  AuditLog = (await import('@/models/AuditLog')).default;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

const id = () => new mongoose.Types.ObjectId();
const text = (n: number) => 'a'.repeat(n);

/** The validation errors of a new document built from `fields`, by path. */
function errorsOf(model: Model<unknown>, fields: Record<string, unknown>): string[] {
  const err = new model(fields).validateSync();
  return err ? Object.keys(err.errors) : [];
}

const accountBase = () => ({ name: 'Ada', email: `ada-${id()}@example.com`, status: 'active' });
const projectBase = () => ({ title: 'Project', created_by: id() });
const threadBase = () => ({
  project_id: id(),
  date: '2026-12-21',
  source: 'manual',
  authorship: { origin: 'manual' },
});

/** Each case: a model, a valid base, a field path, the value at the limit and one over. */
const TEXT_CASES: Array<[string, () => Model<unknown>, () => Record<string, unknown>, string, number]> = [
  ['Account.name', () => Account, accountBase, 'name', TEXT.displayName],
  ['Account.email', () => Account, accountBase, 'email', TEXT.email],
  ['Account.avatar_url', () => Account, accountBase, 'avatar_url', TEXT.avatarUrl],
  ['Account.github_avatar_url', () => Account, accountBase, 'github_avatar_url', TEXT.url],
  ['Account.github_login', () => Account, accountBase, 'github_login', 39],
  ['Project.title', () => Project, projectBase, 'title', TEXT.projectTitle],
  ['Project.description', () => Project, projectBase, 'description', TEXT.projectDescription],
  ['Project.project_body', () => Project, projectBase, 'project_body', TEXT.projectBody],
  ['Project.classification', () => Project, projectBase, 'classification', TEXT.classification],
  ['Project.changelog_label', () => Project, projectBase, 'changelog_label', TEXT.changelogLabel],
  ['Update.synopsis', () => Update, threadBase, 'synopsis', TEXT.synopsis],
  ['Update.body', () => Update, threadBase, 'body', TEXT.threadBody],
  [
    'Notification.title',
    () => Notification,
    () => ({ recipient_id: id(), type: 'thread_reply', title: 'x' }),
    'title',
    TEXT.notificationTitle,
  ],
  [
    'Notification.body',
    () => Notification,
    () => ({ recipient_id: id(), type: 'thread_reply', title: 'x' }),
    'body',
    TEXT.notificationBody,
  ],
  [
    'ModuleInstall.module_id',
    () => ModuleInstall,
    () => ({ account_id: id(), module_id: 'org.x', version: '1.0.0', installed_at: new Date() }),
    'module_id',
    TEXT.moduleId,
  ],
  [
    'ModuleInstall.version',
    () => ModuleInstall,
    () => ({ account_id: id(), module_id: 'org.x', version: '1.0.0', installed_at: new Date() }),
    'version',
    TEXT.moduleVersion,
  ],
  [
    'ModuleInstall.source_url',
    () => ModuleInstall,
    () => ({ account_id: id(), module_id: 'org.x', version: '1.0.0', installed_at: new Date() }),
    'source_url',
    TEXT.moduleSourceUrl,
  ],
  [
    'RepoCache.path',
    () => RepoCache,
    () => ({ repo_owner: 'o', repo_name: 'r', path: '', ref: 'main', kind: 'blob', sha: 's', fetched_at: new Date(), expires_at: new Date() }),
    'path',
    TEXT.repoPath,
  ],
  [
    'InboxCache.cache_key',
    () => InboxCache,
    () => ({ cache_key: 'k', kind: 'issue', payload: {}, fetched_at: new Date(), expires_at: new Date() }),
    'cache_key',
    512,
  ],
  [
    'AuditLog.commit_message',
    () => AuditLog,
    () => ({ account_id: id(), action: 'git_commit', timestamp: new Date(), success: true }),
    'commit_message',
    TEXT.commitMessage,
  ],
  [
    'AuditLog.target_path',
    () => AuditLog,
    () => ({ account_id: id(), action: 'git_commit', timestamp: new Date(), success: true }),
    'target_path',
    TEXT.repoPath,
  ],
  [
    'AuditLog.error_message',
    () => AuditLog,
    () => ({ account_id: id(), action: 'git_commit', timestamp: new Date(), success: true }),
    'error_message',
    TEXT.auditText,
  ],
];

describe('text limits: the limit is accepted, one over is refused', () => {
  it.each(TEXT_CASES)('%s', (_label, model, base, path, max) => {
    expect(errorsOf(model(), { ...base(), [path]: text(max) })).toEqual([]);
    expect(errorsOf(model(), { ...base(), [path]: text(max + 1) })).toEqual([path]);
  });

  it('nested text: tags, paths, todos, section claims, replies, attachments, synopsis history, repo', () => {
    const cases: Array<[Model<unknown>, (v: string) => Record<string, unknown>, number, string]> = [
      [Project, (v) => ({ ...projectBase(), tags: [{ slug: v, label: 'x' }] }), TEXT.tagSlug, 'tags.0.slug'],
      [Project, (v) => ({ ...projectBase(), tags: [{ slug: 'x', label: v }] }), TEXT.tagLabel, 'tags.0.label'],
      [Project, (v) => ({ ...projectBase(), paths: [{ path: v, type: 'local' }] }), 1_024, 'paths.0.path'],
      [Project, (v) => ({ ...projectBase(), todos: [{ _id: 't', text: v }] }), TEXT.todoText, 'todos.0.text'],
      [
        Project,
        (v) => ({ ...projectBase(), todos: [{ _id: 't', text: 'x', subtodos: [{ _id: 's', text: v }] }] }),
        TEXT.todoText,
        'todos.0.subtodos.0.text',
      ],
      [
        Project,
        (v) => ({ ...projectBase(), todos: [{ _id: 't', text: 'x', children: [{ _id: 'c', text: v }] }] }),
        TEXT.todoText,
        'todos.0.children.0.text',
      ],
      [
        Project,
        (v) => ({ ...projectBase(), section_claims: [{ heading: v, account_ids: [] }] }),
        TEXT.sectionHeading,
        'section_claims.0.heading',
      ],
      [
        Project,
        (v) => ({ ...projectBase(), github_repos: [{ owner: v, name: 'r', default_branch: 'main' }] }),
        39,
        'github_repos.0.owner',
      ],
      [
        Update,
        (v) => ({ ...threadBase(), replies: [{ author_id: id(), body: v }] }),
        TEXT.replyBody,
        'replies.0.body',
      ],
      [
        Update,
        (v) => ({
          ...threadBase(),
          replies: [
            {
              author_id: id(),
              body: 'x',
              attachments: [{ file_id: 'f', filename: v, mime_type: 'image/png', size_bytes: 1, url: '/api/files/f' }],
            },
          ],
        }),
        TEXT.uploadFilename,
        'replies.0.attachments.0.filename',
      ],
      [
        Update,
        (v) => ({ ...threadBase(), synopsis_history: [{ body: v, edited_at: new Date() }] }),
        TEXT.synopsis,
        'synopsis_history.0.body',
      ],
      [
        AuditLog,
        (v) => ({ account_id: id(), action: 'repo_link', timestamp: new Date(), success: true, repo: { owner: v, name: 'r' } }),
        39,
        'repo.owner',
      ],
    ];
    for (const [model, build, max, path] of cases) {
      expect(errorsOf(model, build(text(max))), path).toEqual([]);
      expect(errorsOf(model, build(text(max + 1))), path).toContain(path);
    }
  });
});

describe('formats, enums and ranges', () => {
  it('Account.tag_color is #RRGGBB', () => {
    expect(errorsOf(Account, { ...accountBase(), tag_color: '#a1B2c3' })).toEqual([]);
    expect(errorsOf(Account, { ...accountBase(), tag_color: 'red' })).toEqual(['tag_color']);
    expect(errorsOf(Account, { ...accountBase(), tag_color: '#abc' })).toEqual(['tag_color']);
  });

  it('Account digest time is HH:MM, channels are known and at most 3, max_projects is 1-50', () => {
    const prefs = (p: Record<string, unknown>) => ({ ...accountBase(), notification_preferences: p });
    expect(errorsOf(Account, prefs({ digest_time: '23:59', channels: ['email', 'slack', 'in_app'] }))).toEqual([]);
    expect(errorsOf(Account, prefs({ digest_time: '24:00' }))).toEqual(['notification_preferences.digest_time']);
    expect(errorsOf(Account, prefs({ channels: ['sms'] }))).toContain('notification_preferences.channels.0');
    expect(errorsOf(Account, prefs({ channels: ['email', 'email', 'email', 'email'] }))).toEqual([
      'notification_preferences.channels',
    ]);
    const preload = (n: number) => ({ ...accountBase(), preload_prefs: { max_projects: n } });
    expect(errorsOf(Account, preload(1))).toEqual([]);
    expect(errorsOf(Account, preload(50))).toEqual([]);
    expect(errorsOf(Account, preload(0))).toEqual(['preload_prefs.max_projects']);
    expect(errorsOf(Account, preload(51))).toEqual(['preload_prefs.max_projects']);
    expect(errorsOf(Account, preload(2.5))).toEqual(['preload_prefs.max_projects']);
  });

  it('Project.changelog_cadence_days is a whole number in RANGE.changelogCadenceDays', () => {
    const cadence = (n: number) => ({ ...projectBase(), changelog_cadence_days: n });
    expect(errorsOf(Project, cadence(RANGE.changelogCadenceDays.min))).toEqual([]);
    expect(errorsOf(Project, cadence(RANGE.changelogCadenceDays.max))).toEqual([]);
    expect(errorsOf(Project, cadence(RANGE.changelogCadenceDays.min - 1))).toEqual(['changelog_cadence_days']);
    expect(errorsOf(Project, cadence(RANGE.changelogCadenceDays.max + 1))).toEqual(['changelog_cadence_days']);
    expect(errorsOf(Project, cadence(7.5))).toEqual(['changelog_cadence_days']);
  });

  it('ModuleInstall.granted_scopes: known scopes only, at most one per known scope', async () => {
    const { SCOPE_REGISTRY } = await import('@/lib/modules/scopes');
    const all = Object.keys(SCOPE_REGISTRY);
    const base = { account_id: id(), module_id: 'org.x', version: '1.0.0', installed_at: new Date() };
    expect(errorsOf(ModuleInstall, { ...base, granted_scopes: all })).toEqual([]);
    expect(errorsOf(ModuleInstall, { ...base, granted_scopes: [...all, all[0]] })).toEqual(['granted_scopes']);
    expect(errorsOf(ModuleInstall, { ...base, granted_scopes: ['root.everything'] })).toContain('granted_scopes.0');
  });

  it('trims the single-line text it trims (title, tag label, name, changelog label)', () => {
    const p = new Project({ ...projectBase(), title: '  Title  ', changelog_label: ' mvp ', tags: [{ slug: 'a', label: ' A ' }] });
    expect([p.title, p.changelog_label, p.tags[0].label]).toEqual(['Title', 'mvp', 'A']);
    expect(new Account({ ...accountBase(), name: ' Ada ' }).name).toBe('Ada');
  });

  it("'' stays a valid path and sha on a cache row (the tree row of the repository root)", () => {
    const row = { repo_owner: 'o', repo_name: 'r', path: '', ref: 'main', kind: 'tree', sha: '', fetched_at: new Date(), expires_at: new Date() };
    expect(errorsOf(RepoCache, { ...row, tree_entries: [{ path: '', sha: '', type: 'blob' }] })).toEqual([]);
    expect(errorsOf(RepoCache, { ...row, path: null })).toEqual(['path']);
  });

  it("a thread's earlier synopsis may be '' (a thread that had none)", () => {
    expect(errorsOf(Update, { ...threadBase(), synopsis_history: [{ body: '', edited_at: new Date() }] })).toEqual([]);
  });
});

describe('array caps: the cap is accepted, one more is refused', () => {
  it.each([
    ['Account.working_on_today', () => Account, accountBase, 'working_on_today', COUNT.todayProjects, () => id()],
    ['Account.pinned_projects', () => Account, accountBase, 'pinned_projects', COUNT.pinnedProjects, () => id()],
    [
      'Account.followed_projects',
      () => Account,
      accountBase,
      'followed_projects',
      COUNT.followedProjects,
      () => ({ project_id: id() }),
    ],
    ['Project.tags', () => Project, projectBase, 'tags', COUNT.tagsPerProject, () => ({ slug: 's', label: 'l' })],
    ['Project.paths', () => Project, projectBase, 'paths', COUNT.trackedPaths, () => ({ path: '/p', type: 'local' })],
    ['Project.todos', () => Project, projectBase, 'todos', COUNT.todosTopLevel, () => ({ _id: 't', text: 't' })],
    [
      'Project.section_claims',
      () => Project,
      projectBase,
      'section_claims',
      COUNT.sectionClaims,
      () => ({ heading: 'h', account_ids: [] }),
    ],
    [
      'Project.github_repos',
      () => Project,
      projectBase,
      'github_repos',
      1,
      () => ({ owner: 'o', name: 'n', default_branch: 'main' }),
    ],
    [
      'Update.replies',
      () => Update,
      threadBase,
      'replies',
      COUNT.repliesPerThread,
      () => ({ author_id: id(), body: 'b' }),
    ],
    [
      'Update.synopsis_history',
      () => Update,
      threadBase,
      'synopsis_history',
      COUNT.synopsisHistory,
      () => ({ body: 'b', edited_at: new Date() }),
    ],
  ] as const)('%s', (_label, model, base, path, max, item) => {
    const list = (n: number): unknown[] => Array.from({ length: n }, () => (item as () => unknown)());
    expect(errorsOf(model(), { ...base(), [path]: list(max) })).toEqual([]);
    expect(errorsOf(model(), { ...base(), [path]: list(max + 1) })).toEqual([path]);
  });

  it('nested lists: subtasks, child sections, their subtasks, and reply images', () => {
    const many = (n: number, f: (i: number) => Record<string, unknown>) => Array.from({ length: n }, (_, i) => f(i));
    const sub = (i: number) => ({ _id: `s${i}`, text: 's' });
    const todo = (fields: Record<string, unknown>) => ({ ...projectBase(), todos: [{ _id: 't', text: 't', ...fields }] });
    for (const [fields, path] of [
      [(n: number) => ({ subtodos: many(n, sub) }), 'todos.0.subtodos'],
      [(n: number) => ({ children: many(n, (i) => ({ _id: `c${i}`, text: 'c' })) }), 'todos.0.children'],
      [(n: number) => ({ children: [{ _id: 'c', text: 'c', subtodos: many(n, sub) }] }), 'todos.0.children.0.subtodos'],
    ] as const) {
      expect(errorsOf(Project, todo(fields(COUNT.todosNested))), path).toEqual([]);
      expect(errorsOf(Project, todo(fields(COUNT.todosNested + 1))), path).toEqual([path]);
    }
    const image = (i: number) => ({ file_id: `f${i}`, filename: 'a.png', mime_type: 'image/png', size_bytes: 1, url: '/x' });
    const reply = (n: number) => ({ ...threadBase(), replies: [{ author_id: id(), body: 'b', attachments: many(n, image) }] });
    expect(errorsOf(Update, reply(COUNT.imagesPerReply))).toEqual([]);
    expect(errorsOf(Update, reply(COUNT.imagesPerReply + 1))).toEqual(['replies.0.attachments']);
  });

  it('a todo list holds at most COUNT.todoNodes tasks, subtasks and sections together', async () => {
    const { countTodoNodes } = await import('@/models/Project');
    // 20 tasks × (1 + 99 subtasks) = 2,000 nodes; one more subtask is 2,001.
    const tree = (extra: number) =>
      Array.from({ length: 20 }, (_, t) => ({
        _id: `t${t}`,
        text: 't',
        subtodos: Array.from({ length: 99 + (t === 0 ? extra : 0) }, (_, s) => ({ _id: `t${t}s${s}`, text: 's' })),
      }));
    expect(countTodoNodes(tree(0))).toBe(COUNT.todoNodes);
    expect(errorsOf(Project, { ...projectBase(), todos: tree(0) })).toEqual([]);
    expect(errorsOf(Project, { ...projectBase(), todos: tree(1) })).toEqual(['todos']);
  });
});

describe('update validators run on every update (lib/db.ts)', () => {
  it('is set on the mongoose every model and demo connection reads it from', () => {
    expect(mongoose.get('runValidators')).toBe(true);
  });

  it('an updateOne that sets an over-limit value fails; one at the limit succeeds', async () => {
    const project = await Project.create({ ...projectBase(), title: 'P' });
    await expect(
      Project.updateOne({ _id: project._id }, { $set: { description: text(TEXT.projectDescription + 1) } }),
    ).rejects.toThrow(/description/);
    await Project.updateOne({ _id: project._id }, { $set: { description: text(TEXT.projectDescription) } });
    expect((await Project.findById(project._id).lean<{ description: string }>())!.description).toHaveLength(
      TEXT.projectDescription,
    );
  });

  it('checks a positional $set, a whole-array $set and a $push item', async () => {
    const thread = await Update.create({ ...threadBase(), replies: [{ author_id: id(), body: 'first' }] });
    await expect(
      Update.updateOne({ _id: thread._id, 'replies._id': thread.replies[0]._id }, { $set: { 'replies.$.body': text(TEXT.replyBody + 1) } }),
    ).rejects.toThrow(/body/);
    await expect(
      Update.updateOne({ _id: thread._id }, { $push: { replies: { author_id: id(), body: text(TEXT.replyBody + 1) } } }),
    ).rejects.toThrow(/body/);
    const account = await Account.create(accountBase());
    await expect(
      Account.updateOne(
        { _id: account._id },
        { $set: { pinned_projects: Array.from({ length: COUNT.pinnedProjects + 1 }, id) } },
      ),
    ).rejects.toThrow(/pinned_projects/);
  });

  it('a call can still opt out with runValidators: false', async () => {
    const project = await Project.create(projectBase());
    await Project.updateOne({ _id: project._id }, { $set: { title: text(TEXT.projectTitle + 1) } }, { runValidators: false });
    expect((await Project.findById(project._id).lean<{ title: string }>())!.title).toHaveLength(TEXT.projectTitle + 1);
  });

  it('the cache writes that store an empty path or sha still work (tree row, module listing)', async () => {
    const filter = { repo_owner: 'o', repo_name: 'r', path: '', ref: 'main' };
    await RepoCache.findOneAndUpdate(
      filter,
      { $set: { ...filter, kind: 'tree', sha: '', tree_entries: [{ path: 'a.md', sha: 'x', type: 'blob' }], fetched_at: new Date(), expires_at: new Date() } },
      { upsert: true },
    );
    expect(await RepoCache.countDocuments(filter)).toBe(1);
  });

  it("a synopsis edit that archives an empty earlier synopsis still works", async () => {
    const thread = await Update.create({ ...threadBase(), synopsis: '' });
    await Update.updateOne(
      { _id: thread._id },
      {
        $push: { synopsis_history: { $each: [{ body: '', edited_by: id(), edited_at: new Date(), reason: null }], $slice: -50 } },
        $set: { synopsis: 'Now one' },
      },
    );
    expect((await Update.findById(thread._id).lean<{ synopsis_history: unknown[] }>())!.synopsis_history).toHaveLength(1);
  });

  it('the system account upsert (github_id 0, defaults on insert) still works', async () => {
    const { ensureSystemAccount } = await import('@/lib/system-account');
    await expect(ensureSystemAccount()).resolves.toBeDefined();
  });
});

describe('the request log cuts what it cannot refuse', () => {
  it('stores route and client address cut to their limits, never refusing the row', async () => {
    const row = await RequestLog.create({
      route: `/api/${text(TEXT.logRoute)}`,
      method: 'GET',
      timestamp: new Date(),
      duration_ms: 1,
      source_ip: text(TEXT.ipAddress + 10),
    });
    expect(row.route).toHaveLength(TEXT.logRoute);
    expect(row.source_ip).toHaveLength(TEXT.ipAddress);
    const exact = await RequestLog.create({
      route: text(TEXT.logRoute),
      method: 'GET',
      timestamp: new Date(),
      duration_ms: 1,
      source_ip: '2001:db8::1',
    });
    expect(exact.route).toBe(text(TEXT.logRoute));
    expect(exact.source_ip).toBe('2001:db8::1');
  });
});
