// @vitest-environment jsdom
/**
 * The issue view's links (v2.0.10 row 8, C2):
 *   - `issue-view` (the release check's hook) fades in over 150 ms;
 *   - "Open on GitHub ↗" opens the issue on GitHub in a new tab, and is hidden
 *     in the demo copy;
 *   - a context file or backlink the repo holds opens the Repo tab at that
 *     file, in this tab, through the unsaved-edit guard; one it doesn't hold
 *     opens GitHub in a new tab, or, in the demo copy, is plain text that
 *     shows the approved file toast. `context-file` + `data-path` are hooks.
 * Whether the repo holds a file is the lazy check's answer from the repo's
 * file list (one request per project).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react';
import InboxItemDetail from './InboxItemDetail';
import type { InboxIssue } from '@/hooks/useInboxIssues';
import { resetLinkChecksForTests } from '@/components/links/link-checks';
import { DEMO_TOAST_EVENT } from '@/components/demo/demo-client';
import { DEMO_FILE_LINK_TOAST } from '@/lib/demo';

vi.mock('@uiw/react-codemirror', () => {
  const React = require('react');
  function MockCM(props: { value: string; onChange?: (v: string) => void }) {
    return React.createElement('textarea', {
      'data-testid': 'mock-codemirror',
      value: props.value,
      onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => props.onChange?.(e.target.value),
    });
  }
  const { Annotation } = require('@codemirror/state');
  return { default: MockCM, ExternalChange: Annotation.define() };
});
vi.mock('@/hooks/useWikilinkResolver', () => ({
  useWikilinkResolver: () => ({
    resolve: (target: string) => ({ kind: 'resolved' as const, path: `${target}.md` }),
    prewarm: vi.fn().mockResolvedValue(undefined),
    ready: true,
  }),
}));
vi.mock('@/components/wikilink/DisambiguationPicker', () => ({ default: () => null }));

const PROJECT = '0123456789abcdef01234567';

function makeIssue(overrides: Partial<InboxIssue> = {}): InboxIssue {
  return {
    issue_number: 7,
    state: 'open',
    title: 'Issue 7',
    html_url: 'https://github.com/acme/widgets/issues/7',
    id: 1007,
    labels: [],
    assignees: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    closed_at: null,
    body: 'hello',
    frontmatter: { context_files: ['docs/held.md', 'docs/gone.md'] },
    ...overrides,
  } as InboxIssue;
}

function routeFetch(paths: string[]) {
  return vi.fn((url: string) => {
    const s = String(url);
    if (s.includes('/sub-issues')) return Promise.resolve({ ok: true, json: async () => ({ items: [] }) });
    if (s.includes('/repo/paths')) return Promise.resolve({ ok: true, json: async () => ({ paths }) });
    if (s.includes('/wikilinks/backlinks')) {
      return Promise.resolve({ ok: true, json: async () => ({ backlinks: [], source_sha: 'x' }) });
    }
    return Promise.resolve({ ok: true, json: async () => ({ issue: makeIssue() }) });
  });
}

const baseProps = {
  project_id: PROJECT,
  owner: 'acme',
  name: 'widgets',
  default_branch: 'main',
  issue_number: 7,
  onBack: () => {},
  onChanged: () => {},
};

let toasts: string[] = [];
const onToast = (e: Event) => toasts.push((e as CustomEvent<string>).detail);
let openSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  toasts = [];
  // The paint and idle waits run straight away here.
  resetLinkChecksForTests({ afterPaint: (f) => setTimeout(f, 0), whenIdle: (f) => setTimeout(f, 0) });
  vi.stubGlobal('fetch', routeFetch(['docs/held.md']));
  openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
  window.addEventListener(DEMO_TOAST_EVENT, onToast);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.removeEventListener(DEMO_TOAST_EVENT, onToast);
  delete document.documentElement.dataset.demo;
  resetLinkChecksForTests();
});

async function loaded() {
  await waitFor(() => expect(screen.getByTestId('issue-view').dataset.state).toBe('ready'));
  await waitFor(() => expect(screen.getByText('docs/held.md').dataset.link).toBe('teamsync'));
}

describe('the issue view (row 8)', () => {
  it('carries the issue-view hook and fades in', async () => {
    render(<InboxItemDetail {...baseProps} />);
    const loading = screen.getByTestId('issue-view');
    expect(loading.dataset.state).toBe('loading');
    expect(loading.className).toContain('view-fade');
    await loaded();
    const view = screen.getByTestId('issue-view');
    expect(view.dataset.issue).toBe('7');
    expect(view.className).toContain('view-fade');
  });

  it('“Open on GitHub ↗” opens the issue on GitHub in a new tab', async () => {
    render(<InboxItemDetail {...baseProps} />);
    await loaded();
    const link = screen.getByText('Open on GitHub ↗');
    expect(link.getAttribute('href')).toBe('https://github.com/acme/widgets/issues/7');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('“Open on GitHub ↗” is hidden in the demo copy', async () => {
    document.documentElement.dataset.demo = '1';
    const { container } = render(<InboxItemDetail {...baseProps} />);
    await loaded();
    expect(screen.queryByText('Open on GitHub ↗')).toBeNull();
    expect([...container.querySelectorAll('a[href*="github.com"]')]).toEqual([]);
  });
});

describe('context files', () => {
  it('a file the repo holds opens the Repo tab at that file, in place', async () => {
    const onOpenRepoFile = vi.fn();
    render(<InboxItemDetail {...baseProps} onOpenRepoFile={onOpenRepoFile} />);
    await loaded();
    const held = screen.getByText('docs/held.md');
    expect(held.dataset.testid).toBe('context-file');
    expect(held.dataset.path).toBe('docs/held.md');
    await act(async () => {
      fireEvent.click(held);
    });
    expect(onOpenRepoFile).toHaveBeenCalledWith('docs/held.md');
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('…through the unsaved-edit guard: nothing opens until the draft is discarded', async () => {
    const onOpenRepoFile = vi.fn();
    render(<InboxItemDetail {...baseProps} onOpenRepoFile={onOpenRepoFile} />);
    await loaded();
    fireEvent.change(screen.getByTestId('mock-codemirror'), { target: { value: 'edited' } });
    await act(async () => {
      fireEvent.click(screen.getByText('docs/held.md'));
    });
    expect(onOpenRepoFile).not.toHaveBeenCalled();
    expect(screen.getByText(/unsaved changes to this issue/i)).toBeTruthy();
    const discard = screen.getAllByRole('button', { name: 'Discard' });
    fireEvent.click(discard[discard.length - 1]);
    expect(onOpenRepoFile).toHaveBeenCalledWith('docs/held.md');
  });

  it('a file the repo doesn’t hold opens GitHub in a new tab (the fallback)', async () => {
    render(<InboxItemDetail {...baseProps} onOpenRepoFile={vi.fn()} />);
    await loaded();
    const gone = screen.getByText('docs/gone.md');
    expect(gone.dataset.link).toBe('github');
    await act(async () => {
      fireEvent.click(gone);
    });
    expect(openSpy).toHaveBeenCalledWith(
      'https://github.com/acme/widgets/blob/main/docs/gone.md',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('in the demo copy, a file the repo doesn’t hold is plain text with the file toast, and GitHub is never opened', async () => {
    document.documentElement.dataset.demo = '1';
    const onOpenRepoFile = vi.fn();
    render(<InboxItemDetail {...baseProps} onOpenRepoFile={onOpenRepoFile} />);
    await loaded();
    const gone = screen.getByText('docs/gone.md');
    expect(gone.tagName).toBe('SPAN');
    expect(gone.dataset.link).toBe('demo-text');
    expect(gone.dataset.testid).toBe('context-file');
    expect(gone.dataset.path).toBe('docs/gone.md');
    fireEvent.click(gone);
    expect(toasts).toEqual([DEMO_FILE_LINK_TOAST]);
    expect(openSpy).not.toHaveBeenCalled();
    // The file it holds still opens in TeamSync.
    await act(async () => {
      fireEvent.click(screen.getByText('docs/held.md'));
    });
    expect(onOpenRepoFile).toHaveBeenCalledWith('docs/held.md');
  });

  it('reads the repo’s file list once, for the autocomplete and the links alike', async () => {
    render(<InboxItemDetail {...baseProps} />);
    await loaded();
    const calls = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.filter((c) => String(c[0]).includes('/repo/paths'));
    expect(calls).toHaveLength(1);
  });
});
