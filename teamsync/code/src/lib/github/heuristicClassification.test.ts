import { describe, it, expect } from 'vitest';
import { heuristicClassification } from './heuristicClassification';

/**
 * Unit tests for heuristicClassification — Phase 16 CONTEXT D-13.
 */
describe('heuristicClassification', () => {
  it("detects coding markers (src/) → 'coding'", () => {
    expect(
      heuristicClassification({
        tree_entries: [
          { path: 'src', type: 'tree' },
          { path: 'README.md', type: 'blob' },
        ],
      }),
    ).toBe('coding');
  });

  it("detects package.json → 'coding'", () => {
    expect(
      heuristicClassification({
        tree_entries: [{ path: 'package.json', type: 'blob' }],
      }),
    ).toBe('coding');
  });

  it("detects pyproject.toml → 'coding'", () => {
    expect(
      heuristicClassification({
        tree_entries: [{ path: 'pyproject.toml', type: 'blob' }],
      }),
    ).toBe('coding');
  });

  it("detects Cargo.toml (case-insensitive) → 'coding'", () => {
    expect(
      heuristicClassification({
        tree_entries: [{ path: 'Cargo.toml', type: 'blob' }],
      }),
    ).toBe('coding');
  });

  it("detects outreach markers (contacts/) → 'outreach'", () => {
    expect(
      heuristicClassification({
        tree_entries: [
          { path: 'contacts', type: 'tree' },
          { path: 'README.md', type: 'blob' },
        ],
      }),
    ).toBe('outreach');
  });

  it("detects interactions/ → 'outreach'", () => {
    expect(
      heuristicClassification({
        tree_entries: [{ path: 'interactions', type: 'tree' }],
      }),
    ).toBe('outreach');
  });

  it("outreach takes precedence when both classes present (D-13)", () => {
    expect(
      heuristicClassification({
        tree_entries: [
          { path: 'src', type: 'tree' },
          { path: 'contacts', type: 'tree' },
          { path: 'package.json', type: 'blob' },
        ],
      }),
    ).toBe('outreach');
  });

  it("empty tree → default 'coding'", () => {
    expect(heuristicClassification({ tree_entries: [] })).toBe('coding');
  });

  it("repo with only README → default 'coding'", () => {
    expect(
      heuristicClassification({
        tree_entries: [{ path: 'README.md', type: 'blob' }],
      }),
    ).toBe('coding');
  });

  it("repo with only license/.gitignore → default 'coding'", () => {
    expect(
      heuristicClassification({
        tree_entries: [
          { path: 'LICENSE', type: 'blob' },
          { path: '.gitignore', type: 'blob' },
        ],
      }),
    ).toBe('coding');
  });
});
