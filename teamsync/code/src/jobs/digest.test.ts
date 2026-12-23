import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';

// --- Module mocks (vi.mock factories are hoisted; keep them self-contained) ---
vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));

vi.mock('@/models/Account', () => {
  const find = vi.fn();
  return { default: { find } };
});

vi.mock('@/models/Update', () => {
  const find = vi.fn();
  return { default: { find } };
});

vi.mock('@/lib/notifications', () => ({
  createNotification: vi.fn().mockResolvedValue(null),
}));

vi.mock('@/lib/email', () => ({
  sendEmail: vi.fn().mockResolvedValue({ messageId: 'test-message-id' }),
}));

import Account from '@/models/Account';
import Update from '@/models/Update';
import { createNotification } from '@/lib/notifications';
import { sendEmail } from '@/lib/email';

const mockSendEmail = sendEmail as unknown as ReturnType<typeof vi.fn>;

// Helper to build a lean account
function makeAccount(overrides: Record<string, unknown> = {}) {
  return {
    _id: new mongoose.Types.ObjectId(),
    email: 'user@example.com',
    email_suppressed: false,
    followed_projects: [{ project_id: new mongoose.Types.ObjectId(), notify_on: {} }],
    notification_preferences: {
      daily_digest: true,
      channels: ['email'],
      in_app_enabled: true,
    },
    ...overrides,
  };
}

// Helper to build a lean populated Update doc. `.populate('project_id', 'title')`
// makes the project_id slot a populated subdoc with `_id` and `title` (Project has
// no `name` field; the old mock returned one, which hid a blank-name bug).
function makeThread(projectId: mongoose.Types.ObjectId, projectName = 'Project Alpha') {
  return {
    _id: new mongoose.Types.ObjectId(),
    project_id: { _id: projectId, title: projectName }, // simulated populate
    date: '2026-03-17',
    synopsis: 'Fixed a critical bug',
  };
}

// Mongoose `Account.find({}).lean()` resolves the array; `.populate(...).lean()`
// chains via populate. These helpers return a thenable-compatible chain.
function chain<T>(value: T) {
  return {
    populate: vi.fn(() => ({ lean: () => Promise.resolve(value) })),
    lean: () => Promise.resolve(value),
  };
}

describe('runMorningDigest + getYesterdayActivity', () => {
  let runMorningDigest: () => Promise<void>;
  let getYesterdayActivity: () => Promise<unknown[]>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockSendEmail.mockResolvedValue({ messageId: 'test-message-id' });
    const mod = await import('./digest');
    runMorningDigest = mod.runMorningDigest;
    getYesterdayActivity = mod.getYesterdayActivity as () => Promise<unknown[]>;
  });

  it('skips accounts with followed_projects.length === 0', async () => {
    (Account.find as ReturnType<typeof vi.fn>).mockReturnValue(
      chain([makeAccount({ followed_projects: [] })]),
    );

    await runMorningDigest();
    expect(createNotification).not.toHaveBeenCalled();
    expect(Update.find).not.toHaveBeenCalled();
  });

  it('skips accounts where notification_preferences.daily_digest === false', async () => {
    const account = makeAccount({
      notification_preferences: { daily_digest: false, channels: ['email'], in_app_enabled: true },
    });
    (Account.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([account]));

    await runMorningDigest();
    expect(createNotification).not.toHaveBeenCalled();
    expect(Update.find).not.toHaveBeenCalled();
  });

  it('calls createNotification() with type "digest_ready" for each qualifying account', async () => {
    const projectId = new mongoose.Types.ObjectId();
    const account = makeAccount({
      followed_projects: [{ project_id: projectId, notify_on: {} }],
    });
    const thread = makeThread(projectId);

    (Account.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([account]));
    (Update.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([thread]));

    await runMorningDigest();

    expect(createNotification).toHaveBeenCalledOnce();
    expect(createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientId: account._id,
        type: 'digest_ready',
        actorId: null,
        title: 'Your morning digest is ready',
        actionUrl: '/digest',
      }),
    );
  });

  it('calls sendEmail() only when account.email is non-null AND channels includes "email"', async () => {
    const projectId = new mongoose.Types.ObjectId();
    const account = makeAccount({
      email: 'user@example.com',
      followed_projects: [{ project_id: projectId, notify_on: {} }],
    });
    const thread = makeThread(projectId);

    (Account.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([account]));
    (Update.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([thread]));

    await runMorningDigest();

    expect(mockSendEmail).toHaveBeenCalledOnce();
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        template: 'digest',
        to: 'user@example.com',
        vars: expect.objectContaining({
          date: expect.any(String),
          threadCount: expect.any(Number),
          threadSummaries: expect.any(Array),
          appUrl: expect.any(String),
        }),
      }),
    );
  });

  it('does not call sendEmail() when account.email is null', async () => {
    const projectId = new mongoose.Types.ObjectId();
    const account = makeAccount({
      email: null,
      followed_projects: [{ project_id: projectId, notify_on: {} }],
    });
    const thread = makeThread(projectId);

    (Account.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([account]));
    (Update.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([thread]));

    await runMorningDigest();
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(createNotification).toHaveBeenCalledOnce();
  });

  it('does not call sendEmail() when channels does not include "email"', async () => {
    const projectId = new mongoose.Types.ObjectId();
    const account = makeAccount({
      followed_projects: [{ project_id: projectId, notify_on: {} }],
      notification_preferences: {
        daily_digest: true,
        channels: ['in_app'],
        in_app_enabled: true,
      },
    });
    const thread = makeThread(projectId);

    (Account.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([account]));
    (Update.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([thread]));

    await runMorningDigest();
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(createNotification).toHaveBeenCalledOnce();
  });

  it('skips email send when account.email_suppressed is true; still creates in-app notification', async () => {
    const projectId = new mongoose.Types.ObjectId();
    const account = makeAccount({
      email_suppressed: true,
      followed_projects: [{ project_id: projectId, notify_on: {} }],
    });
    const thread = makeThread(projectId);

    (Account.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([account]));
    (Update.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([thread]));

    await runMorningDigest();
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(createNotification).toHaveBeenCalledOnce();
  });

  it('continues without throwing when sendEmail returns null (failure)', async () => {
    mockSendEmail.mockResolvedValueOnce(null);
    const projectId = new mongoose.Types.ObjectId();
    const account = makeAccount({
      followed_projects: [{ project_id: projectId, notify_on: {} }],
    });
    const thread = makeThread(projectId);

    (Account.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([account]));
    (Update.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([thread]));

    await expect(runMorningDigest()).resolves.toBeUndefined();
  });

  it('threadSummaries entries include project_id + project_name + title + synopsis', async () => {
    const projectId = new mongoose.Types.ObjectId();
    const account = makeAccount({
      followed_projects: [{ project_id: projectId, notify_on: {} }],
    });
    const thread = makeThread(projectId, 'Apollo');

    (Account.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([account]));
    const updates = chain([thread]);
    (Update.find as ReturnType<typeof vi.fn>).mockReturnValue(updates);

    await runMorningDigest();

    // The project's display field is `title`; populating 'name' left every
    // project name blank in the digest.
    expect(updates.populate).toHaveBeenCalledWith('project_id', 'title');
    const call = mockSendEmail.mock.calls[0][0] as {
      vars: { threadSummaries: Array<Record<string, unknown>> };
    };
    expect(call.vars.threadSummaries[0]).toEqual(
      expect.objectContaining({
        project_id: projectId.toString(),
        project_name: 'Apollo',
        title: expect.any(String),
        synopsis: expect.any(String),
      }),
    );
  });

  it('getYesterdayActivity returns one row per (account, project) tuple', async () => {
    // 2 accounts each follow 2 projects; 4 Update docs spanning all 4 (account, project) pairs.
    // The function loops accounts → updates-for-that-account → groups by project_id.
    // For account A following {P1,P2} with one update per project, returns 2 rows.
    const p1 = new mongoose.Types.ObjectId();
    const p2 = new mongoose.Types.ObjectId();
    const accountA = makeAccount({
      followed_projects: [
        { project_id: p1, notify_on: {} },
        { project_id: p2, notify_on: {} },
      ],
    });
    const accountB = makeAccount({
      _id: new mongoose.Types.ObjectId(),
      email: 'b@example.com',
      followed_projects: [
        { project_id: p1, notify_on: {} },
        { project_id: p2, notify_on: {} },
      ],
    });

    (Account.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([accountA, accountB]));
    (Update.find as ReturnType<typeof vi.fn>).mockReturnValue(
      chain([makeThread(p1, 'P1'), makeThread(p2, 'P2')]),
    );

    const rows = await getYesterdayActivity();
    expect(rows).toHaveLength(4);
  });

  it('getYesterdayActivity skips accounts with notification_preferences.daily_digest === false', async () => {
    const account = makeAccount({
      notification_preferences: { daily_digest: false, channels: ['email'], in_app_enabled: true },
    });
    (Account.find as ReturnType<typeof vi.fn>).mockReturnValue(chain([account]));

    const rows = await getYesterdayActivity();
    expect(rows).toHaveLength(0);
  });
});
