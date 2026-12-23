// @vitest-environment jsdom
/**
 * Settings → Demo access (spec step 4, flow A): the approved texts, the four
 * modals, and what each sends. The routes themselves: lib/demo-admin.test.ts.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import DemoAccessSection from './DemoAccessSection';
import { DISCARD_CLOSE_MESSAGE } from '@/components/ConfirmDialog';

const CODE = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

function overview(over: Partial<Record<string, unknown>> = {}) {
  return {
    lastUse: new Date(Date.now() - 20 * 3_600_000).toISOString(),
    active: 1,
    suspended: 1,
    cap: 65,
    free: 64,
    codes: [
      {
        codeId: 'aaaa1111',
        code: 'K7M4-Q9TX',
        label: 'Acme · Platform Engineer',
        status: 'active',
        lastUsedAt: new Date().toISOString(),
        saveCount: 12,
        suspendedAt: null,
        archive: null,
      },
      {
        codeId: 'bbbb2222',
        code: 'M5NC-6YEF',
        label: 'Hooli · AI Tools Engineer',
        status: 'suspended',
        lastUsedAt: null,
        saveCount: 37,
        suspendedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
        archive: { saves: 37, archivedAt: new Date().toISOString() },
      },
    ],
    ...over,
  };
}

const respond = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body }) as unknown as Response;

let fetchMock: ReturnType<typeof vi.fn>;
let showToast: ReturnType<typeof vi.fn<(message: string) => void>>;

beforeEach(() => {
  showToast = vi.fn<(message: string) => void>();
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (!init || init.method !== 'POST') return respond(200, overview());
    return respond(200, {});
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openSection() {
  render(<DemoAccessSection showToast={showToast} />);
  fireEvent.click(await screen.findByRole('button', { name: /demo access/i }));
}

const posts = () => fetchMock.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === 'POST');

describe('DemoAccessSection', () => {
  it('stays hidden where the server has no demo access (503, 404, 403)', async () => {
    fetchMock.mockImplementation(async () => respond(503, { error: 'not_configured' }));
    const { container } = render(<DemoAccessSection showToast={showToast} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('shows the approved note, the summary line and the Active tab', async () => {
    await openSection();
    expect(screen.getByText(/Each access code opens its own copy of the demo for one recruiter\./)).toBeTruthy();
    expect(screen.getByTestId('demo-access-summary').textContent).toBe('Last demo use: 20 hours ago · 1 active code · 64 of 65 slots free');
    expect(screen.getByRole('tab', { name: 'Active (1)' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('K7M4-Q9TX')).toBeTruthy();
    expect(screen.queryByText('M5NC-6YEF')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Suspended (1)' }));
    expect(screen.getByText('M5NC-6YEF')).toBeTruthy();
  });

  it('New code: the approved modal with a drawn code; Create sends the label and the code shown', async () => {
    await openSection();
    fireEvent.click(screen.getByRole('button', { name: '+ New code' }));
    expect(screen.getByText('New access code')).toBeTruthy();
    expect(screen.getByText("It's their username, and it goes on the resume you send them.")).toBeTruthy();
    const shown = screen.getByTestId('demo-access-new-code').textContent!;
    expect(shown).toMatch(CODE);
    const create = screen.getByRole('button', { name: 'Create' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    // Who the code is for: at most TEXT.demoLabel (80) characters.
    expect((screen.getByLabelText('Who is it for? (only you see this)') as HTMLInputElement).maxLength).toBe(80);
    fireEvent.change(screen.getByLabelText('Who is it for? (only you see this)'), { target: { value: 'Initech · Full-Stack' } });
    fireEvent.click(create);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(`Code ${shown} created for Initech · Full-Stack.`));
    expect(posts()[0][0]).toBe('/api/admin/demo-access');
    expect(JSON.parse(String((posts()[0][1] as RequestInit).body))).toEqual({ label: 'Initech · Full-Stack', code: shown });
  });

  it('New code with no free slot is refused at once', async () => {
    fetchMock.mockImplementation(async () => respond(200, overview({ free: 0 })));
    await openSection();
    fireEvent.click(screen.getByRole('button', { name: '+ New code' }));
    expect(showToast).toHaveBeenCalledWith('No free slots. Suspend a code to free one.');
    expect(screen.queryByText('New access code')).toBeNull();
  });

  it('Swap: the approved modal; the toast names the new and old codes', async () => {
    await openSection();
    fireEvent.click(screen.getByRole('button', { name: 'Swap code' }));
    expect(screen.getByText('Give Acme · Platform Engineer a new code?')).toBeTruthy();
    expect(screen.getByText('K7M4-Q9TX stops working and anyone using it is signed out. Their copy of the demo and its changes stay.')).toBeTruthy();
    const next = screen.getByTestId('demo-access-new-code').textContent!;
    expect(next).toMatch(CODE);
    fireEvent.click(screen.getAllByRole('button', { name: 'Swap code' }).at(-1)!);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(`Acme · Platform Engineer now uses ${next}. K7M4-Q9TX no longer works.`));
    expect(posts()[0][0]).toBe('/api/admin/demo-access/aaaa1111/swap');
  });

  it('Suspend: the approved modal, the archiving state, then the approved toast', async () => {
    let finish: (r: Response) => void = () => undefined;
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST' ? new Promise<Response>((resolve) => (finish = resolve)) : respond(200, overview()),
    );
    await openSection();
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));
    expect(screen.getByText('Suspend K7M4-Q9TX (Acme · Platform Engineer)?')).toBeTruthy();
    expect(screen.getByText(/Their copy of the demo is archived and the code stops working\./)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Suspend' }).at(-1)!);
    expect(await screen.findByText('Archiving their copy…')).toBeTruthy();
    finish(respond(200, { label: 'Acme · Platform Engineer', code: 'K7M4-Q9TX' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('K7M4-Q9TX suspended. Its copy is archived and the code no longer works.'));
  });

  it('Reactivate: restore or fresh, keep or a new code; sends the choice and toasts it', async () => {
    await openSection();
    fireEvent.click(screen.getByRole('tab', { name: 'Suspended (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reactivate' }));
    expect(screen.getByText('Reactivate Hooli · AI Tools Engineer?')).toBeTruthy();
    expect((screen.getByLabelText('Restore archived changes (37 saves)') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Keep M5NC-6YEF') as HTMLInputElement).checked).toBe(true);
    const issue = screen.getByLabelText(/^Issue a new code \(/) as HTMLInputElement;
    const next = /\(([^)]+)\)/.exec(issue.parentElement!.textContent!)![1];
    expect(next).toMatch(CODE);
    fireEvent.click(issue);
    fireEvent.click(screen.getAllByRole('button', { name: 'Reactivate' }).at(-1)!);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(`Hooli · AI Tools Engineer reactivated as ${next}, with its archived changes.`));
    expect(JSON.parse(String((posts()[0][1] as RequestInit).body))).toEqual({ data: 'restore', code: next });

    fireEvent.click(screen.getByRole('tab', { name: 'Suspended (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reactivate' }));
    fireEvent.click(screen.getByLabelText('Start fresh'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Reactivate' }).at(-1)!);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Hooli · AI Tools Engineer reactivated as M5NC-6YEF, on a fresh copy.'));
    expect(JSON.parse(String((posts()[1][1] as RequestInit).body))).toEqual({ data: 'fresh' });
  });

  it('a refusal from the server becomes its toast', async () => {
    fetchMock.mockImplementation(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST' ? respond(409, { error: 'slots_full' }) : respond(200, overview()),
    );
    await openSection();
    fireEvent.click(screen.getByRole('tab', { name: 'Suspended (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reactivate' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Reactivate' }).at(-1)!);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('No free slots. Suspend a code to free one.'));
  });
});

describe('the approved texts\' plurals (David, 2026-12-18)', () => {
  it('singular at 1, unchanged otherwise', async () => {
    const { DEMO_ACCESS_TEXT: T } = await import('./demo-access-text');
    expect(T.summary('20 hours ago', 1, 64, 65)).toBe('Last demo use: 20 hours ago · 1 active code · 64 of 65 slots free');
    expect(T.summary('20 hours ago', 2, 63, 65)).toBe('Last demo use: 20 hours ago · 2 active codes · 63 of 65 slots free');
    expect(T.reactivateRestore(1)).toBe('Restore archived changes (1 save)');
    expect(T.reactivateRestore(37)).toBe('Restore archived changes (37 saves)');
  });
});

describe('DemoAccessSection asks before the host’s input is discarded (A1, v2.0.11)', () => {
  const prompt = () => screen.queryByText(DISCARD_CLOSE_MESSAGE);
  const escape = () => fireEvent.keyDown(document, { key: 'Escape' });
  const backdrop = () => fireEvent.click(screen.getAllByTestId('overlay-backdrop')[0]);
  const cancel = () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  const newCodeOpen = () => screen.queryByText('New access code') !== null;
  const openNewCode = () => fireEvent.click(screen.getByRole('button', { name: '+ New code' }));

  it('New code with no label: Escape, a backdrop click and Cancel close it at once', async () => {
    await openSection();
    for (const close of [escape, backdrop, cancel]) {
      openNewCode();
      expect(newCodeOpen()).toBe(true);
      close();
      expect(prompt()).toBeNull();
      expect(newCodeOpen()).toBe(false);
    }
  });

  it('New code with a label typed: Escape, the backdrop and Cancel ask "Discard?"; Discard closes it', async () => {
    await openSection();
    openNewCode();
    fireEvent.change(screen.getByLabelText('Who is it for? (only you see this)'), { target: { value: 'Initech' } });
    escape();
    expect(prompt()).not.toBeNull();
    escape();
    expect(prompt()).toBeNull();
    expect(newCodeOpen()).toBe(true);
    backdrop();
    expect(prompt()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Keep Editing' }));
    expect(newCodeOpen()).toBe(true);
    cancel();
    expect(prompt()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(prompt()).toBeNull();
    expect(newCodeOpen()).toBe(false);
    expect(posts()).toHaveLength(0);
  });

  it('Reactivate closes at once as it opened, and asks once a choice is changed', async () => {
    await openSection();
    fireEvent.click(screen.getByRole('tab', { name: 'Suspended (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reactivate' }));
    cancel();
    expect(prompt()).toBeNull();
    expect(screen.queryByText('Reactivate Hooli · AI Tools Engineer?')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Reactivate' }));
    fireEvent.click(screen.getByLabelText('Start fresh'));
    escape();
    expect(prompt()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.queryByText('Reactivate Hooli · AI Tools Engineer?')).toBeNull();
  });

  it('Swap and Suspend hold no input: they close at once', async () => {
    await openSection();
    fireEvent.click(screen.getByRole('button', { name: 'Swap code' }));
    escape();
    expect(prompt()).toBeNull();
    expect(screen.queryByText('Give Acme · Platform Engineer a new code?')).toBeNull();
  });
});
