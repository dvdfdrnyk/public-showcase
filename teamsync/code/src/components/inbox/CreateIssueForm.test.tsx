// @vitest-environment jsdom
/**
 * Create Issue's input limits (lib/limits.ts): the title, labels, assignee
 * search, due date and context-file fields carry their maxLength / min / max,
 * the body editor refuses a change past GitHub's body limit, and the lists
 * stop at their counts (labels, assignees, context files).
 *
 * @uiw/react-codemirror is mocked with a <textarea> that records the
 * extensions it was given, so the body limit can be checked on a real
 * EditorState. fetch is routed by URL (roster, repo paths, the POST).
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { EditorState, type Extension } from '@codemirror/state';
import CreateIssueForm from './CreateIssueForm';
import { COUNT, DATE_MAX, DATE_MIN, TEXT } from '@/lib/limits';
import { expectAsksBeforeDiscarding, expectClosesAtOnce } from '@/test-utils/discard-guard';

const cm = vi.hoisted(() => ({ extensions: [] as unknown[] }));

vi.mock('@uiw/react-codemirror', () => {
  const React = require('react');
  function MockCM(props: { value: string; onChange?: (v: string) => void; extensions?: unknown[] }) {
    cm.extensions = props.extensions ?? [];
    return React.createElement('textarea', {
      'data-testid': 'mock-codemirror',
      value: props.value,
      onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => props.onChange?.(e.target.value),
    });
  }
  // The length limit (components/codemirror-max-length) reads this annotation.
  const { Annotation } = require('@codemirror/state');
  return { default: MockCM, ExternalChange: Annotation.define() };
});

/** A roster of `n` teammates with GitHub logins. */
function roster(n: number) {
  return {
    accounts: Array.from({ length: n }, (_, i) => ({
      _id: `a${i}`,
      name: `Mate ${String(i).padStart(2, '0')}`,
      github_login: `mate${i}`,
      github_avatar_url: null,
      avatar_url: null,
      tag_color: '#88C0D0',
    })),
  };
}

function stubFetch(opts?: { accounts?: unknown }) {
  const posts: Array<Record<string, unknown>> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const s = String(url);
      if (s.includes('/api/accounts')) {
        return Promise.resolve({ ok: true, status: 200, json: async () => opts?.accounts ?? { accounts: [] } });
      }
      if (s.includes('/repo/paths')) {
        return Promise.resolve({ ok: true, status: 200, json: async () => ({ paths: [] }) });
      }
      posts.push(JSON.parse(String(init?.body)));
      return Promise.resolve({ ok: true, status: 201, json: async () => ({ issue_number: 1 }) });
    }),
  );
  return posts;
}

function renderForm() {
  return render(<CreateIssueForm project_id="p1" onCreated={vi.fn()} onClose={vi.fn()} />);
}

function create() {
  fireEvent.click(screen.getByRole('button', { name: /^create$/i }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Create Issue — field limits', () => {
  it('title, labels, assignee search, due date and context path carry their limits', () => {
    stubFetch();
    renderForm();
    expect((screen.getByLabelText('Title') as HTMLInputElement).maxLength).toBe(TEXT.issueTitle);
    expect((screen.getByLabelText('Labels (comma-separated)') as HTMLInputElement).maxLength).toBe(
      COUNT.issueLabels * (TEXT.issueLabel + 2),
    );
    expect((screen.getByLabelText('Assignees') as HTMLInputElement).maxLength).toBe(TEXT.search);
    const due = screen.getByLabelText('Due date (optional)') as HTMLInputElement;
    expect(due.min).toBe(DATE_MIN);
    expect(due.max).toBe(DATE_MAX);
    expect((screen.getByLabelText('Context file path') as HTMLInputElement).maxLength).toBe(TEXT.contextPath);
  });

  it('the body editor refuses a change past the issue body limit', () => {
    stubFetch();
    renderForm();
    const state = EditorState.create({ doc: '', extensions: cm.extensions as Extension[] });
    expect(state.update({ changes: { from: 0, insert: 'x'.repeat(TEXT.issueBody + 1) } }).state.doc.length).toBe(0);
    expect(state.update({ changes: { from: 0, insert: 'x'.repeat(TEXT.issueBody) } }).state.doc.length).toBe(
      TEXT.issueBody,
    );
  });

  it('the body editor keeps one set of extensions across renders', () => {
    stubFetch();
    renderForm();
    const first = cm.extensions;
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'x' } });
    expect(cm.extensions).toBe(first);
  });
});

describe('Create Issue — labels', () => {
  it('sends each label once (case-insensitively), trimmed', async () => {
    const posts = stubFetch();
    renderForm();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'T' } });
    fireEvent.change(screen.getByLabelText('Labels (comma-separated)'), { target: { value: 'bug, Bug ,ui,, ui' } });
    create();
    await waitFor(() => expect(posts.length).toBe(1));
    expect(posts[0].labels).toEqual(['bug', 'ui']);
  });

  it('a label over the limit is refused with the shared message', () => {
    const posts = stubFetch();
    renderForm();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'T' } });
    fireEvent.change(screen.getByLabelText('Labels (comma-separated)'), {
      target: { value: `ok, ${'x'.repeat(TEXT.issueLabel + 1)}` },
    });
    create();
    expect(screen.getByRole('alert').textContent).toBe('Label must be 50 characters or fewer.');
    expect(posts.length).toBe(0);
  });

  it('more labels than an issue takes are refused with the shared message', () => {
    const posts = stubFetch();
    renderForm();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'T' } });
    const labels = Array.from({ length: COUNT.issueLabels + 1 }, (_, i) => `l${i}`).join(',');
    fireEvent.change(screen.getByLabelText('Labels (comma-separated)'), { target: { value: labels } });
    create();
    expect(screen.getByRole('alert').textContent).toBe('An issue can have at most 20 labels.');
    expect(posts.length).toBe(0);
  });
});

describe('Create Issue — assignees, due date, context files', () => {
  it('stops offering teammates at the assignee limit', async () => {
    const posts = stubFetch({ accounts: roster(COUNT.issueAssignees + 2) });
    renderForm();
    const input = screen.getByLabelText('Assignees');
    fireEvent.focus(input);
    await screen.findAllByRole('option', { name: /Mate/ });
    for (let i = 0; i < COUNT.issueAssignees; i++) {
      fireEvent.click(screen.getAllByRole('option', { name: /Mate/ })[0]);
    }
    expect(screen.queryAllByRole('option', { name: /Mate/ }).length).toBe(0);
    expect(screen.getByText('An issue can have at most 10 assignees.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'T' } });
    create();
    await waitFor(() => expect(posts.length).toBe(1));
    expect((posts[0].assignees as string[]).length).toBe(COUNT.issueAssignees);
  });

  it('a due date past the picker range is not sent', () => {
    const posts = stubFetch();
    renderForm();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'T' } });
    const due = screen.getByLabelText('Due date (optional)') as HTMLInputElement;
    const report = vi.spyOn(due, 'reportValidity');
    fireEvent.change(due, { target: { value: '2101-01-01' } });
    create();
    expect(report).toHaveBeenCalled();
    expect(posts.length).toBe(0);
  });

  it('a due date inside the range is sent', async () => {
    const posts = stubFetch();
    renderForm();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'T' } });
    fireEvent.change(screen.getByLabelText('Due date (optional)'), { target: { value: '2100-12-31' } });
    create();
    await waitFor(() => expect(posts.length).toBe(1));
    expect((posts[0].frontmatter as { due_date: string }).due_date).toBe('2100-12-31');
  });

  it('the context file field closes at the file limit', () => {
    stubFetch();
    renderForm();
    const field = screen.getByLabelText('Context file path') as HTMLInputElement;
    for (let i = 0; i < COUNT.contextFiles; i++) {
      fireEvent.change(field, { target: { value: `docs/f${i}.md` } });
      fireEvent.keyDown(field, { key: 'Enter' });
    }
    expect(screen.getAllByRole('button', { name: /^Remove docs\// }).length).toBe(COUNT.contextFiles);
    expect(field.disabled).toBe(true);
    expect(screen.getByText('An issue can have at most 100 context files.')).toBeTruthy();
  });
});

describe('Create Issue — a refused create never shows a code', () => {
  function stubRefusal(status: number, body: unknown) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        const s = String(url);
        if (s.includes('/api/accounts')) return Promise.resolve({ ok: true, status: 200, json: async () => ({ accounts: [] }) });
        if (s.includes('/repo/paths')) return Promise.resolve({ ok: true, status: 200, json: async () => ({ paths: [] }) });
        return Promise.resolve({ ok: false, status, json: async () => body });
      }),
    );
  }

  it.each([
    [400, { error: 'invalid_body' }, 'Could not create the issue. Your text is still here; try again.'],
    [502, {}, 'Could not create the issue. Your text is still here; try again.'],
    [429, { error: 'rate_limited' }, 'Too many attempts. Try again later.'],
    [400, { error: 'Title must be 256 characters or fewer.' }, 'Title must be 256 characters or fewer.'],
  ])('a %i (%j) shows "%s"', async (status, body, shown) => {
    stubRefusal(status, body);
    renderForm();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'T' } });
    create();
    await waitFor(() => expect(screen.getByText(shown)).toBeTruthy());
    expect(document.body.textContent).not.toMatch(/create_failed|invalid_body|rate_limited|network_error/);
  });

  it('a network failure shows the same sentence, never create_network_error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        const s = String(url);
        if (s.includes('/api/accounts') || s.includes('/repo/paths')) {
          return Promise.resolve({ ok: true, status: 200, json: async () => ({ accounts: [], paths: [] }) });
        }
        return Promise.reject(new TypeError('Failed to fetch'));
      }),
    );
    renderForm();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'T' } });
    create();
    await waitFor(() => expect(screen.getByText('Could not create the issue. Your text is still here; try again.')).toBeTruthy());
  });
});

describe('a typed draft asks before it is discarded (A1, v2.0.11)', () => {
  function renderWithClose() {
    const onClose = vi.fn();
    render(<CreateIssueForm project_id="p1" onCreated={vi.fn()} onClose={onClose} />);
    return onClose;
  }
  const exits = () => [screen.getByRole('button', { name: 'Cancel' })];

  it('empty: Escape, a backdrop click and Cancel close it at once', () => {
    stubFetch();
    const onClose = renderWithClose();
    expectClosesAtOnce(onClose, exits);
  });

  it('a search typed in the assignee picker is not input: it still closes at once', () => {
    stubFetch();
    const onClose = renderWithClose();
    fireEvent.change(screen.getByRole('combobox', { name: 'Assignees' }), { target: { value: 'ma' } });
    expectClosesAtOnce(onClose, exits);
  });

  it.each([
    ['a title', () => fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Login fails' } })],
    ['a body in the editor', () => fireEvent.change(screen.getByTestId('mock-codemirror'), { target: { value: 'Steps to reproduce' } })],
    ['labels', () => fireEvent.change(screen.getByLabelText('Labels (comma-separated)'), { target: { value: 'bug' } })],
    ['a due date', () => fireEvent.change(screen.getByLabelText('Due date (optional)'), { target: { value: '2027-01-15' } })],
  ])('with %s: Escape, the backdrop and Cancel ask "Discard?"; Discard closes it', (_what, fill) => {
    stubFetch();
    const onClose = renderWithClose();
    fill();
    expectAsksBeforeDiscarding(onClose, exits);
  });
});
