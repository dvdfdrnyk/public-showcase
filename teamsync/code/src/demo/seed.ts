/**
 * Loads the fictional demo data (src/demo/fixtures.ts) into the database the
 * app is connected to. In the demo copy that is the database of the access code
 * the current request belongs to (lib/demo-db.ts), so the seed runs inside a
 * request context.
 *
 * Safety: refuses to touch a database that holds any account outside the demo
 * domain, so it can never wipe real data. It only clears the collections it
 * writes, and only after that check passes.
 */

import { randomUUID } from 'crypto';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/db';
import Account from '@/models/Account';
import Project from '@/models/Project';
import Update from '@/models/Update';
import ActivityLog from '@/models/ActivityLog';
import Notification from '@/models/Notification';
import ModuleInstall from '@/models/ModuleInstall';
import RepoChange from '@/models/RepoChange';
import { randomTagColor } from '@/lib/tag-colors';
import {
  DEMO_PEOPLE,
  DEMO_PROJECTS,
  DEMO_THREADS,
  VISITOR_FOLLOWS,
  VISITOR_NOTIFICATIONS,
  VISITOR_PINS,
  utcDayString,
  type DemoProject,
  type PersonKey,
  type ProjectKey,
} from './fixtures';
import { DEMO_LOGINS, SAMPLE_REPO_FOR } from './repos/sample';

const DEMO_EMAIL_DOMAIN = /@demo\.teamsync\.test$/;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Small deterministic PRNG (mulberry32), so every seed run draws the same graphs. */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

/** Same 0-4 bucketing as lib/recalculateIntensity.ts, applied to a whole history at once. */
function withIntensity<T extends { total_changes: number; manual_updates_count: number; reply_count: number }>(
  rows: T[],
): Array<T & { intensity: number }> {
  const score = (r: T) => r.total_changes + r.manual_updates_count * 3 + r.reply_count * 1.5;
  const sorted = rows.map(score).sort((a, b) => a - b);
  const p25 = percentile(sorted, 25);
  const p50 = percentile(sorted, 50);
  const p75 = percentile(sorted, 75);
  return rows.map((r) => {
    const s = score(r);
    const intensity = s === 0 ? 0 : s <= p25 ? 1 : s <= p50 ? 2 : s <= p75 ? 3 : 4;
    return { ...r, intensity };
  });
}

async function assertDemoOnlyDatabase(): Promise<void> {
  const foreign = await Account.countDocuments({
    role: { $ne: 'system' },
    email: { $not: DEMO_EMAIL_DOMAIN },
  });
  if (foreign > 0) {
    throw new Error(
      'Refusing to seed: this database holds accounts that are not demo accounts. ' +
        'Point MONGODB_URI at an empty, demo-only database.',
    );
  }
  // The seed wipes projects, threads, activity and notifications. With no demo
  // account present, any of those came from something other than an earlier
  // demo seed (a database holding only system accounts, say), so leave it be.
  if ((await Account.countDocuments({ email: DEMO_EMAIL_DOMAIN })) === 0) {
    const counts = await Promise.all([Project, Update, ActivityLog, Notification].map((m) => m.countDocuments({})));
    if (counts.some((n) => n > 0)) {
      throw new Error(
        'Refusing to seed: this database holds projects or threads that no demo seed wrote. ' +
          'Point MONGODB_URI at an empty, demo-only database.',
      );
    }
  }
}

export interface SeedSummary {
  accounts: number;
  projects: number;
  threads: number;
  replies: number;
  activityDays: number;
  notifications: number;
}

/**
 * Seeds the demo data. Every copy's visitor starts as "Demo Visitor"
 * (DEMO_VISITOR_NAME, v2.0.11 E2), never named after the access code, so the
 * code doesn't show on the visitor's posts; the visitor can rename themselves.
 */
export async function seedDemoData(now: Date = new Date()): Promise<SeedSummary> {
  await connectDB();
  await assertDemoOnlyDatabase();

  await Promise.all([
    Account.deleteMany({ email: DEMO_EMAIL_DOMAIN }),
    Project.deleteMany({}),
    Update.deleteMany({}),
    ActivityLog.deleteMany({}),
    Notification.deleteMany({}),
  ]);

  const ago = (ms: number) => new Date(now.getTime() - ms);

  // ── Ids up front, so documents can reference each other ──
  const personId = new Map<PersonKey, mongoose.Types.ObjectId>(
    DEMO_PEOPLE.map((p) => [p.key, new mongoose.Types.ObjectId()]),
  );
  const projectId = new Map<ProjectKey, mongoose.Types.ObjectId>(
    DEMO_PROJECTS.map((p) => [p.key, new mongoose.Types.ObjectId()]),
  );
  const threadId = new Map<string, mongoose.Types.ObjectId>(
    DEMO_THREADS.map((t) => [t.id, new mongoose.Types.ObjectId()]),
  );
  const pid = (k: ProjectKey) => projectId.get(k)!;
  const uid = (k: PersonKey) => personId.get(k)!;
  const projectByKey = new Map<ProjectKey, DemoProject>(DEMO_PROJECTS.map((p) => [p.key, p]));

  // Build each document through its model (defaults, casting, validation),
  // then insert the plain objects directly so the backdated created_at and
  // updated_at values are kept as written.
  async function insert<T>(model: mongoose.Model<T>, docs: Record<string, unknown>[]): Promise<void> {
    if (docs.length === 0) return;
    const plain = docs.map((d) => {
      const doc = new model(d);
      const err = doc.validateSync();
      if (err) throw err;
      return doc.toObject({ depopulate: true });
    });
    await model.collection.insertMany(plain as never[]);
  }

  // ── Accounts ──
  const notifyOn = {
    thread_reply: true,
    thread_mention: true,
    auto_thread_created: true,
    manual_thread_created: true,
    project_added: true,
    project_removed: true,
    digest: true,
  };
  const unread = VISITOR_NOTIFICATIONS.filter((n) => !n.read).length;
  // Row 2c (v2.0.10): each copy's visitor gets its own random tag color,
  // away from the five fixed people's hues (lib/tag-colors.ts); the people
  // keep theirs. A copy seeded before keeps its visitor's color (Q3).
  const visitorColor = randomTagColor(DEMO_PEOPLE.filter((p) => p.key !== 'visitor').map((p) => p.tagColor));
  await insert(
    Account,
    DEMO_PEOPLE.map((p, i) => {
      const isVisitor = p.key === 'visitor';
      return {
        _id: uid(p.key),
        name: p.name,
        email: p.email,
        // A made-up GitHub handle (no GitHub account), so the sample repos'
        // tasks can be assigned to this person (src/demo/repos/sample/).
        github_login: DEMO_LOGINS[p.key],
        status: 'active',
        role: p.role,
        tag_color: isVisitor ? visitorColor : p.tagColor,
        working_on_today: p.workingOnToday.map(pid),
        active_projects: DEMO_PROJECTS.filter((pr) => pr.contributors.includes(p.key)).map((pr) => pid(pr.key)),
        pinned_projects: isVisitor ? VISITOR_PINS.map(pid) : [],
        followed_projects: isVisitor
          ? VISITOR_FOLLOWS.map((k) => ({ project_id: pid(k), notify_on: notifyOn }))
          : DEMO_PROJECTS.filter((pr) => pr.contributors.includes(p.key)).map((pr) => ({
              project_id: pid(pr.key),
              notify_on: notifyOn,
            })),
        notification_preferences: { channels: ['in_app'] },
        unread_count: isVisitor ? unread : 0,
        created_at: ago((320 - i * 10) * DAY),
        updated_at: ago(DAY),
      };
    }),
  );

  // ── Projects (with todo trees) ──
  await insert(
    Project,
    DEMO_PROJECTS.map((p) => {
      const created = ago(p.createdDaysAgo * DAY);
      const todos = p.todos.map((t, i) => {
        const todoCreated = new Date(created.getTime() + (i + 1) * 6 * HOUR);
        // Done three days after the task was made, but never later than an hour ago
        // (a project only two days old would otherwise finish tasks in the future).
        const doneAt = (done?: boolean) =>
          done ? new Date(Math.min(todoCreated.getTime() + 3 * DAY, now.getTime() - HOUR)) : null;
        return {
          _id: randomUUID(),
          text: t.text,
          completed: !!t.done,
          completed_at: doneAt(t.done),
          created_at: todoCreated,
          subtodos: (t.subtodos ?? []).map((s) => ({
            _id: randomUUID(),
            text: s.text,
            completed: !!s.done,
            completed_at: doneAt(s.done),
            created_at: todoCreated,
          })),
          children: (t.children ?? []).map((c) => ({
            _id: randomUUID(),
            text: c.text,
            subtodos: c.subtodos.map((s) => ({
              _id: randomUUID(),
              text: s.text,
              completed: !!s.done,
              completed_at: doneAt(s.done),
              created_at: todoCreated,
            })),
          })),
        };
      });
      return {
        _id: pid(p.key),
        title: p.title,
        slug: p.slug,
        description: p.description,
        project_body: p.body,
        tags: p.tags,
        tracking_mode: p.trackingMode,
        paths: [],
        // Each sample project shows its made-up repo (spec R2-1), read from
        // the shared snapshot, never from GitHub.
        github_repos: [{ ...SAMPLE_REPO_FOR[p.key], default_branch: 'main' }],
        classification: 'coding',
        active_workers: DEMO_PEOPLE.filter((u) => u.workingOnToday.includes(p.key)).map((u) => uid(u.key)),
        contributors: p.contributors.map(uid),
        status: 'active',
        created_by: uid(p.createdBy),
        todos,
        changelog_mode: p.changelogMode,
        // A sample project: the demo copy refuses to delete it (spec decision 6).
        demo_sample: true,
        created_at: created,
        updated_at: ago(Math.min(p.createdDaysAgo, 1) * DAY),
      };
    }),
  );

  // ── Threads (updates) with replies ──
  let replyCount = 0;
  const replyCountByProjectDay = new Map<string, number>();
  const manualByProjectDay = new Map<string, number>();
  const autoByProjectDay = new Map<string, number>();
  const bump = (m: Map<string, number>, key: string, n = 1) => m.set(key, (m.get(key) ?? 0) + n);

  await insert(
    Update,
    DEMO_THREADS.map((t) => {
      const posted = new Date(ago(t.daysAgo * DAY).getTime() - 7 * HOUR);
      const date = utcDayString(t.daysAgo, now);
      const key = `${t.project}|${date}`;
      bump(t.source === 'manual' ? manualByProjectDay : autoByProjectDay, key);
      const replies = (t.replies ?? []).map((r) => {
        replyCount += 1;
        const at = new Date(posted.getTime() + r.afterHours * HOUR);
        bump(replyCountByProjectDay, `${t.project}|${at.toISOString().slice(0, 10)}`);
        return {
          _id: new mongoose.Types.ObjectId(),
          author_id: uid(r.author),
          body: r.body,
          attachments: [],
          created_at: at,
          edited_at: null,
          edit_count: 0,
        };
      });
      const lastTouch = replies.length > 0 ? replies[replies.length - 1].created_at : posted;
      const contributors =
        t.source === 'auto'
          ? (t.contributors ?? []).map(uid)
          : [uid(t.author!), ...(t.replies ?? []).map((r) => uid(r.author))].filter(
              (v, i, arr) => arr.findIndex((x) => x.equals(v)) === i,
            );
      return {
        _id: threadId.get(t.id),
        project_id: pid(t.project),
        date,
        source: t.source,
        author_id: t.source === 'manual' ? uid(t.author!) : null,
        authorship: { origin: t.source, modified_by: null, modified_at: null, edit_count: 0 },
        synopsis: t.synopsis,
        synopsis_format: t.source === 'auto' ? 'markdown' : 'plaintext',
        body: t.body ?? '',
        file_changes: (t.fileChanges ?? []).map((f) => ({
          path: f.path,
          action: f.action,
          lines_changed: f.lines,
          contributor_id: uid(f.by),
        })),
        contributors,
        replies,
        is_pinned: !!t.pinned,
        synopsis_fallback: false,
        created_at: posted,
        updated_at: lastTouch,
      };
    }),
  );

  // ── Activity history (heartbeat graph, sparklines, sort order) ──
  const activityRows: Record<string, unknown>[] = [];
  DEMO_PROJECTS.forEach((p, index) => {
    if (!p.activity) return;
    const rand = prng(1000 + index * 97);
    const { historyDays, busy, quietRecentDays } = p.activity;
    const rows: Array<{
      project_id: mongoose.Types.ObjectId;
      date: string;
      total_changes: number;
      lines_added: number;
      lines_removed: number;
      contributors: mongoose.Types.ObjectId[];
      manual_updates_count: number;
      auto_updates_count: number;
      reply_count: number;
    }> = [];
    for (let d = historyDays; d >= 0; d--) {
      const date = utcDayString(d, now);
      const key = `${p.key}|${date}`;
      const manual = manualByProjectDay.get(key) ?? 0;
      const auto = autoByProjectDay.get(key) ?? 0;
      const replies = replyCountByProjectDay.get(key) ?? 0;
      const hasThread = manual + auto + replies > 0;
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      const weekend = weekday === 0 || weekday === 6;
      // A quiet stretch at the end of the history (dormant projects), weekends
      // mostly quiet, and a slow wave so the graph has busy and calm weeks.
      if (!hasThread) {
        if (d < quietRecentDays) continue;
        const wave = 0.75 + 0.25 * Math.sin((d / 17) * Math.PI);
        const chance = busy * wave * (weekend ? 0.25 : 1);
        if (rand() > chance) continue;
      }
      const changes = auto > 0 ? 6 + Math.floor(rand() * 18) : Math.floor(rand() * 14 * busy) + 1;
      const people = p.contributors.filter((c) => c !== 'visitor');
      const who = people.filter(() => rand() < 0.6);
      rows.push({
        project_id: pid(p.key),
        date,
        total_changes: changes,
        lines_added: changes * (8 + Math.floor(rand() * 30)),
        lines_removed: changes * Math.floor(rand() * 12),
        contributors: (who.length > 0 ? who : people.slice(0, 1)).map(uid),
        manual_updates_count: manual,
        auto_updates_count: auto,
        reply_count: replies,
      });
    }
    activityRows.push(...withIntensity(rows));
  });
  await insert(ActivityLog, activityRows);

  // ── Notifications for the demo visitor ──
  await insert(
    Notification,
    VISITOR_NOTIFICATIONS.map((n) => {
      const project = n.project ? projectByKey.get(n.project) : undefined;
      const actionUrl =
        n.type === 'digest_ready'
          ? '/digest'
          : project
            ? `/projects/${project.slug}${n.thread ? '?tab=threads' : ''}`
            : '/projects';
      return {
        recipient_id: uid('visitor'),
        type: n.type,
        read: n.read,
        dismissed: false,
        project_id: n.project ? pid(n.project) : null,
        thread_id: n.thread ? threadId.get(n.thread) : null,
        reply_id: null,
        actor_id: n.actor ? uid(n.actor) : null,
        title: n.title,
        body: n.body,
        action_url: actionUrl,
        created_at: ago(n.hoursAgo * HOUR),
      };
    }),
  );

  // Make sure every index (including the TTL ones) exists before serving. The
  // demo copy creates no index by itself (lib/demo-db.ts), so ModuleInstall's
  // unique index is built here too, though the seed writes no module installs.
  await Promise.all(
    [Account, Project, Update, ActivityLog, Notification, ModuleInstall, RepoChange].map((m) => m.createIndexes()),
  );

  return {
    accounts: DEMO_PEOPLE.length,
    projects: DEMO_PROJECTS.length,
    threads: DEMO_THREADS.length,
    replies: replyCount,
    activityDays: activityRows.length,
    notifications: VISITOR_NOTIFICATIONS.length,
  };
}
