// @vitest-environment jsdom
/**
 * Tests for LoginContents.tsx — the /login client form (E-03 session-expired UX).
 *
 * Covers the dismissible error banner and, critically, that `return_to` is
 * still threaded through the GitHub-OAuth sign-in action so a re-authed user
 * lands back where they were bounced from.
 *
 * next/navigation's useSearchParams is stubbed (mirrors the ProjectForm.test.tsx
 * convention) via a mutable `currentSearch` so each test controls the URL query.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import LoginContents from './LoginContents';

// Mutable query string the stubbed useSearchParams reads from. Set it BEFORE
// each render. useSearchParams returns a URLSearchParams-shaped object, so a
// real URLSearchParams satisfies the .get('error') / .get('return_to') calls.
let currentSearch = '';
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(currentSearch),
}));

function renderWith(search: string) {
  currentSearch = search;
  return render(<LoginContents />);
}

// The primary CTA (not the "different account" escape hatch). Anchored regex
// so it does NOT also match "Sign in with a different GitHub account →".
function signInLink() {
  return screen.getByRole('link', { name: /^sign in with github$/i });
}
function differentAccountLink() {
  return screen.getByRole('link', { name: /different github account/i });
}

afterEach(() => {
  cleanup();
  currentSearch = '';
});

describe('LoginContents — session-expired banner (E-03)', () => {
  it('renders the session-expired banner when error=session_expired', () => {
    renderWith('error=session_expired');
    const banner = screen.getByRole('alert');
    expect(banner.textContent).toMatch(/session has expired/i);
  });

  it('gives a host-denied account its own reason, not the GitHub org-membership text', () => {
    renderWith('error=access_denied');
    const denied = screen.getByRole('alert').textContent ?? '';
    expect(denied).not.toMatch(/organization/i);
    cleanup();
    renderWith('error=denied');
    expect(screen.getByRole('alert').textContent).toMatch(/organization/i);
  });

  it('renders no banner when there is no error param', () => {
    renderWith('');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('renders no banner for an unknown error code', () => {
    renderWith('error=totally_unknown_code');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('dismiss hides the banner without a reload', () => {
    renderWith('error=session_expired');
    expect(screen.getByRole('alert')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));

    expect(screen.queryByRole('alert')).toBeNull();
    // The sign-in flow survives dismissal — the CTA is still present.
    expect(signInLink()).toBeTruthy();
  });
});

describe('LoginContents — return_to preservation', () => {
  it('threads return_to into the sign-in action alongside session_expired', () => {
    renderWith('error=session_expired&return_to=/projects/abc123');

    // Banner shows AND return_to rides through the OAuth start URL, URL-encoded.
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(signInLink().getAttribute('href')).toBe(
      '/api/auth/github/start?return_to=%2Fprojects%2Fabc123',
    );
    // The account-switch escape hatch preserves it too.
    expect(differentAccountLink().getAttribute('href')).toBe(
      '/api/auth/github/start?force_logout=1&return_to=%2Fprojects%2Fabc123',
    );
  });

  it('return_to survives dismissing the banner', () => {
    renderWith('error=session_expired&return_to=/projects/abc123');
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(signInLink().getAttribute('href')).toBe(
      '/api/auth/github/start?return_to=%2Fprojects%2Fabc123',
    );
  });

  it('omits return_to from the sign-in action when absent', () => {
    renderWith('');
    expect(signInLink().getAttribute('href')).toBe('/api/auth/github/start');
    expect(differentAccountLink().getAttribute('href')).toBe(
      '/api/auth/github/start?force_logout=1',
    );
  });
});

describe('LoginContents — the demo copy\'s code form', () => {
  it('hides an earlier "no longer active" notice once a new code is sent to be checked', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }) as unknown as Response);
    vi.stubGlobal('fetch', fetchMock);
    try {
      currentSearch = 'error=code_inactive';
      render(<LoginContents access="code" />);
      expect(screen.getByRole('alert').textContent).toMatch(/no longer active/i);
      fireEvent.change(screen.getByLabelText(/access code/i), { target: { value: 'K7M4-Q9TX' } });
      fireEvent.submit(screen.getByLabelText(/access code/i).closest('form')!);
      expect(screen.queryByText(/no longer active/i)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('LoginContents — DEMO SIGN IN on the team app\'s access-code steps (David, 2026-12-20)', () => {
  const subtitle = () => screen.getByTestId('sign-in-subtitle').textContent;

  it('says Demo sign in on the code, the confirmation and the wait, and Sign in on the GitHub view', async () => {
    // The check answers; the confirm never does, holding the wait.
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      String(init?.body).includes('"confirm":true')
        ? new Promise<Response>(() => {})
        : ({ ok: true, status: 200, json: async () => ({ ok: true }) } as unknown as Response),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      currentSearch = '';
      render(<LoginContents access="github+code" />);
      expect(subtitle()).toBe('Sign in');

      fireEvent.click(screen.getByRole('button', { name: 'Sign in with access code' }));
      expect(subtitle()).toBe('Demo sign in');

      fireEvent.change(screen.getByLabelText(/access code/i), { target: { value: 'K7M4-Q9TX' } });
      fireEvent.submit(screen.getByLabelText(/access code/i).closest('form')!);
      await screen.findByText('Before you enter');
      expect(subtitle()).toBe('Demo sign in');

      fireEvent.click(screen.getByRole('button', { name: 'Continue to the demo' }));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(subtitle()).toBe('Demo sign in');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('goes back to Sign in with the GitHub view', () => {
    currentSearch = '';
    render(<LoginContents access="github+code" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with access code' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to GitHub sign-in' }));
    expect(subtitle()).toBe('Sign in');
    expect(signInLink()).toBeTruthy();
  });

  it('leaves the GitHub-only sign-in and the demo copy\'s own sign-in (with its pill) at Sign in', () => {
    currentSearch = '';
    render(<LoginContents access="github" />);
    expect(subtitle()).toBe('Sign in');
    cleanup();
    render(<LoginContents access="code" />);
    expect(subtitle()).toBe('Sign in');
    expect(screen.getByTestId('demo-wordmark-pill')).toBeTruthy();
  });
});
