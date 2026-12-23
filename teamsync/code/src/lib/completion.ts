/**
 * E-14 / E-09 shared: leaf-only project completion rollup.
 *
 * This is the pure, server-AND-client-safe home for the completion arithmetic
 * that E-09 introduced on the project DETAIL header. E-14 extends the same
 * metric to the project CARDS at /projects (grid + list), so the logic lives
 * here — a module with NO server-only imports (no mongoose / model), so both
 * the server list page (`app/projects/page.tsx`, which attaches the counts) and
 * the client `ProjectCard` (which renders the bar) can import it.
 *
 * Counting rule — IDENTICAL to the detail-header bar and MUST stay in lock-step:
 * only COMPLETABLE LEAF tasks count — a leaf top-level todo (no subtodos, no
 * children) plus every subtodo (including those nested under child groups). A
 * top-level todo that HAS subtodos/children is a non-checkable section header
 * and is NOT counted itself (otherwise a fully-done section reads 3/4, never
 * reaching 100%). `percent` is completed/total rounded; `total === 0` hides the
 * bar at every call site.
 *
 * Single source of truth: `ProjectDetailClient` (detail header) and
 * `ProjectCard` (E-14 card bars) both import `computeTodoCompletion` from here.
 * The detail component's former private copy was removed in the E-14 de-dup
 * follow-up, so this module is the only home for the metric + its unit tests
 * (`completion.test.ts`).
 */

/** Compact completion counts for a project's todo tree. */
export interface ProjectCompletion {
  completed: number;
  total: number;
  percent: number;
}

/** Minimal structural shape the metric reads — a subset of `TodoItem`. */
type CompletionTodo = {
  completed?: boolean;
  subtodos?: Array<{ completed?: boolean }>;
  children?: Array<{ subtodos?: Array<{ completed?: boolean }> }>;
};

export function computeTodoCompletion(
  todos: CompletionTodo[] | undefined,
): ProjectCompletion {
  let completed = 0;
  let total = 0;
  for (const todo of todos ?? []) {
    const isContainer =
      (todo.subtodos?.length ?? 0) > 0 || (todo.children?.length ?? 0) > 0;
    if (!isContainer) {
      total += 1;
      if (todo.completed) completed += 1;
    }
    for (const sub of todo.subtodos ?? []) {
      total += 1;
      if (sub.completed) completed += 1;
    }
    for (const child of todo.children ?? []) {
      for (const sub of child.subtodos ?? []) {
        total += 1;
        if (sub.completed) completed += 1;
      }
    }
  }
  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);
  return { completed, total, percent };
}
