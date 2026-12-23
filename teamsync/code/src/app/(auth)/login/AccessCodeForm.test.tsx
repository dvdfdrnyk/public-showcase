// @vitest-environment jsdom
/**
 * Sign-in with an access code on /login (spec step 2): which ways in the form
 * offers, the code form, the confirmation page, the waiting state, and the
 * approved messages. fetch and location.assign are stubbed.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import LoginContents from './LoginContents';
import { ACCESS_CODE_TEXT, DEMO_CONFIRMATION_PARAGRAPHS, DEMO_CONFIRMATION_TEXT } from './AccessCodeForm';
import { DEMO_CODE_FAILED_MESSAGE, DEMO_CODE_INACTIVE_MESSAGE, DEMO_TOO_MANY_ATTEMPTS_MESSAGE } from '@/lib/demo';

let currentSearch = '';
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(currentSearch),
}));

const assign = vi.fn();
let fetchMock: ReturnType<typeof vi.fn>;

function respond(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
}

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, assign } });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  assign.mockReset();
  currentSearch = '';
});

function typeCode(code: string) {
  fireEvent.change(screen.getByLabelText('Access code'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Enter demo' }));
}

describe('the ways in', () => {
  it('the team app alone offers GitHub sign-in only', () => {
    render(<LoginContents />);
    expect(screen.getByRole('link', { name: /^sign in with github$/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign in with access code' })).toBeNull();
  });

  it('with the demo behind it, "Sign in with access code" opens the code form, with a way back to GitHub', () => {
    render(<LoginContents access="github+code" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with access code' }));
    expect(screen.getByLabelText('Access code')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Enter demo' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^sign in with github$/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: ACCESS_CODE_TEXT.backToGitHub }));
    expect(screen.getByRole('link', { name: /^sign in with github$/i })).toBeTruthy();
  });

  it('the demo copy offers the code form only', () => {
    render(<LoginContents access="code" />);
    expect(screen.getByLabelText('Access code')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /github/i })).toBeNull();
    expect(screen.queryByRole('button', { name: ACCESS_CODE_TEXT.backToGitHub })).toBeNull();
  });

  it('a suspended or swapped code mid-visit lands on /login with the approved message', () => {
    currentSearch = 'error=code_inactive';
    render(<LoginContents access="code" />);
    expect(screen.getByRole('alert').textContent).toContain(DEMO_CODE_INACTIVE_MESSAGE);
  });
});

/** The confirmation page's text, which shows as three paragraphs. */
async function findConfirmation(): Promise<HTMLElement> {
  const box = await screen.findByTestId('demo-confirmation');
  expect([...box.querySelectorAll('p')].map((p) => p.textContent).join(' ')).toBe(DEMO_CONFIRMATION_TEXT);
  return box;
}

describe('the confirmation page layout (David, 2026-12-20)', () => {
  it('shows the approved words exactly, as three centered paragraphs', async () => {
    fetchMock.mockImplementationOnce(() => respond(200, { ok: true }));
    render(<LoginContents access="code" />);
    typeCode('abcd-efgh');
    const box = await findConfirmation();
    const paragraphs = [...box.querySelectorAll('p')];
    expect(paragraphs.map((p) => p.textContent)).toEqual([...DEMO_CONFIRMATION_PARAGRAPHS]);
    for (const p of paragraphs) expect(p.className).toContain('text-center');
    // The approved text, word for word (spec decision 3).
    expect(DEMO_CONFIRMATION_TEXT).toBe(
      'You are about to enter a demo copy of TeamSync, not the real app. It runs on a fictional team and sample data. ' +
        "Click, edit and save anything you like: your changes stay in this access code's own copy of the demo until it " +
        'is reset. Nothing is sent to the real TeamSync, GitHub, email or AI. Some features rely on access the demo does ' +
        'not have due to the reduced scope, so they may work differently, be limited, or not work at all.',
    );
  });
});

describe('signing in with a code', () => {
  it('a good code shows the confirmation page; entering waits, then goes to /projects; the code is never in a URL', async () => {
    fetchMock.mockImplementationOnce(() => respond(200, { ok: true }));
    render(<LoginContents access="code" />);
    typeCode('abcd-efgh');
    await findConfirmation();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/auth/code', expect.objectContaining({ method: 'POST', body: JSON.stringify({ code: 'ABCD-EFGH' }) }));

    let finish: (r: Response) => void = () => undefined;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (finish = resolve)));
    fireEvent.click(screen.getByRole('button', { name: ACCESS_CODE_TEXT.confirmButton }));
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(ACCESS_CODE_TEXT.building);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/auth/code', expect.objectContaining({ body: JSON.stringify({ code: 'ABCD-EFGH', confirm: true }) }));
    finish(new Response('{"ok":true}', { status: 200 }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/projects'));
    for (const [url] of fetchMock.mock.calls) expect(String(url).toUpperCase()).not.toContain('ABCD');
  });

  it('"Go back" returns to the form with the code still there', async () => {
    fetchMock.mockImplementationOnce(() => respond(200, { ok: true }));
    render(<LoginContents access="code" />);
    typeCode('ABCD-EFGH');
    await findConfirmation();
    fireEvent.click(screen.getByRole('button', { name: ACCESS_CODE_TEXT.goBack }));
    expect((screen.getByLabelText('Access code') as HTMLInputElement).value).toBe('ABCD-EFGH');
  });

  it('shows the approved messages for a wrong code and too many attempts, and a placeholder otherwise', async () => {
    render(<LoginContents access="code" />);
    fetchMock.mockImplementationOnce(() => respond(401, { error: DEMO_CODE_FAILED_MESSAGE }));
    typeCode('ZZZZ-ZZZZ');
    expect((await screen.findByRole('alert')).textContent).toBe(DEMO_CODE_FAILED_MESSAGE);

    fetchMock.mockImplementationOnce(() => respond(429, { error: DEMO_TOO_MANY_ATTEMPTS_MESSAGE }));
    typeCode('ZZZZ-ZZZZ');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(DEMO_TOO_MANY_ATTEMPTS_MESSAGE));

    fetchMock.mockImplementationOnce(() => respond(500, { error: 'some internal detail' }));
    typeCode('ZZZZ-ZZZZ');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(ACCESS_CODE_TEXT.failed));

    fetchMock.mockImplementationOnce(() => Promise.reject(new Error('offline')));
    typeCode('ZZZZ-ZZZZ');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(ACCESS_CODE_TEXT.failed));
  });

  it('a failed sign-in after the confirmation returns to the form with the message', async () => {
    fetchMock.mockImplementationOnce(() => respond(200, { ok: true }));
    fetchMock.mockImplementationOnce(() => respond(503, { error: 'busy' }));
    render(<LoginContents access="code" />);
    typeCode('ABCD-EFGH');
    await findConfirmation();
    fireEvent.click(screen.getByRole('button', { name: ACCESS_CODE_TEXT.confirmButton }));
    expect((await screen.findByRole('alert')).textContent).toBe(ACCESS_CODE_TEXT.failed);
    expect(screen.getByLabelText('Access code')).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('the code field formats what is typed or pasted', () => {
  function field(): HTMLInputElement {
    return screen.getByLabelText('Access code') as HTMLInputElement;
  }

  function paste(input: HTMLInputElement, text: string) {
    fireEvent.paste(input, { clipboardData: { getData: () => text } });
  }

  it('holds at most the 9 characters of XXXX-XXXX', () => {
    render(<LoginContents access="code" />);
    expect(field().maxLength).toBe(9);
  });

  it('typing upper-cases, drops anything but letters and digits, and puts the hyphen after the fourth', () => {
    render(<LoginContents access="code" />);
    fireEvent.change(field(), { target: { value: 'ab' } });
    expect(field().value).toBe('AB');
    fireEvent.change(field(), { target: { value: 'abcd' } });
    expect(field().value).toBe('ABCD');
    fireEvent.change(field(), { target: { value: 'abcde' } });
    expect(field().value).toBe('ABCD-E');
    fireEvent.change(field(), { target: { value: 'ab cd_ef!gh' } });
    expect(field().value).toBe('ABCD-EFGH');
    fireEvent.change(field(), { target: { value: 'ABCD-EFGHJ' } });
    expect(field().value).toBe('ABCD-EFGH');
  });

  it('a pasted " abcd efgh" (leading space, 10 characters) becomes ABCD-EFGH, not a cut-short code', () => {
    render(<LoginContents access="code" />);
    paste(field(), ' abcd efgh');
    expect(field().value).toBe('ABCD-EFGH');
  });

  it('a paste replaces the selection and keeps at most 8 code characters', () => {
    render(<LoginContents access="code" />);
    fireEvent.change(field(), { target: { value: 'abcd' } });
    field().setSelectionRange(0, 4);
    paste(field(), 'wxyz-2345-6789');
    expect(field().value).toBe('WXYZ-2345');
  });

  it('the formatted code is what is sent', async () => {
    fetchMock.mockImplementationOnce(() => respond(200, { ok: true }));
    render(<LoginContents access="code" />);
    paste(field(), '  wxyz 2345 ');
    fireEvent.click(screen.getByRole('button', { name: 'Enter demo' }));
    await findConfirmation();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/auth/code', expect.objectContaining({ body: JSON.stringify({ code: 'WXYZ-2345' }) }));
  });
});
