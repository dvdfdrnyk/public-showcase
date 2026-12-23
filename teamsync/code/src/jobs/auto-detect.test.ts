import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock all external dependencies before importing the module under test
vi.mock('@/lib/db', () => ({ connectDB: vi.fn() }));

vi.mock('@/models/Project', () => ({
  default: { find: vi.fn() },
}));

vi.mock('@/models/Update', () => ({
  default: { create: vi.fn() },
}));

vi.mock('@/models/ActivityLog', () => ({
  default: { updateOne: vi.fn() },
}));

vi.mock('./utils/git-detection', () => ({
  detectGitChanges: vi.fn(),
}));

vi.mock('./utils/local-detection', () => ({
  detectLocalChanges: vi.fn(),
}));

// The AI call is mocked; clampSynopsis (the TEXT.synopsis cut) is the real one.
vi.mock('./utils/synopsis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./utils/synopsis')>()),
  generateSynopsis: vi.fn(),
}));

// E-11 Phase 4: committed-changelog ingestion. Mocked so tests are hermetic
// (the real helper reads <repoPath>/.teamsync/changelog/ off disk). Returns
// undefined by default → falsy → falls through to generateSynopsis, preserving
// the pre-E-11 behavior the existing tests assert on.
vi.mock('./utils/changelog-ingest', () => ({
  readChangelogNarrative: vi.fn(),
}));

vi.mock('@/lib/notifications', () => ({
  triggerAutoThreadCreatedNotifications: vi.fn(),
}));

vi.mock('@/lib/recalculateIntensity', () => ({
  recalculateIntensity: vi.fn(),
}));

// runAutoDetect calls addProjectContributor (wired in after this test was first
// written). The real implementation hits Project.updateOne — absent on the
// partial Project mock above — which would throw inside the per-project
// try/catch and silently skip the recalculateIntensity + notification steps the
// last two tests assert on. Mock it so the per-project flow runs end-to-end.
vi.mock('@/lib/contributors', () => ({
  addProjectContributor: vi.fn(),
}));

import mongoose from 'mongoose';

// Helper to build a mock project
function makeProject(override: Partial<{
  _id: mongoose.Types.ObjectId;
  title: string;
  tracking_mode: string;
  paths: Array<{ path: string; type: 'git' | 'local'; branch: string | null }>;
}> = {}) {
  return {
    _id: new mongoose.Types.ObjectId(),
    title: override.title ?? 'Test Project',
    tracking_mode: override.tracking_mode ?? 'auto',
    paths: override.paths ?? [{ path: '/repo', type: 'git', branch: 'main' }],
    ...override,
  };
}

// Helper to build a mock FileChange
function makeFileChange(filePath = 'src/index.ts') {
  return {
    path: filePath,
    action: 'modified' as const,
    lines_changed: 5,
    contributor_id: new mongoose.Types.ObjectId().toString(),
    contributor_name: 'Alice',
  };
}

// Helper: set up Project.find().lean() to resolve with given projects array
async function mockProjectFind(projects: ReturnType<typeof makeProject>[]) {
  const { default: Project } = await import('@/models/Project');
  (Project.find as ReturnType<typeof vi.fn>).mockReturnValue({
    lean: vi.fn().mockResolvedValue(projects),
  });
}

describe('runAutoDetect', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('skips projects with tracking_mode "manual" — verified via DB query filter', async () => {
    const { default: Project } = await import('@/models/Project');

    // Return empty — simulates DB correctly filtering out manual projects
    await mockProjectFind([]);

    const { runAutoDetect } = await import('./auto-detect');
    await runAutoDetect();

    // The find call must include the $in filter that excludes manual
    const findCall = (Project.find as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(findCall.tracking_mode).toEqual({ $in: ['auto', 'hybrid'] });
  });

  it('skips projects where all paths return zero file changes', async () => {
    const { default: Update } = await import('@/models/Update');
    const { detectGitChanges } = await import('./utils/git-detection');

    await mockProjectFind([
      makeProject({ tracking_mode: 'auto', paths: [{ path: '/repo', type: 'git', branch: 'main' }] }),
    ]);
    (detectGitChanges as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const { runAutoDetect } = await import('./auto-detect');
    await runAutoDetect();

    expect(Update.create).not.toHaveBeenCalled();
  });

  it('creates one combined Update document per project per day regardless of path count', async () => {
    const { default: Update } = await import('@/models/Update');
    const { detectGitChanges } = await import('./utils/git-detection');
    const { generateSynopsis } = await import('./utils/synopsis');

    const project = makeProject({
      paths: [
        { path: '/repo1', type: 'git', branch: 'main' },
        { path: '/repo2', type: 'git', branch: 'main' },
      ],
    });

    await mockProjectFind([project]);
    (detectGitChanges as ReturnType<typeof vi.fn>).mockResolvedValue([makeFileChange()]);
    (generateSynopsis as ReturnType<typeof vi.fn>).mockResolvedValue('Some synopsis text');
    (Update.create as ReturnType<typeof vi.fn>).mockResolvedValue({ _id: new mongoose.Types.ObjectId() });

    const { runAutoDetect } = await import('./auto-detect');
    await runAutoDetect();

    // Only one create call despite two paths
    expect(Update.create).toHaveBeenCalledTimes(1);
  });

  it('sets synopsis_fallback: true when generateSynopsis returns null', async () => {
    const { default: Update } = await import('@/models/Update');
    const { detectGitChanges } = await import('./utils/git-detection');
    const { generateSynopsis } = await import('./utils/synopsis');

    const project = makeProject();
    await mockProjectFind([project]);
    (detectGitChanges as ReturnType<typeof vi.fn>).mockResolvedValue([makeFileChange()]);
    (generateSynopsis as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    (Update.create as ReturnType<typeof vi.fn>).mockResolvedValue({ _id: new mongoose.Types.ObjectId() });

    const { runAutoDetect } = await import('./auto-detect');
    await runAutoDetect();

    expect(Update.create).toHaveBeenCalledWith(
      expect.objectContaining({ synopsis_fallback: true }),
    );
  });

  it('still creates thread even when synopsis generation fails', async () => {
    const { default: Update } = await import('@/models/Update');
    const { detectGitChanges } = await import('./utils/git-detection');
    const { generateSynopsis } = await import('./utils/synopsis');

    const project = makeProject();
    await mockProjectFind([project]);
    (detectGitChanges as ReturnType<typeof vi.fn>).mockResolvedValue([makeFileChange()]);
    (generateSynopsis as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    (Update.create as ReturnType<typeof vi.fn>).mockResolvedValue({ _id: new mongoose.Types.ObjectId() });

    const { runAutoDetect } = await import('./auto-detect');
    await runAutoDetect();

    expect(Update.create).toHaveBeenCalledTimes(1);
  });

  it('calls triggerAutoThreadCreatedNotifications after each thread creation', async () => {
    const { default: Update } = await import('@/models/Update');
    const { detectGitChanges } = await import('./utils/git-detection');
    const { generateSynopsis } = await import('./utils/synopsis');
    const { triggerAutoThreadCreatedNotifications } = await import('@/lib/notifications');

    const project = makeProject();
    const threadId = new mongoose.Types.ObjectId();
    await mockProjectFind([project]);
    (detectGitChanges as ReturnType<typeof vi.fn>).mockResolvedValue([makeFileChange()]);
    (generateSynopsis as ReturnType<typeof vi.fn>).mockResolvedValue('Good synopsis');
    (Update.create as ReturnType<typeof vi.fn>).mockResolvedValue({ _id: threadId });

    const { runAutoDetect } = await import('./auto-detect');
    await runAutoDetect();

    expect(triggerAutoThreadCreatedNotifications).toHaveBeenCalledTimes(1);
    expect(triggerAutoThreadCreatedNotifications).toHaveBeenCalledWith(
      project._id,
      expect.any(mongoose.Types.ObjectId), // SYSTEM_ACTOR_ID
      threadId,
      project.title,
      'Good synopsis',
    );
  });

  it('increments auto_updates_count not manual_updates_count in ActivityLog upsert', async () => {
    const { default: Update } = await import('@/models/Update');
    const { default: ActivityLog } = await import('@/models/ActivityLog');
    const { detectGitChanges } = await import('./utils/git-detection');
    const { generateSynopsis } = await import('./utils/synopsis');

    const project = makeProject();
    await mockProjectFind([project]);
    (detectGitChanges as ReturnType<typeof vi.fn>).mockResolvedValue([makeFileChange()]);
    (generateSynopsis as ReturnType<typeof vi.fn>).mockResolvedValue('Synopsis');
    (Update.create as ReturnType<typeof vi.fn>).mockResolvedValue({ _id: new mongoose.Types.ObjectId() });

    const { runAutoDetect } = await import('./auto-detect');
    await runAutoDetect();

    const updateOneCall = (ActivityLog.updateOne as ReturnType<typeof vi.fn>).mock.calls[0];
    const updateDoc = updateOneCall[1];
    expect(updateDoc.$inc).toHaveProperty('auto_updates_count', 1);
    expect(updateDoc.$inc).not.toHaveProperty('manual_updates_count');
  });

  it('prefers the committed changelog narrative over the AI synopsis (E-11 Phase 4)', async () => {
    const { default: Update } = await import('@/models/Update');
    const { detectGitChanges } = await import('./utils/git-detection');
    const { generateSynopsis } = await import('./utils/synopsis');
    const { readChangelogNarrative } = await import('./utils/changelog-ingest');

    const project = makeProject();
    await mockProjectFind([project]);
    (detectGitChanges as ReturnType<typeof vi.fn>).mockResolvedValue([makeFileChange()]);
    (readChangelogNarrative as ReturnType<typeof vi.fn>).mockReturnValue('## Added\n- New feature');
    (generateSynopsis as ReturnType<typeof vi.fn>).mockResolvedValue('AI synopsis (should be ignored)');
    (Update.create as ReturnType<typeof vi.fn>).mockResolvedValue({ _id: new mongoose.Types.ObjectId() });

    const { runAutoDetect } = await import('./auto-detect');
    await runAutoDetect();

    expect(Update.create).toHaveBeenCalledWith(
      expect.objectContaining({
        synopsis: '## Added\n- New feature',
        synopsis_fallback: false,
      }),
    );
    // Changelog present → the (prod-dead) AI path is never invoked.
    expect(generateSynopsis).not.toHaveBeenCalled();
  });

  it('cuts a committed changelog narrative longer than TEXT.synopsis to the limit instead of failing', async () => {
    const { default: Update } = await import('@/models/Update');
    const { detectGitChanges } = await import('./utils/git-detection');
    const { readChangelogNarrative } = await import('./utils/changelog-ingest');
    const { TEXT } = await import('@/lib/limits');

    await mockProjectFind([makeProject()]);
    (detectGitChanges as ReturnType<typeof vi.fn>).mockResolvedValue([makeFileChange()]);
    const long = `## Added\n- ${'x'.repeat(TEXT.synopsis + 500)}`;
    (readChangelogNarrative as ReturnType<typeof vi.fn>).mockReturnValue(long);
    (Update.create as ReturnType<typeof vi.fn>).mockResolvedValue({ _id: new mongoose.Types.ObjectId() });

    const { runAutoDetect } = await import('./auto-detect');
    await runAutoDetect();

    const stored = (Update.create as ReturnType<typeof vi.fn>).mock.calls[0][0].synopsis as string;
    expect(stored).toHaveLength(TEXT.synopsis);
    expect(long.startsWith(stored)).toBe(true);
  });

  it('reads the changelog from the first git path with a non-empty narrative (multi-path)', async () => {
    const { default: Update } = await import('@/models/Update');
    const { detectGitChanges } = await import('./utils/git-detection');
    const { generateSynopsis } = await import('./utils/synopsis');
    const { readChangelogNarrative } = await import('./utils/changelog-ingest');

    const project = makeProject({
      paths: [
        { path: '/repo1', type: 'git', branch: 'main' },
        { path: '/repo2', type: 'git', branch: 'main' },
      ],
    });
    await mockProjectFind([project]);
    (detectGitChanges as ReturnType<typeof vi.fn>).mockResolvedValue([makeFileChange()]);
    (readChangelogNarrative as ReturnType<typeof vi.fn>)
      .mockReturnValueOnce(null) // /repo1 — no changelog
      .mockReturnValueOnce('## Fixed\n- Login redirect loop'); // /repo2
    (generateSynopsis as ReturnType<typeof vi.fn>).mockResolvedValue('AI synopsis');
    (Update.create as ReturnType<typeof vi.fn>).mockResolvedValue({ _id: new mongoose.Types.ObjectId() });

    const { runAutoDetect } = await import('./auto-detect');
    await runAutoDetect();

    expect(readChangelogNarrative as ReturnType<typeof vi.fn>).toHaveBeenCalledTimes(2);
    expect(readChangelogNarrative as ReturnType<typeof vi.fn>).toHaveBeenNthCalledWith(1, '/repo1');
    expect(readChangelogNarrative as ReturnType<typeof vi.fn>).toHaveBeenNthCalledWith(2, '/repo2');
    expect(Update.create).toHaveBeenCalledWith(
      expect.objectContaining({
        synopsis: '## Fixed\n- Login redirect loop',
        synopsis_fallback: false,
      }),
    );
    expect(generateSynopsis).not.toHaveBeenCalled();
  });

  it('falls back to the AI synopsis when there is no committed changelog', async () => {
    const { default: Update } = await import('@/models/Update');
    const { detectGitChanges } = await import('./utils/git-detection');
    const { generateSynopsis } = await import('./utils/synopsis');
    const { readChangelogNarrative } = await import('./utils/changelog-ingest');

    const project = makeProject();
    await mockProjectFind([project]);
    (detectGitChanges as ReturnType<typeof vi.fn>).mockResolvedValue([makeFileChange()]);
    (readChangelogNarrative as ReturnType<typeof vi.fn>).mockReturnValue(null);
    (generateSynopsis as ReturnType<typeof vi.fn>).mockResolvedValue('AI-authored synopsis');
    (Update.create as ReturnType<typeof vi.fn>).mockResolvedValue({ _id: new mongoose.Types.ObjectId() });

    const { runAutoDetect } = await import('./auto-detect');
    await runAutoDetect();

    expect(generateSynopsis).toHaveBeenCalledTimes(1);
    expect(Update.create).toHaveBeenCalledWith(
      expect.objectContaining({
        synopsis: 'AI-authored synopsis',
        synopsis_fallback: false,
      }),
    );
  });

  it('calls recalculateIntensity after activity log upsert', async () => {
    const { default: Update } = await import('@/models/Update');
    const { detectGitChanges } = await import('./utils/git-detection');
    const { generateSynopsis } = await import('./utils/synopsis');
    const { recalculateIntensity } = await import('@/lib/recalculateIntensity');

    const project = makeProject();
    await mockProjectFind([project]);
    (detectGitChanges as ReturnType<typeof vi.fn>).mockResolvedValue([makeFileChange()]);
    (generateSynopsis as ReturnType<typeof vi.fn>).mockResolvedValue('Synopsis');
    (Update.create as ReturnType<typeof vi.fn>).mockResolvedValue({ _id: new mongoose.Types.ObjectId() });

    const { runAutoDetect } = await import('./auto-detect');
    await runAutoDetect();

    expect(recalculateIntensity).toHaveBeenCalledTimes(1);
    expect(recalculateIntensity).toHaveBeenCalledWith(
      project._id.toString(),
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    );
  });
});
