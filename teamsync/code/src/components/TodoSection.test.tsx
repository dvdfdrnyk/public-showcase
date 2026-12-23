// @vitest-environment jsdom
/**
 * Tests for TodoSection.tsx (v2.0.7 refinement — todo
 * `2026-03-21-fix-todosection-inconsistencies-ownership-checks-and-import-format`).
 *
 * Covers the two bugs fixed in that change:
 *   1. Ownership gate — structural mutations on a task claimed by ANOTHER user
 *      are blocked and surface a toast. `findBlockingClaimer` is unit-tested
 *      directly; the end-to-end gate (block + toast, no mutation) is exercised by
 *      rendering the component and driving an "Add step" edit.
 *   2. Import format — two-level markdown (`## Heading` + `- items`) lands as
 *      HEADING format (flat `subtodos[]`), and only genuine three-level nesting
 *      (`### Sub` + `- items`) becomes STRUCTURED (`children[]`). Tested through
 *      the pure `buildImportedTodos` mapping fed by the real `parseTodoMarkdown`.
 *
 * Mirrors the jsdom + @testing-library/react pattern from ClassificationPicker.test.tsx.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import TodoSection, { findBlockingClaimer, buildImportedTodos } from './TodoSection';
import { parseTodoMarkdown } from '@/lib/parseTodoMarkdown';
import type { ClaimContext } from './MarkdownRenderer';
import type { TodoItem } from '@/types/project';

// Some jsdom builds ship a `crypto` without `randomUUID`; makeId() relies on it.
// Polyfill defensively so the import + positive-control tests don't depend on env.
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

function leafTodo(overrides: Partial<TodoItem> = {}): TodoItem {
  return {
    _id: 't1',
    text: 'Design homepage',
    completed: false,
    completed_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
    subtodos: [],
    children: [],
    ...overrides,
  };
}

function makeClaimContext(claimerIds: string[]): ClaimContext {
  return {
    currentUserId: 'alice',
    accounts: [
      { _id: 'alice', name: 'Alice' },
      { _id: 'bob', name: 'Bob' },
    ],
    claims: claimerIds.length ? [{ heading: 't1', account_ids: claimerIds }] : [],
    onClaim: vi.fn(),
    onUnclaim: vi.fn(),
    onClaimSingle: vi.fn(),
  };
}

// ─── Bug 1: ownership-gate predicate ─────────────────────────────────────────

describe('findBlockingClaimer', () => {
  it('returns null when there is no claim context', () => {
    expect(findBlockingClaimer(undefined, 't1')).toBeNull();
  });

  it('returns null for an unclaimed task', () => {
    expect(findBlockingClaimer(makeClaimContext([]), 't1')).toBeNull();
  });

  it('returns null when the current user is the (sole) claimer', () => {
    expect(findBlockingClaimer(makeClaimContext(['alice']), 't1')).toBeNull();
  });

  it('returns null when the current user is among multiple claimers', () => {
    expect(findBlockingClaimer(makeClaimContext(['bob', 'alice']), 't1')).toBeNull();
  });

  it('returns the foreign claimer when claimed only by another user', () => {
    const blocker = findBlockingClaimer(makeClaimContext(['bob']), 't1');
    expect(blocker).not.toBeNull();
    expect(blocker?.name).toBe('Bob');
  });
});

// ─── Bug 1: end-to-end gate on a structural edit ─────────────────────────────

describe('TodoSection — ownership gate on structural edits', () => {
  function openAddStepAndSubmit() {
    // "Add step" opens the inline "Add new Task…" input; typing + Enter calls handleAddSub.
    fireEvent.click(screen.getByLabelText('Add step'));
    // Two placeholders start with "Add new Task": the inline add-step input (inside
    // the card, first in DOM order) and the always-present "Add new Task Header…"
    // footer input. Pick the inline one by order — avoids ellipsis-glyph matching.
    const input = screen.getAllByPlaceholderText(/Add new Task/)[0];
    fireEvent.change(input, { target: { value: 'New step' } });
    fireEvent.keyDown(input, { key: 'Enter' });
  }

  it('blocks an add-step on a foreign-claimed task and emits a toast', () => {
    const onShowToast = vi.fn();
    const onTodosChange = vi.fn();
    render(
      <TodoSection
        projectId="p1"
        initialTodos={[leafTodo()]}
        claimContext={makeClaimContext(['bob'])}
        onShowToast={onShowToast}
        onTodosChange={onTodosChange}
      />,
    );

    openAddStepAndSubmit();

    expect(onShowToast).toHaveBeenCalledWith(expect.stringContaining('claimed by Bob'));
    // Mutation must NOT have run.
    expect(onTodosChange).not.toHaveBeenCalled();
  });

  it('allows an add-step on a task the current user has claimed', () => {
    const onShowToast = vi.fn();
    const onTodosChange = vi.fn();
    render(
      <TodoSection
        projectId="p1"
        initialTodos={[leafTodo()]}
        claimContext={makeClaimContext(['alice'])}
        onShowToast={onShowToast}
        onTodosChange={onTodosChange}
      />,
    );

    openAddStepAndSubmit();

    // Mutation ran with the new subtask; no claim-block toast.
    expect(onTodosChange).toHaveBeenCalled();
    const lastArg = onTodosChange.mock.calls.at(-1)?.[0] as TodoItem[];
    expect(lastArg[0].subtodos.map((s) => s.text)).toContain('New step');
    expect(onShowToast).not.toHaveBeenCalledWith(expect.stringContaining('claimed by'));
  });

  it('allows an add-step on an unclaimed task', () => {
    const onTodosChange = vi.fn();
    render(
      <TodoSection
        projectId="p1"
        initialTodos={[leafTodo()]}
        claimContext={makeClaimContext([])}
        onShowToast={vi.fn()}
        onTodosChange={onTodosChange}
      />,
    );

    openAddStepAndSubmit();

    expect(onTodosChange).toHaveBeenCalled();
  });
});

// ─── Bug 2: import format (two-level → Heading, three-level → Structured) ─────

describe('buildImportedTodos — markdown import format', () => {
  it('maps two-level markdown (## Heading + - items) to HEADING format', () => {
    const md = ['## Setup', '- [ ] Install deps', '- [ ] Configure env'].join('\n');
    const todos = buildImportedTodos(parseTodoMarkdown(md));

    expect(todos).toHaveLength(1);
    expect(todos[0].text).toBe('Setup');
    // Heading format: flat subtodos, NO structured children.
    expect(todos[0].subtodos.map((s) => s.text)).toEqual(['Install deps', 'Configure env']);
    expect(todos[0].children).toEqual([]);
  });

  it('maps genuine three-level markdown (### Sub + - items) to STRUCTURED format', () => {
    const md = [
      '## Backend',
      '### Database',
      '- [ ] Create schema',
      '- [ ] Seed data',
    ].join('\n');
    const todos = buildImportedTodos(parseTodoMarkdown(md));

    expect(todos).toHaveLength(1);
    expect(todos[0].text).toBe('Backend');
    // Structured format: no flat subtodos on the group; a child group carries them.
    expect(todos[0].subtodos).toEqual([]);
    expect(todos[0].children).toHaveLength(1);
    expect(todos[0].children?.[0].text).toBe('Database');
    expect(todos[0].children?.[0].subtodos.map((s) => s.text)).toEqual([
      'Create schema',
      'Seed data',
    ]);
  });

  it('flattens a childless sub-heading rather than over-structuring', () => {
    // A child with no Level-3 subtasks of its own is a flat task, not a group.
    const todos = buildImportedTodos([
      { text: 'Group', subtodos: ['flat one'], children: [{ text: 'Bare sub', subtodos: [] }] },
    ]);

    expect(todos[0].children).toEqual([]);
    expect(todos[0].subtodos.map((s) => s.text)).toEqual(['flat one', 'Bare sub']);
  });
});
