// @vitest-environment jsdom
/**
 * The Repo tab's `?file=` entry point (v2.0.10 row 8, C2: "Repo tab at that
 * file"): RepoWorkbench opens a requested file as the active tab beside the
 * README, on mount, and again for each new request while open, keeping the
 * other tabs. The content panes are mocked to show which file is active.
 */
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import type { RenderedSection } from '@/lib/github/conventions';

// jsdom has no scrollIntoView (the tab strip scrolls the active tab into view).
beforeAll(() => {
  Element.prototype.scrollIntoView ??= function scrollIntoView() {};
});

vi.mock('./CodeFileTree', () => ({ CodeFileTree: () => null }));
vi.mock('./CodeFileEditor', () => ({ CodeFileEditor: () => null }));
vi.mock('./FileContentPane', () => ({
  FileContentPane: (props: { path: string }) => {
    const React = require('react');
    return React.createElement('div', { 'data-testid': 'active-file', 'data-path': props.path });
  },
}));
vi.mock('./NewFileModal', () => ({ NewFileModal: () => null }));
vi.mock('./ContactsGrid', () => ({ ContactsGrid: () => null }));
vi.mock('./InteractionsTimeline', () => ({ InteractionsTimeline: () => null }));
vi.mock('./NotesList', () => ({ NotesList: () => null }));

import { RepoWorkbench } from './RepoWorkbench';

const sections = [
  { name: 'overview', render: 'overview', path: 'README.md', files: [] },
  { name: 'code', render: 'file_tree', path: '', files: [{ path: 'docs/a.md', type: 'blob', sha: 'sha-a' }] },
] as unknown as RenderedSection[];

function bench(openRequest?: { path: string; seq: number } | null) {
  return (
    <RepoWorkbench
      project_id="p1"
      owner="acme"
      name="widgets"
      default_branch="main"
      sections={sections}
      canPush={false}
      showNonRenderable={false}
      resolveWikilink={() => ({ kind: 'unresolved' }) as never}
      onStructureChanged={() => {}}
      openRequest={openRequest}
    />
  );
}

const tabKeys = () => screen.getAllByRole('tab').map((t) => t.getAttribute('data-tabkey'));
const activeTab = () => screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.getAttribute('data-tabkey');

afterEach(cleanup);

describe('RepoWorkbench openRequest', () => {
  it('without one, the README opens as before', () => {
    render(bench());
    expect(tabKeys()).toEqual(['file:README.md']);
    expect(screen.getByTestId('active-file').dataset.path).toBe('README.md');
  });

  it('opens the requested file as the active tab beside the README', () => {
    render(bench({ path: 'docs/a.md', seq: 1 }));
    expect(tabKeys()).toEqual(['file:README.md', 'file:docs/a.md']);
    expect(activeTab()).toBe('file:docs/a.md');
    expect(screen.getByTestId('active-file').dataset.path).toBe('docs/a.md');
  });

  it('a new request while open opens that file too, keeping the other tabs', async () => {
    const { rerender } = render(bench({ path: 'docs/a.md', seq: 1 }));
    await act(async () => rerender(bench({ path: 'docs/b.md', seq: 2 })));
    expect(tabKeys()).toEqual(['file:README.md', 'file:docs/a.md', 'file:docs/b.md']);
    expect(activeTab()).toBe('file:docs/b.md');
    // The same request again changes nothing; a repeat of a file (new seq) re-activates it.
    await act(async () => rerender(bench({ path: 'docs/b.md', seq: 2 })));
    expect(tabKeys()).toHaveLength(3);
    await act(async () => rerender(bench({ path: 'docs/a.md', seq: 3 })));
    expect(tabKeys()).toHaveLength(3);
    expect(activeTab()).toBe('file:docs/a.md');
  });
});
