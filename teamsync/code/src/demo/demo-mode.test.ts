import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { runWithRequestContext } from '@/lib/request-context';

/**
 * Demo mode (DEMO_MODE=true): the seed, the outbound kill-switches and the
 * demo changelogs. Sign-in with an access code, demo sessions and the
 * read-only guard are in code-signin.test.ts.
 */

let mongod: MongoMemoryServer;

// The demo copy resolves every model to the database of the request’s access
// code (lib/demo-db.ts), so each test that reaches the database runs as a
// request for one code.
function asVisitor<T>(fn: () => Promise<T>): Promise<T> {
  return runWithRequestContext({ requestId: 'demo-mode-test', path: '/test', demoCodeId: 'demomode' }, fn);
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri('teamsync-demo-test');
  process.env.JWT_SECRET = 'test-secret-demo-mode-0123456789abcdef';
  process.env.DEMO_MODE = 'true';
  const { connectDB } = await import('@/lib/db');
  await connectDB();
});

afterEach(() => {
  process.env.DEMO_MODE = 'true';
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
  delete process.env.JWT_SECRET;
  delete process.env.DEMO_MODE;
});

describe('demo seed', () => {
  it('loads the fictional team, projects, threads, activity and notifications', () =>
    asVisitor(async () => {
      const { seedDemoData } = await import('@/demo/seed');
      const summary = await seedDemoData();
      expect(summary.accounts).toBe(6);
      expect(summary.projects).toBe(7);
      expect(summary.threads).toBeGreaterThan(0);
      expect(summary.activityDays).toBeGreaterThan(0);

      const Project = (await import('@/models/Project')).default;
      const projects = await Project.find({}).lean();
      // Each sample project shows its made-up repo, read from the demo's snapshots (spec R2-1).
      expect(projects.every((p) => p.github_repos?.length === 1 && p.github_repos[0].owner === 'teamsync-sample-co')).toBe(true);
      expect(projects.every((p) => p.classification === 'coding')).toBe(true);
      // Every project's Tasks tab nests three levels: task, group, task in the group.
      type Todo = { children: Array<{ subtodos: unknown[] }> };
      for (const p of projects) {
        expect(
          (p.todos as Todo[]).some((t) => t.children.some((c) => c.subtodos.length > 0)),
          p.slug,
        ).toBe(true);
      }
      // No task is done in the future (the newest project is two days old).
      const now = Date.now();
      const doneDates = JSON.stringify(projects.map((p) => p.todos)).match(/"completed_at":"[^"]+"/g) ?? [];
      expect(doneDates.length).toBeGreaterThan(0);
      for (const d of doneDates) expect(new Date(d.slice(16, -1)).getTime()).toBeLessThanOrEqual(now);
    }));

  it("draws each copy's visitor a random tag color away from the team's hues; the team keeps theirs (v2.0.10 row 2c)", () =>
    asVisitor(async () => {
      const { seedDemoData } = await import('@/demo/seed');
      const { DEMO_PEOPLE } = await import('@/demo/fixtures');
      const { randomTagColor, tagHue, hueDistance, TAG_HUE_MIN_GAP } = await import('@/lib/tag-colors');
      const { hexToHsl } = await import('@/lib/color');
      const Account = (await import('@/models/Account')).default;
      const team = DEMO_PEOPLE.filter((p) => p.key !== 'visitor');

      for (const r of [0, 0.37, 0.99]) {
        const spy = vi.spyOn(Math, 'random').mockReturnValue(r);
        try {
          await seedDemoData();
        } finally {
          spy.mockRestore();
        }
        const accounts = await Account.find({}, { github_login: 1, tag_color: 1, email: 1 }).lean<Array<{ email: string; tag_color: string }>>();
        const visitor = accounts.find((a) => a.email === DEMO_PEOPLE.find((p) => p.key === 'visitor')!.email)!;
        expect(visitor.tag_color).toBe(randomTagColor(team.map((p) => p.tagColor), () => r));
        expect(visitor.tag_color).not.toBe('#A39C8F');
        const hsl = hexToHsl(visitor.tag_color)!;
        expect(Math.round(hsl.s)).toBe(65);
        expect(Math.round(hsl.l)).toBe(58);
        for (const p of team) expect(hueDistance(hsl.h, tagHue(p.tagColor)!)).toBeGreaterThan(TAG_HUE_MIN_GAP - 0.5);
        for (const p of team) expect(accounts.find((a) => a.email === p.email)!.tag_color).toBe(p.tagColor);
      }
    }));

  it('gives active projects a sparkline and sorts the new project first', () =>
    asVisitor(async () => {
      const { getActivitySortedProjects } = await import('@/lib/projects');
      const projects = await getActivitySortedProjects({ status: 'active' });
      expect(projects[0].slug).toBe('design-tokens');
      expect(projects[0].sort_tier).toBe(0);
      const mobile = projects.find((p: { slug: string }) => p.slug === 'harbor-mobile-2');
      expect(mobile.sort_tier).toBe(1);
      expect(mobile.sparkline_data.length).toBeGreaterThan(0);
      const triage = projects.find((p: { slug: string }) => p.slug === 'support-triage-playbook');
      expect(triage.sort_tier).toBe(2);
    }));

  it('refuses to seed a database that holds a non-demo account', () =>
    asVisitor(async () => {
      const Account = (await import('@/models/Account')).default;
      await Account.create({ name: 'Someone', email: 'someone@example.com', status: 'active' });
      const { seedDemoData } = await import('@/demo/seed');
      await expect(seedDemoData()).rejects.toThrow(/Refusing to seed/);
      await Account.deleteOne({ email: 'someone@example.com' });
    }));

  it('refuses to wipe projects that no demo seed wrote, even with no other account present', () =>
    asVisitor(async () => {
      const Account = (await import('@/models/Account')).default;
      const Project = (await import('@/models/Project')).default;
      const demoAccounts = await Account.find({ email: /@demo.teamsync.test$/ }).lean();
      await Account.deleteMany({ email: /@demo.teamsync.test$/ });
      const real = await Project.create({
        title: 'Real project',
        status: 'active',
        tracking_mode: 'manual',
        created_by: new mongoose.Types.ObjectId(),
      });
      try {
        const { seedDemoData } = await import('@/demo/seed');
        await expect(seedDemoData()).rejects.toThrow(/Refusing to seed/);
        expect(await Project.exists({ _id: real._id })).toBeTruthy();
      } finally {
        await Project.deleteOne({ _id: real._id });
        await Account.insertMany(demoAccounts);
      }
    }));
});

// Sign-in with an access code, demo sessions and the read-only guard: code-signin.test.ts.

describe('outbound kill-switches', () => {
  it('blocks the GitHub client, the GitHub App and email in demo mode', async () => {
    const { makeGitHubClient } = await import('@/lib/github/client');
    expect(() => makeGitHubClient('anything')).toThrow(/demo mode/);

    const { getInstallationOctokit } = await import('@/lib/github-app');
    process.env.GITHUB_APP_INSTALLATION_ID = '1';
    await expect(getInstallationOctokit()).rejects.toThrow(/demo mode/);
    delete process.env.GITHUB_APP_INSTALLATION_ID;

    const { getTransport } = await import('@/lib/email/transport');
    expect(() => getTransport()).toThrow(/demo mode/);
  });

  it('refuses the GitHub sign-in and machine API paths', async () => {
    const { isDemoBlockedPath } = await import('@/lib/demo');
    expect(isDemoBlockedPath('/api/auth/github/start')).toBe(true);
    expect(isDemoBlockedPath('/api/machine/projects')).toBe(true);
    expect(isDemoBlockedPath('/api/auth/code')).toBe(false);
    expect(isDemoBlockedPath('/api/projects')).toBe(false);
  });
});

describe('demo changelogs', () => {
  it('returns newest-first buckets for a seeded project and none for an unknown one', async () => {
    const { getDemoChangelogs } = await import('@/demo/fixtures');
    const mobile = getDemoChangelogs('harbor-mobile-2');
    expect(mobile.map((c) => c.bucket)).toEqual(['v2.0.0-beta.2', 'v2.0.0-beta.1', 'v1.9.4']);
    expect(getDemoChangelogs('no-such-project')).toEqual([]);
  });
});
