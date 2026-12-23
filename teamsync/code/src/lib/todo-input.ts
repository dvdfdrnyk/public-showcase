/**
 * Validates the todo list PUT /api/projects/:id/todos replaces in one $set.
 *
 * The shape mirrors types/project.ts (TodoItem, ChildTodoItem, SubTodoItem).
 * Every entry is rebuilt from the known fields only, with types and lengths
 * checked, so the stored list is bounded (the project is one Mongo document)
 * and never holds anything a screen didn't send. The limits come from
 * lib/limits.ts, and the refusals use the same sentences as the task list's
 * own checks (components/TodoSection.tsx todoLimitMessage).
 */

import { COUNT, TEXT, hasForbiddenCharacters, isTimestampInRange, toSingleLine, tooLongMessage, tooManyMessage } from '@/lib/limits';

/** Top-level tasks on a project. */
export const MAX_TODOS = COUNT.todosTopLevel;
/** Subtasks under one task, child sections under one task, subtasks under one child section. */
export const MAX_NESTED = COUNT.todosNested;
/** A task id: the browser makes UUIDs (36 characters). */
const MAX_ID = 64;

const TOO_MANY_TOP = tooManyMessage('A project', COUNT.todosTopLevel, 'task headers');
const TOO_MANY_NESTED = tooManyMessage('A task', COUNT.todosNested, 'subtasks');
const TOO_MANY_NODES = tooManyMessage('A project', COUNT.todoNodes, 'tasks');

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

interface SubTodo {
  _id?: string;
  text: string;
  completed: boolean;
  completed_at: string | null;
  created_at?: string;
}
interface ChildTodo {
  _id?: string;
  text: string;
  subtodos: SubTodo[];
}
interface Todo extends SubTodo {
  subtodos: SubTodo[];
  children: ChildTodo[];
}

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function optionalId(v: unknown): Result<string | undefined> {
  if (v === undefined || v === null) return { ok: true, value: undefined };
  if (typeof v !== 'string' || v.length === 0 || v.length > MAX_ID || hasForbiddenCharacters(v)) {
    return { ok: false, error: 'todo _id must be a short string' };
  }
  return { ok: true, value: v };
}

/**
 * A task's text, one line: tabs and line breaks become spaces and invisible or
 * direction characters are removed (toSingleLine), rather than refused. The
 * whole list is saved on every change, so one task pasted or imported with a
 * stray tab must not block saving every other task.
 */
function text(v: unknown): Result<string> {
  const line = typeof v === 'string' ? toSingleLine(v) : '';
  if (!line.trim()) {
    return { ok: false, error: `todo text must be a non-empty string of ${TEXT.todoText} characters or fewer` };
  }
  if (line.length > TEXT.todoText) return { ok: false, error: tooLongMessage('Task', TEXT.todoText) };
  return { ok: true, value: line };
}

/** null, or an ISO timestamp within RANGE.year (lib/limits.ts isTimestampInRange). */
function optionalDate(v: unknown): Result<string | null | undefined> {
  if (v === undefined) return { ok: true, value: undefined };
  if (v === null) return { ok: true, value: null };
  if (!isTimestampInRange(v)) return { ok: false, error: 'todo dates must be ISO strings' };
  return { ok: true, value: v };
}

/** Counts every node as it is read, so a tree over COUNT.todoNodes stops early. */
class NodeBudget {
  private used = 0;
  take(n: number): boolean {
    this.used += n;
    return this.used <= COUNT.todoNodes;
  }
}

function list<T>(
  v: unknown,
  max: number,
  tooMany: string,
  budget: NodeBudget,
  each: (item: unknown) => Result<T>,
): Result<T[]> {
  if (v === undefined || v === null) return { ok: true, value: [] };
  if (!Array.isArray(v)) return { ok: false, error: `todo lists hold at most ${max} items` };
  if (v.length > max) return { ok: false, error: tooMany };
  if (!budget.take(v.length)) return { ok: false, error: TOO_MANY_NODES };
  const out: T[] = [];
  for (const item of v) {
    const r = each(item);
    if (!r.ok) return r;
    out.push(r.value);
  }
  return { ok: true, value: out };
}

function subTodo(v: unknown): Result<SubTodo> {
  if (!isObject(v)) return { ok: false, error: 'each todo must be an object' };
  const id = optionalId(v._id);
  if (!id.ok) return id;
  const t = text(v.text);
  if (!t.ok) return t;
  if (v.completed !== undefined && typeof v.completed !== 'boolean') return { ok: false, error: 'todo completed must be true or false' };
  const completedAt = optionalDate(v.completed_at);
  if (!completedAt.ok) return completedAt;
  const createdAt = optionalDate(v.created_at);
  if (!createdAt.ok) return createdAt;
  return {
    ok: true,
    value: {
      ...(id.value ? { _id: id.value } : {}),
      text: t.value,
      completed: v.completed === true,
      completed_at: completedAt.value ?? null,
      ...(createdAt.value ? { created_at: createdAt.value } : {}),
    },
  };
}

function childTodo(v: unknown, budget: NodeBudget): Result<ChildTodo> {
  if (!isObject(v)) return { ok: false, error: 'each todo must be an object' };
  const id = optionalId(v._id);
  if (!id.ok) return id;
  const t = text(v.text);
  if (!t.ok) return t;
  const subs = list(v.subtodos, MAX_NESTED, TOO_MANY_NESTED, budget, subTodo);
  if (!subs.ok) return subs;
  return { ok: true, value: { ...(id.value ? { _id: id.value } : {}), text: t.value, subtodos: subs.value } };
}

function todo(v: unknown, budget: NodeBudget): Result<Todo> {
  const base = subTodo(v);
  if (!base.ok) return base;
  const o = v as Record<string, unknown>;
  const subs = list(o.subtodos, MAX_NESTED, TOO_MANY_NESTED, budget, subTodo);
  if (!subs.ok) return subs;
  const children = list(o.children, MAX_NESTED, TOO_MANY_NESTED, budget, (c) => childTodo(c, budget));
  if (!children.ok) return children;
  return { ok: true, value: { ...base.value, subtodos: subs.value, children: children.value } };
}

/**
 * At most COUNT.todosTopLevel tasks, COUNT.todosNested items in any one nested
 * list, and COUNT.todoNodes items across the whole tree.
 */
export function readTodoList(input: unknown): Result<Todo[]> {
  if (!Array.isArray(input)) return { ok: false, error: 'todos array required' };
  const budget = new NodeBudget();
  return list(input, MAX_TODOS, TOO_MANY_TOP, budget, (t) => todo(t, budget));
}
