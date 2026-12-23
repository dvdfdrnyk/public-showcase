import { describe, it, expect } from 'vitest';
import { computeTodoCompletion } from './completion';

/**
 * Pins the shared leaf-only completion metric — the SINGLE source of truth now
 * imported by both the project detail header (E-09) and the project cards
 * (E-14). The detail component's former private copy was removed in the E-14
 * lean-payload/de-dup follow-up, so these cases are the metric's only home.
 */
describe('computeTodoCompletion (shared E-09/E-14 metric)', () => {
  it('returns total 0 for empty / undefined todos', () => {
    expect(computeTodoCompletion([])).toEqual({ completed: 0, total: 0, percent: 0 });
    expect(computeTodoCompletion(undefined)).toEqual({ completed: 0, total: 0, percent: 0 });
  });

  it('counts leaf tasks + subtodos only — section headers (todos with subtodos/children) are NOT counted', () => {
    const todos = [
      // leaf top-level task (no subtodos/children) → counts as one task
      { completed: true, subtodos: [], children: [] },
      // section header (has subtodos) → NOT counted itself; its subtodos are the tasks
      { completed: false, subtodos: [{ completed: true }, { completed: false }, { completed: false }], children: [] },
      // child-group header → NOT counted; the grandchild subtodo is the task
      { completed: false, subtodos: [], children: [{ subtodos: [{ completed: true }] }] },
    ];
    // leaf(✓) + s1(✓) + s2(✗) + s3(✗) + childSub(✓) = 5 total, 3 done
    const r = computeTodoCompletion(todos);
    expect(r.total).toBe(5);
    expect(r.completed).toBe(3);
    expect(r.percent).toBe(60);
  });

  it('a fully-completed section reaches 100% (the uncheckable header must not inflate the denominator)', () => {
    const todos = [
      { completed: false, subtodos: [{ completed: true }, { completed: true }, { completed: true }], children: [] },
    ];
    expect(computeTodoCompletion(todos)).toEqual({ completed: 3, total: 3, percent: 100 });
  });

  it('rounds the percent (2 of 3 → 67%)', () => {
    const todos = [
      { completed: true, subtodos: [], children: [] },
      { completed: false, subtodos: [{ completed: true }, { completed: false }], children: [] },
    ];
    // leaf(✓) + s1(✓) + s2(✗) = 3 total, 2 done → 66.67 → 67
    expect(computeTodoCompletion(todos)).toEqual({ completed: 2, total: 3, percent: 67 });
  });
});
