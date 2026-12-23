// @vitest-environment jsdom
/**
 * Tests for the v2.0.6 InboxItemDetail layout reorg.
 *
 * The detail view is now a single full-width stacked column (no `grid
 * grid-cols-3`). These assert the new top-to-bottom order:
 *   1. header (Back / Save / Close),
 *   2. the #N Title heading,
 *   3. the estimate/metadata region (Due date · Estimate · Sub-issues),
 *   4. the Context files / Linked-from region,
 *   5. the body editor (CodeMirror), now full width.
 *
 * @uiw/react-codemirror is mocked with a <textarea> (jsdom can't render the real
 * editor); the wikilink resolver + DisambiguationPicker are stubbed so no
 * network/timers run. `fetch` is stubbed and routed by URL (issue load,
 * sub-issues, repo/paths).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { EditorState, type Extension } from '@codemirror/state';
import InboxItemDetail from './InboxItemDetail';
import type { InboxIssue } from '@/hooks/useInboxIssues';
import { TEXT, TIME_UNIT_MAX } from '@/lib/limits';
import { DISCARD_CLOSE_MESSAGE } from '@/components/ConfirmDialog';

// The extensions the body editor was last given (to check its length limit).
const cm = vi.hoisted(() => ({ extensions: [] as unknown[] }));

// CodeMirror → controlled <textarea> (wrapper div with data-codemirror-editor
// stays in InboxItemDetail, so the editor is still locatable in the DOM).
vi.mock('@uiw/react-codemirror', () => {
  const React = require('react');
  function MockCM(props: { value: string; onChange?: (v: string) => void; extensions?: unknown[] }) {
    cm.extensions = props.extensions ?? [];
    return React.createElement('textarea', {
      'data-testid': 'mock-codemirror',
      value: props.value,
      onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) =>
        props.onChange?.(e.target.value),
    });
  }
  // The length limit (components/codemirror-max-length) reads this annotation.
  const { Annotation } = require('@codemirror/state');
  return { default: MockCM, ExternalChange: Annotation.define() };
});

// Resolver hook + picker stubbed (ContextFilesPanel is mounted in the view).
vi.mock('@/hooks/useWikilinkResolver', () => ({
  useWikilinkResolver: () => ({
    resolve: (target: string) => ({ kind: 'resolved' as const, path: `${target}.md` }),
    prewarm: vi.fn().mockResolvedValue(undefined),
    ready: true,
  }),
}));
vi.mock('@/components/wikilink/DisambiguationPicker', () => ({
  default: () => null,
}));

function makeIssue(overrides: Partial<InboxIssue> = {}): InboxIssue {
  return {
    issue_number: 7,
    state: 'open',
    title: 'Issue 7',
    html_url: 'https://github.com/o/r/issues/7',
    id: 1007,
    labels: [],
    assignees: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    closed_at: null,
    body: 'hello world',
    ...overrides,
  };
}

/** Route the issue load, sub-issue fetch, and repo/paths fetch by URL. */
function makeFetchMock(opts?: { issue?: InboxIssue; children?: InboxIssue[] }) {
  const issue = opts?.issue ?? makeIssue();
  const children = opts?.children ?? [];
  return vi.fn((url: string) => {
    const s = String(url);
    if (s.includes('/sub-issues')) {
      return Promise.resolve({ ok: true, json: async () => ({ items: children }) });
    }
    if (s.includes('/repo/paths')) {
      return Promise.resolve({ ok: true, json: async () => ({ paths: [] }) });
    }
    // The bare issue-load endpoint.
    return Promise.resolve({ ok: true, json: async () => ({ issue }) });
  });
}

const baseProps = {
  project_id: 'p1',
  owner: 'acme',
  name: 'widgets',
  default_branch: 'main',
  issue_number: 7,
  onBack: () => {},
  onChanged: () => {},
};

/** a precedes b in document order. */
function precedes(a: Element, b: Element): boolean {
  return Boolean(
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

describe('InboxItemDetail — v2.0.6 stacked layout order', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', makeFetchMock());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('stacks Title → Estimate → Context files → body editor top-to-bottom', async () => {
    const { container } = render(<InboxItemDetail {...baseProps} />);

    // Wait for the async issue load to paint the detail body.
    await waitFor(() => expect(screen.getByRole('heading')).toBeTruthy());

    const heading = screen.getByRole('heading');
    const estimateLabel = screen.getByText('Estimate');
    const contextLabel = screen.getByText('Context files');
    const editor = container.querySelector('[data-codemirror-editor]');

    expect(heading.textContent).toContain('#7');
    expect(editor).toBeTruthy();

    // Full-width stack: heading, then estimate region, then context files, then
    // the (now full-width) body editor.
    expect(precedes(heading, estimateLabel)).toBe(true);
    expect(precedes(estimateLabel, contextLabel)).toBe(true);
    expect(precedes(contextLabel, editor as Element)).toBe(true);
  });

  it('is not a multi-column grid (no grid-cols-3 container)', async () => {
    const { container } = render(<InboxItemDetail {...baseProps} />);
    await waitFor(() => expect(screen.getByRole('heading')).toBeTruthy());
    expect(container.querySelector('.grid-cols-3')).toBeNull();
  });

  it('estimate edits stay client-side (no PATCH) until Save; Save persists estimated_time', async () => {
    const patchBodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      const s = String(url);
      if (init?.method === 'PATCH') {
        patchBodies.push(JSON.parse(String(init.body)));
        return Promise.resolve({ ok: true, json: async () => ({}) });
      }
      if (s.includes('/sub-issues')) {
        return Promise.resolve({ ok: true, json: async () => ({ items: [] }) });
      }
      if (s.includes('/repo/paths')) {
        return Promise.resolve({ ok: true, json: async () => ({ paths: [] }) });
      }
      return Promise.resolve({ ok: true, json: async () => ({ issue: makeIssue() }) });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<InboxItemDetail {...baseProps} />);
    await waitFor(() => expect(screen.getByRole('heading')).toBeTruthy());

    // Clean on load: no Discard button, Save disabled.
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();

    // Edit the estimate (point value) — a local-only change.
    fireEvent.change(screen.getByLabelText('Estimate value'), {
      target: { value: '5' },
    });

    // No PATCH fired on the estimate change (client-side only, the whole point).
    expect(patchBodies.length).toBe(0);
    // Dirty controls appear.
    expect(screen.getByRole('button', { name: 'Discard' })).toBeTruthy();

    // Save persists body + estimate together (one PATCH carrying estimated_time).
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patchBodies.length).toBe(1));
    expect(patchBodies[0]).toHaveProperty('estimated_time');
    expect(patchBodies[0]).toHaveProperty('body');
  });

  it('Discard reverts an unsaved estimate edit and clears the dirty controls', async () => {
    render(<InboxItemDetail {...baseProps} />);
    await waitFor(() => expect(screen.getByRole('heading')).toBeTruthy());

    fireEvent.change(screen.getByLabelText('Estimate value'), {
      target: { value: '9' },
    });
    expect((screen.getByLabelText('Estimate value') as HTMLInputElement).value).toBe('9');

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    // Reverted to the loaded baseline (no estimate → 0) and Discard is gone.
    expect((screen.getByLabelText('Estimate value') as HTMLInputElement).value).toBe('0');
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
  });

  it('adding a context file is client-side (no POST) and rides Save in context_files', async () => {
    const patchBodies: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      const s = String(url);
      if (init?.method === 'PATCH') {
        patchBodies.push(JSON.parse(String(init.body)));
        return Promise.resolve({ ok: true, json: async () => ({}) });
      }
      if (s.includes('/sub-issues')) {
        return Promise.resolve({ ok: true, json: async () => ({ items: [] }) });
      }
      if (s.includes('/repo/paths')) {
        return Promise.resolve({ ok: true, json: async () => ({ paths: [] }) });
      }
      return Promise.resolve({ ok: true, json: async () => ({ issue: makeIssue() }) });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<InboxItemDetail {...baseProps} />);
    await waitFor(() => expect(screen.getByRole('heading')).toBeTruthy());

    // Add a context file via the panel's autocomplete input + +Attach.
    fireEvent.change(screen.getByLabelText('Context file path'), {
      target: { value: 'docs/spec.md' },
    });
    fireEvent.click(screen.getByRole('button', { name: /\+attach/i }));

    // It lands in the list, and NO /context-files POST fired (client-side draft).
    expect(screen.getByText('docs/spec.md')).toBeTruthy();
    expect(
      fetchMock.mock.calls.some((c) => String(c[0]).includes('/context-files')),
    ).toBe(false);
    expect(patchBodies.length).toBe(0);

    // Save persists it in the single PATCH's context_files.
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patchBodies.length).toBe(1));
    expect(patchBodies[0].context_files).toEqual(['docs/spec.md']);
  });

  it('groups Due date + Sub-issues with the estimate, above Context files', async () => {
    const child = makeIssue({ issue_number: 8, title: 'Child 8', id: 1008 });
    vi.stubGlobal(
      'fetch',
      makeFetchMock({
        issue: makeIssue({ frontmatter: { due_date: '2999-07-10' } }),
        children: [child],
      }),
    );

    render(<InboxItemDetail {...baseProps} />);
    await waitFor(() => expect(screen.getByRole('heading')).toBeTruthy());

    const dueLabel = screen.getByText('Due date');
    const estimateLabel = screen.getByText('Estimate');
    const subLabel = await screen.findByText('Sub-issues');
    const contextLabel = screen.getByText('Context files');

    // Metadata region order: Due date → Estimate → Sub-issues, all before Context files.
    expect(precedes(dueLabel, estimateLabel)).toBe(true);
    expect(precedes(estimateLabel, subLabel)).toBe(true);
    expect(precedes(subLabel, contextLabel)).toBe(true);
  });
});

describe('InboxItemDetail — input limits', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  /** Load the issue, record PATCH bodies, answer PATCH with `patchStatus`. */
  function stubFetch(issue: InboxIssue, patchStatus = 200) {
    const patchBodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        const s = String(url);
        if (init?.method === 'PATCH') {
          patchBodies.push(JSON.parse(String(init.body)));
          return Promise.resolve({ ok: patchStatus < 400, status: patchStatus, json: async () => ({}) });
        }
        if (s.includes('/sub-issues')) return Promise.resolve({ ok: true, json: async () => ({ items: [] }) });
        if (s.includes('/repo/paths')) return Promise.resolve({ ok: true, json: async () => ({ paths: [] }) });
        return Promise.resolve({ ok: true, json: async () => ({ issue }) });
      }),
    );
    return patchBodies;
  }

  async function openCloseDialog() {
    await waitFor(() => expect(screen.getByRole('heading')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Close Issue' }));
    return screen.getByLabelText('Actual time (clear to skip)') as HTMLInputElement;
  }

  it('the body editor refuses a change past the issue body limit', async () => {
    stubFetch(makeIssue({ body: '' }));
    render(<InboxItemDetail {...baseProps} />);
    await waitFor(() => expect(screen.getByRole('heading')).toBeTruthy());

    const state = EditorState.create({ doc: '', extensions: cm.extensions as Extension[] });
    const tooLong = state.update({ changes: { from: 0, insert: 'x'.repeat(TEXT.issueBody + 1) } }).state;
    expect(tooLong.doc.length).toBe(0);
    const fits = state.update({ changes: { from: 0, insert: 'x'.repeat(TEXT.issueBody) } }).state;
    expect(fits.doc.length).toBe(TEXT.issueBody);
  });

  it('actual time: more than zero in quarter steps, at most the unit maximum', async () => {
    stubFetch(makeIssue());
    render(<InboxItemDetail {...baseProps} />);
    const input = await openCloseDialog();
    expect(input.min).toBe('0.25');
    expect(input.step).toBe('0.25');
    expect(input.max).toBe(String(TIME_UNIT_MAX.hours));

    fireEvent.change(screen.getByLabelText('Actual time unit'), { target: { value: 'days' } });
    expect(input.max).toBe(String(TIME_UNIT_MAX.days));
    fireEvent.change(screen.getByLabelText('Actual time unit'), { target: { value: 'weeks' } });
    expect(input.max).toBe(String(TIME_UNIT_MAX.weeks));
    fireEvent.change(screen.getByLabelText('Actual time unit'), { target: { value: 'months' } });
    expect(input.max).toBe(String(TIME_UNIT_MAX.months));
  });

  it('closing with 0 shows a message, keeps the dialog open and sends nothing', async () => {
    const patchBodies = stubFetch(makeIssue());
    render(<InboxItemDetail {...baseProps} />);
    const input = await openCloseDialog();

    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Close' }));

    expect(screen.getByRole('alert').textContent).toBe('Actual time must be 0.25–2,000 hours');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(patchBodies.length).toBe(0);

    // Editing the value clears the message.
    fireEvent.change(input, { target: { value: '3' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a negative or over-maximum time is refused the same way', async () => {
    const patchBodies = stubFetch(makeIssue());
    render(<InboxItemDetail {...baseProps} />);
    const input = await openCloseDialog();

    fireEvent.change(input, { target: { value: '-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Close' }));
    expect(screen.getByRole('alert').textContent).toBe('Actual time must be 0.25–2,000 hours');

    fireEvent.change(screen.getByLabelText('Actual time unit'), { target: { value: 'months' } });
    fireEvent.change(input, { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Close' }));
    expect(screen.getByRole('alert').textContent).toBe('Actual time must be 0.25–24 months');
    expect(patchBodies.length).toBe(0);
  });

  it('a valid time closes the issue; a cleared one closes without it', async () => {
    const patchBodies = stubFetch(makeIssue());
    render(<InboxItemDetail {...baseProps} />);
    const input = await openCloseDialog();

    fireEvent.change(input, { target: { value: '1.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Close' }));
    await waitFor(() => expect(patchBodies.length).toBe(1));
    expect(patchBodies[0]).toEqual({ state: 'closed', actual_time: { value: 1.5, unit: 'hours' } });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a close the server refuses says so in the dialog', async () => {
    stubFetch(makeIssue(), 400);
    render(<InboxItemDetail {...baseProps} />);
    const input = await openCloseDialog();

    fireEvent.change(input, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Close' }));
    // Approved by David (2026-12-21), never `close_failed_400`.
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not close this issue. Try again.',
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('the pre-fill is always a value the field takes', async () => {
    // A minute-old issue pre-fills the minimum, not 0.
    stubFetch(makeIssue({ created_at: new Date(Date.now() - 60_000).toISOString() }));
    const first = render(<InboxItemDetail {...baseProps} />);
    let input = await openCloseDialog();
    expect(input.value).toBe('0.25');
    first.unmount();

    // A 100-day-old issue (2,400 hours, past the hours maximum) pre-fills in days.
    stubFetch(makeIssue({ created_at: new Date(Date.now() - 100 * 24 * 3600 * 1000).toISOString() }));
    render(<InboxItemDetail {...baseProps} />);
    input = await openCloseDialog();
    expect(input.value).toBe('100');
    expect((screen.getByLabelText('Actual time unit') as HTMLSelectElement).value).toBe('days');
  });

  it('A1 (v2.0.11): the pre-filled actual time, unchanged, closes at once on Escape, the backdrop and Cancel', async () => {
    stubFetch(makeIssue());
    render(<InboxItemDetail {...baseProps} />);
    await openCloseDialog();
    const closeDialogOpen = () => screen.queryByLabelText('Actual time (clear to skip)') !== null;
    for (const close of [
      () => fireEvent.keyDown(document, { key: 'Escape' }),
      () => fireEvent.click(screen.getAllByTestId('overlay-backdrop')[0]),
      () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })),
    ]) {
      if (!closeDialogOpen()) fireEvent.click(screen.getByRole('button', { name: 'Close Issue' }));
      close();
      expect(screen.queryByText(DISCARD_CLOSE_MESSAGE)).toBeNull();
      expect(closeDialogOpen()).toBe(false);
    }
  });

  it('A1 (v2.0.11): an edited actual time asks "Discard?" on Escape, the backdrop and Cancel; Discard closes it', async () => {
    const patchBodies = stubFetch(makeIssue());
    render(<InboxItemDetail {...baseProps} />);
    const input = await openCloseDialog();
    fireEvent.change(input, { target: { value: '3' } });
    const prompt = () => screen.queryByText(DISCARD_CLOSE_MESSAGE);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(prompt()).not.toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(prompt()).toBeNull();
    fireEvent.click(screen.getAllByTestId('overlay-backdrop')[0]);
    expect(prompt()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Keep Editing' }));
    expect((screen.getByLabelText('Actual time (clear to skip)') as HTMLInputElement).value).toBe('3');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(prompt()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.queryByLabelText('Actual time (clear to skip)')).toBeNull();
    expect(patchBodies).toHaveLength(0);
  });

  it('the context file field takes at most the path limit, and closes at the file limit', async () => {
    const full = Array.from({ length: 100 }, (_, i) => `docs/f${i}.md`);
    stubFetch(makeIssue({ frontmatter: { context_files: full } }));
    render(<InboxItemDetail {...baseProps} />);
    await waitFor(() => expect(screen.getByRole('heading')).toBeTruthy());

    const field = screen.getByLabelText('Context file path') as HTMLInputElement;
    expect(field.maxLength).toBe(TEXT.contextPath);
    expect(field.disabled).toBe(true);
    expect(screen.getByText('An issue can have at most 100 context files.')).toBeTruthy();
  });
});

describe('InboxItemDetail — refusals never show a code', () => {
  function stub(load: { ok: boolean; status: number }, patch?: { status: number; body: unknown }) {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        const s = String(url);
        if (init?.method === 'PATCH') {
          return Promise.resolve({ ok: false, status: patch!.status, json: async () => patch!.body });
        }
        if (s.includes('/sub-issues')) return Promise.resolve({ ok: true, json: async () => ({ items: [] }) });
        if (s.includes('/repo/paths')) return Promise.resolve({ ok: true, json: async () => ({ paths: [] }) });
        return Promise.resolve({ ...load, json: async () => ({ issue: makeIssue() }) });
      }),
    );
  }

  it('a failed load says "Could not load this issue. Try again.", never load_failed_500', async () => {
    stub({ ok: false, status: 500 });
    render(<InboxItemDetail {...baseProps} />);
    expect(await screen.findByText('Could not load this issue. Try again.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/load_failed|500|not_found/);
  });

  it.each([
    [400, { error: 'invalid_body' }, 'Could not save. Your changes are still here; try again.'],
    [500, {}, 'Could not save. Your changes are still here; try again.'],
    [429, { error: 'rate_limited' }, 'Too many attempts. Try again later.'],
    [400, { error: 'Body must be 65,536 characters or fewer.' }, 'Body must be 65,536 characters or fewer.'],
  ])('a %i Save refusal (%j) shows "%s"', async (status, body, shown) => {
    stub({ ok: true, status: 200 }, { status, body });
    render(<InboxItemDetail {...baseProps} />);
    await waitFor(() => expect(screen.getByRole('heading')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Estimate value'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(shown);
    expect(alert.textContent).not.toMatch(/save_failed|invalid_body|rate_limited/);
  });
});
