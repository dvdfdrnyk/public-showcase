/**
 * The sample projects' task trees and their repos' tasks show off nesting.
 *
 * Tasks tab (fixtures.ts → Project.todos): three levels and no deeper, a
 * top-level task, its groups (`children`) and the tasks in each group
 * (`subtodos`). Every sample project uses all three, with done, open and
 * in-progress work.
 *
 * Repo tasks (repos/sample/*.ts → issues with sub-issues): two levels, a
 * parent and its sub-tasks; lib/inbox/issues.ts refuses a third.
 */
import { describe, it, expect } from 'vitest';
import { DEMO_PROJECTS, type DemoTodo } from './fixtures';
import { DEMO_LOGINS, SAMPLE_REPOS, SAMPLE_REPO_FOR } from './repos/sample';

type Leaf = { text: string; done?: boolean };

/** How many levels a top-level task spans: 1 alone, 2 with sub-tasks, 3 with groups of tasks. */
function depth(t: DemoTodo): number {
  if ((t.children ?? []).some((c) => c.subtodos.length > 0)) return 3;
  if ((t.subtodos ?? []).length > 0) return 2;
  return 1;
}

/** The checkable tasks (what the TASKS counter counts): a lone top-level task, every sub-task. */
function leaves(t: DemoTodo): Leaf[] {
  const nested = [...(t.subtodos ?? []), ...(t.children ?? []).flatMap((c) => c.subtodos)];
  return nested.length > 0 || (t.children ?? []).length > 0 ? nested : [t];
}

/** A header or group with some, but not all, of its tasks done. */
function inProgress(tasks: Leaf[]): boolean {
  const done = tasks.filter((s) => s.done).length;
  return done > 0 && done < tasks.length;
}

describe('sample project task trees', () => {
  it('every sample project nests a task three levels deep, the most the Tasks tab holds', () => {
    for (const p of DEMO_PROJECTS) {
      expect([p.key, Math.max(...p.todos.map(depth))]).toEqual([p.key, 3]);
    }
  });

  it('every group has tasks, and a header holds either groups or flat sub-tasks', () => {
    for (const p of DEMO_PROJECTS) {
      for (const t of p.todos) {
        for (const c of t.children ?? []) expect(c.subtodos.length, `${p.key}: ${c.text}`).toBeGreaterThan(0);
        const shapes = [(t.children ?? []).length > 0, (t.subtodos ?? []).length > 0].filter(Boolean);
        expect(shapes.length, `${p.key}: ${t.text}`).toBeLessThanOrEqual(1);
        // A header's own done flag is never shown or counted.
        if (shapes.length > 0) expect(t.done, `${p.key}: ${t.text}`).toBeUndefined();
      }
    }
  });

  it('every sample project mixes done, open and in-progress work', () => {
    for (const p of DEMO_PROJECTS) {
      const all = p.todos.flatMap(leaves);
      expect([p.key, all.some((s) => s.done)]).toEqual([p.key, true]);
      expect([p.key, all.some((s) => !s.done)]).toEqual([p.key, true]);
      const groups = p.todos.flatMap((t) => [leaves(t), ...(t.children ?? []).map((c) => c.subtodos)]);
      expect([p.key, groups.some(inProgress)]).toEqual([p.key, true]);
    }
  });
});

describe('sample repo tasks', () => {
  const logins = new Set(Object.values(DEMO_LOGINS));

  it('pairs each sample project with its own repo', () => {
    const names = SAMPLE_REPOS.map((r) => r.name);
    expect(new Set(DEMO_PROJECTS.map((p) => SAMPLE_REPO_FOR[p.key].name))).toEqual(new Set(names));
  });

  it('every repo has a parent task whose sub-tasks are part done, nested two levels and no deeper', () => {
    for (const repo of SAMPLE_REPOS) {
      const byNumber = new Map(repo.issues.map((i) => [i.number, i]));
      const parents = repo.issues.filter((i) => i.sub_issues.length > 0);
      expect([repo.name, parents.length > 0]).toEqual([repo.name, true]);
      const seen = new Set<number>();
      for (const parent of parents) {
        for (const n of parent.sub_issues) {
          const child = byNumber.get(n);
          expect(child, `${repo.name}#${parent.number} → #${n}`).toBeDefined();
          // One parent each, and a sub-task is never a parent itself.
          expect(seen.has(n), `${repo.name}#${n} has two parents`).toBe(false);
          seen.add(n);
          expect(child!.sub_issues, `${repo.name}#${n}`).toEqual([]);
        }
      }
      const partDone = parents.some((p) => {
        const states = p.sub_issues.map((n) => byNumber.get(n)!.state);
        return states.includes('open') && states.includes('closed');
      });
      expect([repo.name, partDone]).toEqual([repo.name, true]);
    }
  });

  it('every repo has open and closed tasks, assigned to the sample team only', () => {
    for (const repo of SAMPLE_REPOS) {
      expect([repo.name, repo.issues.some((i) => i.state === 'open')]).toEqual([repo.name, true]);
      expect([repo.name, repo.issues.some((i) => i.state === 'closed')]).toEqual([repo.name, true]);
      for (const i of repo.issues) {
        for (const login of [i.user, ...i.assignees, ...i.comments.map((c) => c.user)]) {
          expect(logins.has(login), `${repo.name}#${i.number}: ${login}`).toBe(true);
        }
      }
      expect(new Set(repo.issues.map((i) => i.number)).size).toBe(repo.issues.length);
    }
  });
});
