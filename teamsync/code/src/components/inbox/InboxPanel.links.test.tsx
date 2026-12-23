// @vitest-environment jsdom
/**
 * The project Inbox tab and row 8 (v2.0.10): its cards still open an issue in
 * place (`inbox-card`, kept as it was), the open issue is reported so the page
 * URL can carry `?issue=N`, a new `?issue=N` while the tab is open opens that
 * issue (never over unsaved edits), and the list fades back in when the issue
 * view closes. The detail view is mocked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { InboxIssue } from '@/hooks/useInboxIssues';

vi.mock('./InboxItemDetail', () => ({
  default: (props: { issue_number: number; onBack: () => void; onDirtyChange?: (d: boolean) => void }) => {
    const React = require('react');
    return React.createElement(
      'div',
      { 'data-testid': 'issue-view', 'data-issue': props.issue_number },
      React.createElement('button', { onClick: props.onBack }, 'back'),
      React.createElement('button', { onClick: () => props.onDirtyChange?.(true) }, 'edit'),
    );
  },
}));

import InboxPanel from './InboxPanel';

function makeIssue(n: number): InboxIssue {
  return {
    issue_number: n,
    state: 'open',
    title: `Issue ${n}`,
    html_url: `https://github.com/acme/widgets/issues/${n}`,
    id: 1000 + n,
    labels: [],
    assignees: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    closed_at: null,
  } as InboxIssue;
}

const baseProps = {
  project_id: 'p1',
  owner: 'acme',
  name: 'widgets',
  default_branch: 'main',
  current_user_login: 'alice',
  initial: { items: [makeIssue(4), makeIssue(5)], total: 2 },
};

beforeEach(() => {
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      onmessage: ((e: MessageEvent) => void) | null = null;
      postMessage() {}
      close() {}
    },
  );
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ items: [], total: 0 }) }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('InboxPanel and row 8', () => {
  it('its cards carry the inbox-card hook and open the issue in place, reporting it', () => {
    const onSelectedIssueChange = vi.fn();
    render(<InboxPanel {...baseProps} onSelectedIssueChange={onSelectedIssueChange} />);
    const cards = screen.getAllByTestId('inbox-card');
    expect(cards.map((c) => c.dataset.issue)).toEqual(['4', '5']);
    expect(cards[0].tagName).toBe('BUTTON');
    fireEvent.click(cards[1]);
    expect(screen.getByTestId('issue-view').dataset.issue).toBe('5');
    expect(onSelectedIssueChange).toHaveBeenLastCalledWith(5);
  });

  it('going back reports the list, which fades back in (not on its first draw)', () => {
    const onSelectedIssueChange = vi.fn();
    const { container } = render(<InboxPanel {...baseProps} initialSelectedIssue={4} onSelectedIssueChange={onSelectedIssueChange} />);
    expect(screen.getByTestId('issue-view').dataset.issue).toBe('4');
    fireEvent.click(screen.getByText('back'));
    expect(onSelectedIssueChange).toHaveBeenLastCalledWith(null);
    expect(container.querySelector('[aria-busy]')?.className).toContain('view-fade');
  });

  it('the list’s first draw doesn’t fade', () => {
    const { container } = render(<InboxPanel {...baseProps} />);
    expect(container.querySelector('[aria-busy]')?.className ?? '').not.toContain('view-fade');
  });

  it('a new ?issue=N while open opens that issue', async () => {
    const { rerender } = render(<InboxPanel {...baseProps} initialSelectedIssue={4} />);
    await act(async () => rerender(<InboxPanel {...baseProps} initialSelectedIssue={5} />));
    expect(screen.getByTestId('issue-view').dataset.issue).toBe('5');
  });

  it('…but never over unsaved edits', async () => {
    const { rerender } = render(<InboxPanel {...baseProps} initialSelectedIssue={4} />);
    fireEvent.click(screen.getByText('edit'));
    await act(async () => rerender(<InboxPanel {...baseProps} initialSelectedIssue={5} />));
    expect(screen.getByTestId('issue-view').dataset.issue).toBe('4');
  });
});
