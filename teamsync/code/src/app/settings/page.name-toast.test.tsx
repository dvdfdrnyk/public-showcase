// @vitest-environment jsdom
/**
 * Settings → Profile (N6): a save the server refuses over the name shows a
 * sentence, never a raw code; a saved name shows the stored (normalized) form.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';

vi.mock('@/lib/actions/machine-opt-in', () => ({ setMachineAccessOptIn: vi.fn(async () => undefined) }));

const ME = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', role: 'member', name: 'Jane Doe' };
const respond = (status: number, body: unknown) =>
  ({ ok: status < 300, status, headers: new Headers(), json: async () => body }) as unknown as Response;

let patchAnswer: Response;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/auth/me') return respond(200, { user: ME });
    if (url === `/api/accounts/${ME._id}` && init?.method === 'PATCH') return patchAnswer;
    if (url === `/api/accounts/${ME._id}`) return respond(200, { account: { ...ME, tag_color: '#3B82F6', avatar_url: null } });
    if (url === '/api/accounts') return respond(200, { accounts: [] });
    return respond(200, {});
  });
  vi.stubGlobal('fetch', fetchMock);
  // jsdom has no matchMedia; the page asks it whether the app is installed.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function saveName(name: string) {
  const { default: SettingsPage } = await import('./page');
  render(<SettingsPage />);
  const input = (await screen.findByDisplayValue('Jane Doe')) as HTMLInputElement;
  fireEvent.change(input, { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }));
  return input;
}

describe('Settings profile save: name refusals', () => {
  it('a 409 shows "Another member already uses this name."', async () => {
    patchAnswer = respond(409, { error: 'name_taken', message: 'Another member already uses this name.' });
    await saveName('Taken Name');
    expect(await screen.findByText('Another member already uses this name.')).toBeTruthy();
    expect(screen.queryByText(/name_taken|409/)).toBeNull();
  });

  it('a 400 over invisible characters says so', async () => {
    patchAnswer = respond(400, {
      error: 'name_invisible_characters',
      message: 'Names cannot contain control or invisible formatting characters.',
    });
    await saveName('Jane\u202EeoD');
    expect(await screen.findByText('Names cannot contain control or invisible formatting characters.')).toBeTruthy();
    expect(screen.queryByText(/name_invisible_characters/)).toBeNull();
  });

  it('any other refusal keeps the general sentence', async () => {
    patchAnswer = respond(400, { error: 'name must be a non-empty string of 100 characters or fewer' });
    await saveName('x');
    expect(await screen.findByText('Could not save profile.')).toBeTruthy();
  });

  it('a saved name shows as the server stored it', async () => {
    patchAnswer = respond(200, { account: { ...ME, name: 'Jane Doe', tag_color: '#3B82F6', avatar_url: null } });
    const input = await saveName('  Ｊａｎｅ   Doe ');
    expect(await screen.findByText('Profile saved.')).toBeTruthy();
    await waitFor(() => expect(input.value).toBe('Jane Doe'));
  });
});
