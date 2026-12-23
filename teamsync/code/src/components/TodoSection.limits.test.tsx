// @vitest-environment jsdom
/**
 * TodoSection's input limits (v2.0.9 input bounds, fields #36–#46):
 *   - every task text field, in every mode, stops at TEXT.todoText (maxLength);
 *   - the .md import takes `.md,text/markdown`, refuses a file over
 *     BYTES.todoImportFile before reading it, and clips imported texts;
 *   - an add or an import past the count limits (COUNT.todosTopLevel,
 *     COUNT.todosNested, COUNT.todoNodes) is refused with the too-many message.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import TodoSection, { buildImportedTodos, clipTodoText, todoLimitMessage, TODO_IMPORT_TOO_LARGE } from './TodoSection';
import { BYTES, COUNT, TEXT, tooManyMessage } from '@/lib/limits';
import type { TodoItem, SubTodoItem, ChildTodoItem } from '@/types/project';

// Some jsdom builds ship a `crypto` without `randomUUID`; makeId() relies on it.
{
  const c = (globalThis as unknown as { crypto?: { randomUUID?: () => string } }).crypto;
  if (!c) {
    (globalThis as unknown as { crypto: { randomUUID: () => string } }).crypto = {
      randomUUID: () => 'id-' + Math.random().toString(36).slice(2),
    };
  } else if (typeof c.randomUUID !== 'function') {
    c.randomUUID = () => 'id-' + Math.random().toString(36).slice(2);
  }
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const CREATED = '2026-01-01T00:00:00.000Z';

function sub(id: string, text = `Sub ${id}`): SubTodoItem {
  return { _id: id, text, completed: false, completed_at: null, created_at: CREATED };
}

function todo(id: string, overrides: Partial<TodoItem> = {}): TodoItem {
  return { _id: id, text: `Task ${id}`, completed: false, completed_at: null, created_at: CREATED, subtodos: [], children: [], ...overrides };
}

function child(id: string, subtodos: SubTodoItem[]): ChildTodoItem {
  return { _id: id, text: `Section ${id}`, subtodos };
}

/** Every text field on screen (all but the hidden file input). */
function textInputs(container: HTMLElement): HTMLInputElement[] {
  return [...container.querySelectorAll<HTMLInputElement>('input:not([type="file"])')];
}

function expectAllBounded(container: HTMLElement) {
  const inputs = textInputs(container);
  expect(inputs.length).toBeGreaterThan(0);
  for (const input of inputs) expect(input.maxLength).toBe(TEXT.todoText);
}

describe('task text fields stop at TEXT.todoText', () => {
  // A heading-format task (A, with a subtask), a structured task (B, with a
  // child section holding a subtask) and a leaf task (C): every kind of row.
  const tree = [
    todo('a', { subtodos: [sub('a1')] }),
    todo('b', { children: [child('b1', [sub('b11')])] }),
    todo('c'),
  ];

  function renderExpanded() {
    const view = render(<TodoSection projectId="p1" initialTodos={tree} onShowToast={vi.fn()} />);
    // Expand every collapsed group (child groups appear once their parent opens).
    for (let i = 0; i < 5; i++) {
      const toExpand = screen.queryAllByRole('button', { name: 'Expand' }).filter((b) => b.tabIndex !== -1);
      if (toExpand.length === 0) break;
      toExpand.forEach((b) => fireEvent.click(b));
    }
    return view;
  }

  it('the always-shown rows: "Add new Task Header…" (#36), the bottom "Add new Task…" (#45) and "Add new Subtask…" (#41)', () => {
    const { container } = renderExpanded();
    expect((screen.getByPlaceholderText('Add new Task Header…') as HTMLInputElement).maxLength).toBe(TEXT.todoText);
    expect(screen.getAllByPlaceholderText('Add new Task…').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByPlaceholderText('Add new Subtask…').length).toBeGreaterThanOrEqual(1);
    expectAllBounded(container);
  });

  it('every inline rename: task (#37), child section (#38), subtask in a section (#39), subtask (#42)', () => {
    const { container } = renderExpanded();
    const renames = screen.getAllByRole('button', { name: 'Rename' });
    // a, a1, b, b1, b11, c
    expect(renames.length).toBe(6);
    for (let i = 0; i < renames.length; i++) {
      fireEvent.click(screen.getAllByRole('button', { name: 'Rename' })[i]);
      const editing = document.activeElement as HTMLInputElement;
      expect(editing.tagName).toBe('INPUT');
      expect(editing.maxLength).toBe(TEXT.todoText);
      expectAllBounded(container);
      fireEvent.keyDown(editing, { key: 'Escape' });
    }
  });

  it('every "+" row: add to a task (#44), add to a child section (#40), first step of a promotion (#43)', () => {
    const { container } = renderExpanded();
    const addSteps = screen.getAllByRole('button', { name: 'Add step' });
    expect(addSteps.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < addSteps.length; i++) {
      fireEvent.click(screen.getAllByRole('button', { name: 'Add step' })[i]);
      const adding = document.activeElement as HTMLInputElement;
      expect(adding.tagName).toBe('INPUT');
      expect(adding.maxLength).toBe(TEXT.todoText);
      expectAllBounded(container);
      fireEvent.keyDown(adding, { key: 'Escape' });
    }
  });
});

describe('import from .md (#46)', () => {
  function fileOf(text: string, size: number): File {
    const file = new File([text], 'tasks.md', { type: 'text/markdown' });
    Object.defineProperty(file, 'size', { value: size });
    Object.defineProperty(file, 'text', { value: vi.fn(() => Promise.resolve(text)) });
    return file;
  }

  function fileInput(container: HTMLElement): HTMLInputElement {
    return container.querySelector('input[type="file"]') as HTMLInputElement;
  }

  it('offers .md files only', () => {
    const { container } = render(<TodoSection projectId="p1" initialTodos={[]} />);
    expect(fileInput(container).accept).toBe('.md,text/markdown');
  });

  it('a file over BYTES.todoImportFile is not read, and the import message shows', async () => {
    const onTodosChange = vi.fn();
    const { container } = render(<TodoSection projectId="p1" initialTodos={[]} onTodosChange={onTodosChange} />);
    const file = fileOf('- One', BYTES.todoImportFile + 1);
    fireEvent.change(fileInput(container), { target: { files: [file] } });
    expect(TODO_IMPORT_TOO_LARGE).toBe(`Choose a .md file under ${BYTES.todoImportFile / 1_000} KB.`);
    expect(TODO_IMPORT_TOO_LARGE).toBe('Choose a .md file under 256 KB.');
    expect(await screen.findByText(TODO_IMPORT_TOO_LARGE)).toBeTruthy();
    expect(file.text).not.toHaveBeenCalled();
    expect(onTodosChange).not.toHaveBeenCalled();
  });

  it('a file of exactly BYTES.todoImportFile is read and imported', async () => {
    const onTodosChange = vi.fn();
    const { container } = render(<TodoSection projectId="p1" initialTodos={[]} onTodosChange={onTodosChange} />);
    fireEvent.change(fileInput(container), { target: { files: [fileOf('- [ ] One\n- [ ] Two', BYTES.todoImportFile)] } });
    await waitFor(() => expect(onTodosChange).toHaveBeenCalled());
    const imported = onTodosChange.mock.calls.at(-1)?.[0] as TodoItem[];
    expect(imported.map((t) => t.text)).toEqual(['One', 'Two']);
  });

  it('an import past COUNT.todosTopLevel is refused with the too-many message, and nothing changes', async () => {
    const onTodosChange = vi.fn();
    const { container } = render(<TodoSection projectId="p1" initialTodos={[]} onTodosChange={onTodosChange} />);
    const md = Array.from({ length: COUNT.todosTopLevel + 1 }, (_, i) => `- [ ] Task ${i}`).join('\n');
    fireEvent.change(fileInput(container), { target: { files: [fileOf(md, md.length)] } });
    expect(await screen.findByText(tooManyMessage('A project', COUNT.todosTopLevel, 'task headers'))).toBeTruthy();
    expect(onTodosChange).not.toHaveBeenCalled();
  });

  it('imported texts longer than TEXT.todoText are clipped to it', () => {
    const long = 'x'.repeat(TEXT.todoText + 50);
    const todos = buildImportedTodos([
      { text: long, subtodos: [long], children: [{ text: long, subtodos: [long] }] },
    ]);
    expect(todos[0].text).toHaveLength(TEXT.todoText);
    expect(todos[0].subtodos[0].text).toHaveLength(TEXT.todoText);
    expect(todos[0].children?.[0].text).toHaveLength(TEXT.todoText);
    expect(todos[0].children?.[0].subtodos[0].text).toHaveLength(TEXT.todoText);
  });

  it('clipping never splits an emoji (a surrogate pair)', () => {
    const text = 'x'.repeat(TEXT.todoText - 1) + '😀' + 'tail';
    const clipped = clipTodoText(text);
    expect(clipped).toBe('x'.repeat(TEXT.todoText - 1));
    expect(clipTodoText('short')).toBe('short');
  });
});

describe('count limits', () => {
  const many = (n: number, prefix = 't') => Array.from({ length: n }, (_, i) => todo(`${prefix}${i}`));
  const subs = (n: number) => Array.from({ length: n }, (_, i) => sub(`s${i}`));

  it('todoLimitMessage: top-level, nested and total limits', () => {
    expect(todoLimitMessage([], many(COUNT.todosTopLevel))).toBeNull();
    expect(todoLimitMessage([], many(COUNT.todosTopLevel + 1))).toBe(tooManyMessage('A project', COUNT.todosTopLevel, 'task headers'));
    expect(todoLimitMessage([], [todo('a', { subtodos: subs(COUNT.todosNested) })])).toBeNull();
    expect(todoLimitMessage([], [todo('a', { subtodos: subs(COUNT.todosNested + 1) })])).toBe(tooManyMessage('A task', COUNT.todosNested, 'subtasks'));
    expect(todoLimitMessage([], [todo('a', { children: [child('c', subs(COUNT.todosNested + 1))] })])).toBe(tooManyMessage('A task', COUNT.todosNested, 'subtasks'));
    // 20 headers × (1 + 99 subtasks) = 2,000 items in all; one more is past the total.
    const full = many(20).map((t) => ({ ...t, subtodos: subs(99) }));
    expect(todoLimitMessage([], full)).toBeNull();
    expect(todoLimitMessage(full, [...full, todo('extra')])).toBe(tooManyMessage('A project', COUNT.todoNodes, 'tasks'));
  });

  it('todoLimitMessage: a list already past a limit can still change without growing that count', () => {
    const over = many(COUNT.todosTopLevel + 5);
    expect(todoLimitMessage(over, over.slice(1))).toBeNull();
    expect(todoLimitMessage(over, over.map((t, i) => (i === 0 ? { ...t, text: 'renamed' } : t)))).toBeNull();
  });

  it('"Add new Task Header…" past COUNT.todosTopLevel is refused: message shown, nothing added, the text kept', () => {
    const onTodosChange = vi.fn();
    render(<TodoSection projectId="p1" initialTodos={many(COUNT.todosTopLevel)} onTodosChange={onTodosChange} />);
    const input = screen.getByPlaceholderText('Add new Task Header…') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'One more' } });
    fireEvent.submit(input.closest('form')!);
    expect(screen.getByText(tooManyMessage('A project', COUNT.todosTopLevel, 'task headers'))).toBeTruthy();
    expect(onTodosChange).not.toHaveBeenCalled();
    expect(input.value).toBe('One more');
  });

  it('adding a subtask past COUNT.todosNested is refused the same way', () => {
    const onTodosChange = vi.fn();
    render(<TodoSection projectId="p1" initialTodos={[todo('a', { subtodos: subs(COUNT.todosNested) })]} onTodosChange={onTodosChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Expand' }));
    const bottom = screen.getByPlaceholderText('Add new Task…') as HTMLInputElement;
    fireEvent.change(bottom, { target: { value: 'One more' } });
    fireEvent.submit(bottom.closest('form')!);
    expect(screen.getByText(tooManyMessage('A task', COUNT.todosNested, 'subtasks'))).toBeTruthy();
    expect(onTodosChange).not.toHaveBeenCalled();
    expect(bottom.value).toBe('One more');
  });

  it('an add within the limits still works', () => {
    const onTodosChange = vi.fn();
    render(<TodoSection projectId="p1" initialTodos={[]} onTodosChange={onTodosChange} />);
    const input = screen.getByPlaceholderText('Add new Task Header…') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'First' } });
    fireEvent.submit(input.closest('form')!);
    expect((onTodosChange.mock.calls.at(-1)?.[0] as TodoItem[]).map((t) => t.text)).toEqual(['First']);
    expect(input.value).toBe('');
  });
});
