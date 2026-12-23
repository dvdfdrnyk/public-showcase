// @vitest-environment jsdom
/**
 * Tests for the inbox UI (Phase 17 PC-03, Plan 17-05).
 *
 * Task 1 cases (InboxPanel skeleton + TabBar + list + hooks):
 *   1. renders empty state ("No open issues").
 *   2. renders 3 items from the initial prop.
 *   3. switching to CLOSED tab fetches /api/.../inbox?state=closed.
 *   4. NEW ISSUE button opens the create modal.
 *
 * Task 2 cases (CreateIssueForm / InboxItemDetail / EstimatePicker /
 * RollupBadge):
 *   A. CreateIssueForm POST happy path → onCreated fired, modal closes.
 *   B. InboxItemDetail mounts CodeMirror ([data-codemirror-editor] present).
 *   C. EstimatePicker point→range toggle emits { low, high, unit }.
 *   D. EstimatePicker unit dropdown has exactly hours/days/weeks/months.
 *   E. Close-issue flow pre-fills actual_time with time_since_creation.
 *   F. RollupBadge state="auto" → "AUTO-SUMMED".
 *   G. RollupBadge state="manual" + stale → "MANUALLY PINNED" + reset button.
 *
 * @uiw/react-codemirror is mocked with a controlled <textarea> (jsdom can't
 * render the real canvas) mirroring the value + onChange contract.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import InboxPanel from './InboxPanel';
import { accentFor } from '@/components/ui/SurfaceCard';
import CreateIssueForm from './CreateIssueForm';
import InboxItemDetail from './InboxItemDetail';
import EstimatePicker from './EstimatePicker';
import RollupBadge from './RollupBadge';
import type { InboxIssue } from '@/hooks/useInboxIssues';
import type { EstimateValue } from '@/lib/inbox/rollup';

// Mock CodeMirror BEFORE the components that import it are exercised.
vi.mock('@uiw/react-codemirror', () => {
  const React = require('react');
  function MockCM(props: {
    value: string;
    onChange?: (v: string) => void;
  }) {
    return React.createElement('textarea', {
      'data-testid': 'mock-codemirror',
      value: props.value,
      onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) =>
        props.onChange?.(e.target.value),
    });
  }
  return { default: MockCM };
});

function makeIssue(
  n: number,
  overrides: Partial<InboxIssue> & { due_date?: string } = {},
): InboxIssue {
  return {
    issue_number: n,
    state: 'open',
    title: `Issue ${n}`,
    html_url: `https://github.com/o/r/issues/${n}`,
    id: 1000 + n,
    labels: [],
    assignees: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    closed_at: null,
    ...overrides,
  };
}

const baseProps = {
  project_id: 'p1',
  owner: 'acme',
  name: 'widgets',
  default_branch: 'main',
  current_user_login: 'alice',
};

function stubBroadcastChannel() {
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      onmessage: ((e: MessageEvent) => void) | null = null;
      postMessage() {}
      close() {}
    },
  );
}

describe('InboxPanel (Task 1 — skeleton + TabBar + list)', () => {
  beforeEach(() => {
    stubBroadcastChannel();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders empty state', () => {
    render(<InboxPanel {...baseProps} initial={{ items: [], total: 0 }} />);
    expect(screen.getByText('No open issues')).toBeTruthy();
  });

  it('renders 3 items from initial prop', () => {
    const items = [makeIssue(1), makeIssue(2), makeIssue(3)];
    render(
      <InboxPanel {...baseProps} initial={{ items, total: items.length }} />,
    );
    expect(screen.getByText('Issue 1')).toBeTruthy();
    expect(screen.getByText('Issue 2')).toBeTruthy();
    expect(screen.getByText('Issue 3')).toBeTruthy();
  });

  it('switching to closed tab fetches /api/.../inbox?state=closed', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ items: [], total: 0 }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<InboxPanel {...baseProps} initial={{ items: [], total: 0 }} />);
    fireEvent.click(screen.getByRole('tab', { name: /closed/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    const calledUrl = String(fetchMock.mock.calls[0][0]);
    expect(calledUrl).toContain('state=closed');
  });

  it('new issue button opens CreateIssueForm modal', () => {
    render(<InboxPanel {...baseProps} initial={{ items: [], total: 0 }} />);
    fireEvent.click(screen.getByRole('button', { name: /new issue/i }));
    expect(screen.getByText('Create Issue')).toBeTruthy();
  });
});

describe('InboxPanel — cards under the repo heading', () => {
  beforeEach(() => {
    stubBroadcastChannel();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders each item inside its own card, which is still the select button', () => {
    const items = [makeIssue(1), makeIssue(2), makeIssue(3)];
    render(<InboxPanel {...baseProps} initial={{ items, total: items.length }} />);
    const cards = ['Issue 1', 'Issue 2', 'Issue 3'].map(
      (t) => screen.getByText(t).closest('[data-surface-card]') as HTMLElement,
    );
    for (const card of cards) {
      expect(card).toBeTruthy();
      expect(card.tagName).toBe('BUTTON');
      expect(card.getAttribute('type')).toBe('button');
    }
    expect(new Set(cards).size).toBe(3);
  });

  it("groups the cards under the project's repo heading, in that repo's accent", () => {
    const items = [makeIssue(1), makeIssue(2)];
    render(<InboxPanel {...baseProps} initial={{ items, total: items.length }} />);
    const accent = accentFor('acme/widgets').edge;
    const heading = screen.getByText('acme/widgets');
    const group = heading.closest('[data-repo-group]') as HTMLElement;
    expect(group.getAttribute('data-repo-group')).toBe('acme/widgets');
    expect(group.getAttribute('data-accent')).toBe(accent);
    expect(heading.closest('[data-accent-chip]')?.getAttribute('data-accent')).toBe(accent);
    const cards = Array.from(group.querySelectorAll('[data-surface-card]'));
    expect(cards.length).toBe(2);
    for (const card of cards) expect(card.getAttribute('data-accent')).toBe(accent);
  });

  it('clicking a card still opens that issue', async () => {
    const items = [makeIssue(4, { title: 'Open me' })];
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve({
        ok: true,
        json: async () =>
          String(url).includes('/sub-issues') ? { items: [] } : { issue: { ...items[0], body: '' } },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<InboxPanel {...baseProps} initial={{ items, total: 1 }} />);
    fireEvent.click(screen.getByText('Open me').closest('[data-surface-card]') as HTMLElement);
    // The list gives way to the detail view, which loads #4.
    expect(screen.queryByText('acme/widgets')).toBeNull();
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/api/projects/p1/inbox/4'))).toBe(true),
    );
  });

  it('shows due-date and label pills inside the card', () => {
    const items = [
      makeIssue(1, {
        title: 'Pilled',
        due_date: '2999-07-10',
        labels: [{ name: 'feature', color: 'a2eeef' }] as InboxIssue['labels'],
      }),
    ];
    render(<InboxPanel {...baseProps} initial={{ items, total: 1 }} />);
    const card = screen.getByText('Pilled').closest('[data-surface-card]') as HTMLElement;
    // The pill rule (v2.0.10 row 7, C7): square, trimmed to the capitals.
    expect(within(card).getByText(/Due Jul 10, 2999/).className).toContain('btn-trim');
    const label = within(card).getByText('feature');
    expect(label.className).toContain('btn-trim');
    expect(label.className).not.toContain('rounded-full');
    // The label keeps its own color, as the pill's border.
    expect(label.style.borderColor).toBe('rgb(162, 238, 239)');
  });
});

describe('InboxPanel — due dates (E-08)', () => {
  beforeEach(() => {
    stubBroadcastChannel();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders a due-date badge on a row that has one', () => {
    const items = [makeIssue(1, { title: 'HasDue', due_date: '2999-07-10' })];
    render(<InboxPanel {...baseProps} initial={{ items, total: 1 }} />);
    expect(screen.getByText(/Due Jul 10, 2999/)).toBeTruthy();
  });

  it('flags an open past-due item as Overdue', () => {
    const items = [makeIssue(1, { title: 'Old', due_date: '2020-01-01' })];
    render(<InboxPanel {...baseProps} initial={{ items, total: 1 }} />);
    expect(screen.getByText(/Overdue Jan 1, 2020/)).toBeTruthy();
  });

  it('renders a row without a due date normally (no badge)', () => {
    const items = [makeIssue(1, { title: 'NoDue' })];
    render(<InboxPanel {...baseProps} initial={{ items, total: 1 }} />);
    expect(screen.getByText('NoDue')).toBeTruthy();
    // No due-date badge (badge text is "Due <Mon> <d>, <yyyy>" / "Overdue …").
    // The "Overdue only" filter control is not a badge, so match the date form.
    expect(screen.queryByText(/(Due|Overdue) [A-Z][a-z]{2} \d/)).toBeNull();
  });

  it('overdue-only filter narrows to open past-due items', () => {
    const items = [
      makeIssue(1, { title: 'PastDue', due_date: '2020-01-01' }),
      makeIssue(2, { title: 'FutureDue', due_date: '2999-01-01' }),
    ];
    render(<InboxPanel {...baseProps} initial={{ items, total: 2 }} />);
    // Both visible initially.
    expect(screen.getByText('PastDue')).toBeTruthy();
    expect(screen.getByText('FutureDue')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /overdue only/i }));
    expect(screen.getByText('PastDue')).toBeTruthy();
    expect(screen.queryByText('FutureDue')).toBeNull();
  });

  it('sort-by-due-date orders soonest first', () => {
    const items = [
      makeIssue(1, { title: 'Later', due_date: '2999-12-31' }),
      makeIssue(2, { title: 'Sooner', due_date: '2999-01-01' }),
    ];
    render(<InboxPanel {...baseProps} initial={{ items, total: 2 }} />);
    fireEvent.click(screen.getByRole('button', { name: /sort: default/i }));

    const sooner = screen.getByText('Sooner');
    const later = screen.getByText('Later');
    // Sooner's row precedes Later's row in document order.
    expect(
      sooner.compareDocumentPosition(later) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe('CreateIssueForm (Task 2)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // CreateIssueForm now fetches /api/accounts on mount (the assignees roster)
  // AND /api/projects/[id]/repo/paths (context-file autocomplete, v2.0.6), so
  // the mock must route by URL and assertions target the /inbox POST call
  // specifically (it is no longer guaranteed to be call #0).
  function makeInboxFetchMock(opts?: {
    accounts?: unknown;
    issue_number?: number;
    repoPaths?: string[];
  }) {
    const accounts = opts?.accounts ?? { accounts: [] };
    const issue_number = opts?.issue_number ?? 42;
    const repoPaths = opts?.repoPaths ?? [];
    return vi.fn((url: string) => {
      if (String(url).includes('/api/accounts')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => accounts,
        });
      }
      if (String(url).includes('/repo/paths')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ paths: repoPaths }),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 201,
        json: async () => ({ issue_number }),
      });
    });
  }

  function inboxPostCall(fetchMock: ReturnType<typeof vi.fn>) {
    const call = fetchMock.mock.calls.find((c) =>
      String(c[0]).includes('/inbox'),
    );
    if (!call) throw new Error('no /inbox POST call recorded');
    return call as [string, { method?: string; body: string }];
  }

  const roster = {
    accounts: [
      {
        _id: 'a1',
        name: 'Alice Anderson',
        github_login: 'alice',
        github_avatar_url: null,
        avatar_url: null,
        tag_color: '#88C0D0',
      },
      {
        _id: 'a2',
        name: 'Bob Baker',
        github_login: 'bob',
        github_avatar_url: null,
        avatar_url: null,
        tag_color: '#A3BE8C',
      },
      // No github_login → must NOT be offered as an assignee.
      {
        _id: 'a3',
        name: 'Carol Contributor',
        github_login: null,
        github_avatar_url: null,
        avatar_url: null,
        tag_color: '#B48EAD',
      },
    ],
  };

  it('Test A: POST happy path fires onCreated + onClose', async () => {
    const fetchMock = makeInboxFetchMock({ issue_number: 42 });
    vi.stubGlobal('fetch', fetchMock);
    const onCreated = vi.fn();
    const onClose = vi.fn();

    render(
      <CreateIssueForm
        project_id="p1"
        onCreated={onCreated}
        onClose={onClose}
      />,
    );

    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'My new issue' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^create$/i }));

    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(
        expect.objectContaining({ issue_number: 42, title: 'My new issue', state: 'open' }),
      );
    });
    expect(onClose).toHaveBeenCalled();
    const [url, opts] = inboxPostCall(fetchMock);
    expect(url).toContain('/api/projects/p1/inbox');
    expect(opts.method).toBe('POST');
  });

  it('E-08: writes due_date into the POST frontmatter when set', async () => {
    const fetchMock = makeInboxFetchMock({ issue_number: 7 });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <CreateIssueForm project_id="p1" onCreated={vi.fn()} onClose={vi.fn()} />,
    );

    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Due-dated issue' },
    });
    fireEvent.change(screen.getByLabelText('Due date (optional)'), {
      target: { value: '2026-07-06' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^create$/i }));

    await waitFor(() => expect(inboxPostCall(fetchMock)).toBeTruthy());
    const body = JSON.parse(inboxPostCall(fetchMock)[1].body);
    expect(body.frontmatter.due_date).toBe('2026-07-06');
  });

  it('E-08: omits due_date from frontmatter when left blank (backward-compat)', async () => {
    const fetchMock = makeInboxFetchMock({ issue_number: 8 });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <CreateIssueForm project_id="p1" onCreated={vi.fn()} onClose={vi.fn()} />,
    );
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'No due date' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^create$/i }));

    await waitFor(() => expect(inboxPostCall(fetchMock)).toBeTruthy());
    const body = JSON.parse(inboxPostCall(fetchMock)[1].body);
    // No frontmatter at all (no context_files / estimate / due_date set).
    expect(body.frontmatter).toBeUndefined();
  });

  it('Assignees: renders roster options and excludes members without a github_login', async () => {
    const fetchMock = makeInboxFetchMock({ accounts: roster });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <CreateIssueForm project_id="p1" onCreated={vi.fn()} onClose={vi.fn()} />,
    );

    fireEvent.focus(screen.getByLabelText('Assignees'));

    // Alice + Bob (have logins) become options; Carol (no login) never does.
    expect(
      await screen.findByRole('option', { name: /Alice Anderson/ }),
    ).toBeTruthy();
    expect(screen.getByRole('option', { name: /Bob Baker/ })).toBeTruthy();
    expect(
      screen.queryByRole('option', { name: /Carol Contributor/ }),
    ).toBeNull();
  });

  it('Assignees: selecting a teammate submits their github_login (not name)', async () => {
    const fetchMock = makeInboxFetchMock({ accounts: roster, issue_number: 99 });
    vi.stubGlobal('fetch', fetchMock);
    const onCreated = vi.fn();

    render(
      <CreateIssueForm project_id="p1" onCreated={onCreated} onClose={vi.fn()} />,
    );

    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Assigned issue' },
    });

    const input = screen.getByLabelText('Assignees');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Ali' } });

    fireEvent.click(await screen.findByRole('option', { name: /Alice Anderson/ }));

    // A removable chip renders with the display name.
    expect(screen.getByText('Alice Anderson')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Remove Alice Anderson/ }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^create$/i }));

    await waitFor(() => expect(onCreated).toHaveBeenCalled());

    // POST body carries the github_login, not the display name.
    const body = JSON.parse(inboxPostCall(fetchMock)[1].body);
    expect(body.assignees).toEqual(['alice']);

    // Optimistic issue maps login → { login }.
    const optimistic = onCreated.mock.calls[0][0];
    expect(optimistic.assignees).toEqual([{ login: 'alice' }]);
  });

  it('Assignees: removing a selected chip drops it from the submission', async () => {
    const fetchMock = makeInboxFetchMock({ accounts: roster });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <CreateIssueForm project_id="p1" onCreated={vi.fn()} onClose={vi.fn()} />,
    );

    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Add then remove' },
    });

    const input = screen.getByLabelText('Assignees');
    fireEvent.focus(input);
    fireEvent.click(await screen.findByRole('option', { name: /Bob Baker/ }));
    expect(
      screen.getByRole('button', { name: /Remove Bob Baker/ }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Remove Bob Baker/ }));
    fireEvent.click(screen.getByRole('button', { name: /^create$/i }));

    await waitFor(() => expect(inboxPostCall(fetchMock)).toBeTruthy());
    const body = JSON.parse(inboxPostCall(fetchMock)[1].body);
    expect(body.assignees).toEqual([]);
  });

  it('Assignees: still submits (no assignees) when the roster fetch fails', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (String(url).includes('/api/accounts')) {
        return Promise.reject(new Error('network'));
      }
      return Promise.resolve({
        ok: true,
        status: 201,
        json: async () => ({ issue_number: 5 }),
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const onCreated = vi.fn();

    render(
      <CreateIssueForm project_id="p1" onCreated={onCreated} onClose={vi.fn()} />,
    );

    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Roster down' },
    });
    // Field still renders + shows a graceful empty hint.
    fireEvent.focus(screen.getByLabelText('Assignees'));
    expect(await screen.findByText(/No teammates available/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^create$/i }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const body = JSON.parse(inboxPostCall(fetchMock)[1].body);
    expect(body.assignees).toEqual([]);
  });

  it('Context files: adding a path (type + add) submits it in frontmatter.context_files', async () => {
    const fetchMock = makeInboxFetchMock({ issue_number: 11 });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <CreateIssueForm project_id="p1" onCreated={vi.fn()} onClose={vi.fn()} />,
    );

    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'With context' },
    });

    // RepoPathInput exposes the field via aria-label; a raw typed path is
    // allowed (autocomplete degrades gracefully) and added via its +Attach.
    const pathInput = screen.getByLabelText('Context file path');
    fireEvent.change(pathInput, { target: { value: 'src/lib/foo.ts' } });
    fireEvent.click(screen.getByRole('button', { name: /attach/i }));

    // The added path renders as a removable entry.
    expect(screen.getByText('src/lib/foo.ts')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Remove src/lib/foo.ts' }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^create$/i }));

    await waitFor(() => expect(inboxPostCall(fetchMock)).toBeTruthy());
    const body = JSON.parse(inboxPostCall(fetchMock)[1].body);
    expect(body.frontmatter.context_files).toEqual(['src/lib/foo.ts']);
  });

  it('Context files: removing an added path drops it from the submission', async () => {
    const fetchMock = makeInboxFetchMock({ issue_number: 12 });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <CreateIssueForm project_id="p1" onCreated={vi.fn()} onClose={vi.fn()} />,
    );

    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Add then remove ctx' },
    });

    const pathInput = screen.getByLabelText('Context file path');
    fireEvent.change(pathInput, { target: { value: 'README.md' } });
    fireEvent.click(screen.getByRole('button', { name: /attach/i }));
    expect(
      screen.getByRole('button', { name: 'Remove README.md' }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Remove README.md' }));

    fireEvent.click(screen.getByRole('button', { name: /^create$/i }));

    await waitFor(() => expect(inboxPostCall(fetchMock)).toBeTruthy());
    const body = JSON.parse(inboxPostCall(fetchMock)[1].body);
    // No context_files (the only added path was removed) → no frontmatter at all.
    expect(body.frontmatter).toBeUndefined();
  });
});

describe('InboxItemDetail (Task 2)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('Test B: mounts CodeMirror editor', async () => {
    const issue = makeIssue(7, { body: 'hello world' });
    const fetchMock = vi.fn((url: string) => {
      if (String(url).includes('/sub-issues')) {
        return Promise.resolve({ ok: true, json: async () => ({ items: [] }) });
      }
      return Promise.resolve({ ok: true, json: async () => ({ issue }) });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { container } = render(
      <InboxItemDetail
        project_id="p1"
        owner="acme"
        name="widgets"
        default_branch="main"
        issue_number={7}
        onBack={() => {}}
        onChanged={() => {}}
      />,
    );

    await waitFor(() => {
      expect(container.querySelector('[data-codemirror-editor]')).toBeTruthy();
    });
  });

  it('Test E: close flow pre-fills actual_time from created_at', async () => {
    // created 2 hours ago → pre-fill ~2 hours.
    const createdAt = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    const issue = makeIssue(9, { body: 'x', created_at: createdAt });
    const fetchMock = vi.fn((url: string) => {
      if (String(url).includes('/sub-issues')) {
        return Promise.resolve({ ok: true, json: async () => ({ items: [] }) });
      }
      return Promise.resolve({ ok: true, json: async () => ({ issue }) });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <InboxItemDetail
        project_id="p1"
        owner="acme"
        name="widgets"
        default_branch="main"
        issue_number={9}
        onBack={() => {}}
        onChanged={() => {}}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /close issue/i })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /close issue/i }));

    const input = screen.getByLabelText(
      'Actual time (clear to skip)',
    ) as HTMLInputElement;
    // ~2.0 hours pre-filled.
    expect(Number(input.value)).toBeGreaterThanOrEqual(1.9);
    expect(Number(input.value)).toBeLessThanOrEqual(2.1);

    // User can clear it.
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
  });
});

describe('EstimatePicker (Task 2)', () => {
  it('Test C: point→range toggle emits { low, high, unit }', () => {
    const onChange = vi.fn();
    render(
      <EstimatePicker value={{ value: 4, unit: 'hours' }} onChange={onChange} />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^range$/i }));
    // After switching to range, low + high inputs render.
    expect(screen.getByLabelText('Estimate low')).toBeTruthy();
    expect(screen.getByLabelText('Estimate high')).toBeTruthy();

    const lastCall = onChange.mock.calls.at(-1)?.[0] as EstimateValue;
    expect(lastCall).toHaveProperty('low');
    expect(lastCall).toHaveProperty('high');
    expect(lastCall).toHaveProperty('unit');
  });

  it('Test D: unit dropdown has exactly hours/days/weeks/months', () => {
    render(
      <EstimatePicker value={{ value: 1, unit: 'hours' }} onChange={() => {}} />,
    );
    const select = screen.getByLabelText('Estimate unit') as HTMLSelectElement;
    const opts = Array.from(select.options).map((o) => o.value);
    expect(opts).toEqual(['hours', 'days', 'weeks', 'months']);
  });
});

describe('RollupBadge (Task 2)', () => {
  it('Test F: state="auto" shows AUTO-SUMMED', () => {
    render(<RollupBadge state="auto" />);
    expect(screen.getByText('AUTO-SUMMED')).toBeTruthy();
  });

  it('Test G: state="manual" + stale shows MANUALLY PINNED + reset', () => {
    const onReset = vi.fn();
    render(<RollupBadge state="manual" staleWarning onResetToAuto={onReset} />);
    expect(screen.getByText('MANUALLY PINNED')).toBeTruthy();
    expect(
      screen.getByText(/Sub-issues changed — rollup may be stale/i),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /reset to auto-sum/i }));
    expect(onReset).toHaveBeenCalled();
  });
});
