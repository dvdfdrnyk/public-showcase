// @vitest-environment jsdom
/**
 * Settings → Profile, v2.0.10:
 * - row 2c, Q4: "Randomize color" draws from the same pool as new members and
 *   demo visitors: hsl(h 65% 58%) as hex, at least TAG_HUE_MIN_GAP degrees
 *   from the rest of the team's hues;
 * - row 2b: a saved profile is announced, so the header updates at once.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { hexToHsl } from '@/lib/color';
import { TAG_HUE_MIN_GAP, hueDistance, tagHue } from '@/lib/tag-colors';
import { PROFILE_UPDATED_EVENT, type ProfileUpdate } from '@/lib/profile-events';

vi.mock('@/lib/actions/machine-opt-in', () => ({ setMachineAccessOptIn: vi.fn(async () => undefined) }));

const ME = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', role: 'member', name: 'Jane Doe' };
const TEAM = ['#10B981', '#3B82F6', '#F59E0B', '#8B5CF6', '#EC4899'];
const respond = (status: number, body: unknown) =>
  ({ ok: status < 300, status, headers: new Headers(), json: async () => body }) as unknown as Response;

let patchAnswer: Response;

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/auth/me') return respond(200, { user: ME });
      if (url === `/api/accounts/${ME._id}` && init?.method === 'PATCH') return patchAnswer;
      if (url === `/api/accounts/${ME._id}`) return respond(200, { account: { ...ME, tag_color: '#A39C8F', avatar_url: null } });
      if (url === '/api/accounts') {
        return respond(200, {
          accounts: [
            { _id: ME._id, name: ME.name, tag_color: '#A39C8F' },
            ...TEAM.map((tag_color, i) => ({ _id: `b${i}`, name: `Member ${i}`, tag_color })),
          ],
        });
      }
      return respond(200, {});
    }),
  );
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

async function renderSettings() {
  const { default: SettingsPage } = await import('./page');
  render(<SettingsPage />);
  const colorInput = (await screen.findByDisplayValue('#A39C8F')) as HTMLInputElement;
  // The roster loads after the profile.
  await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/accounts'));
  await new Promise((resolve) => setTimeout(resolve, 0));
  return colorInput;
}

describe('Randomize color (row 2c, Q4)', () => {
  it('gives hsl(h 65% 58%) as hex, clear of the team\'s hues', async () => {
    const colorInput = await renderSettings();
    const teamHues = TEAM.map((c) => tagHue(c)!);
    for (let i = 0; i < 40; i++) {
      fireEvent.click(screen.getByTitle('Randomize color'));
      const color = colorInput.value;
      expect(color).toMatch(/^#[0-9A-F]{6}$/);
      const hsl = hexToHsl(color)!;
      expect(Math.abs(hsl.s - 65), color).toBeLessThan(1);
      expect(Math.abs(hsl.l - 58), color).toBeLessThan(0.5);
      expect(Math.min(...teamHues.map((h) => hueDistance(h, hsl.h))), color).toBeGreaterThan(TAG_HUE_MIN_GAP - 0.5);
    }
  });
});

describe('a saved profile reaches the header (row 2b)', () => {
  it('announces the saved name, color and picture', async () => {
    const heard: ProfileUpdate[] = [];
    const listener = (e: Event) => heard.push((e as CustomEvent<ProfileUpdate>).detail);
    window.addEventListener(PROFILE_UPDATED_EVENT, listener);
    try {
      patchAnswer = respond(200, { account: { ...ME, name: 'Jane Doe', tag_color: '#3EB489', avatar_url: null } });
      const colorInput = await renderSettings();
      fireEvent.change(colorInput, { target: { value: '#3EB489' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }));
      await waitFor(() => expect(heard).toHaveLength(1));
      expect(heard[0]).toEqual({ name: 'Jane Doe', tag_color: '#3EB489', avatar_url: null });
    } finally {
      window.removeEventListener(PROFILE_UPDATED_EVENT, listener);
    }
  });

  it('announces nothing when the save is refused', async () => {
    const heard: ProfileUpdate[] = [];
    const listener = (e: Event) => heard.push((e as CustomEvent<ProfileUpdate>).detail);
    window.addEventListener(PROFILE_UPDATED_EVENT, listener);
    try {
      patchAnswer = respond(400, { error: 'bad' });
      await renderSettings();
      fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }));
      expect(await screen.findByText('Could not save profile.')).toBeTruthy();
      expect(heard).toEqual([]);
    } finally {
      window.removeEventListener(PROFILE_UPDATED_EVENT, listener);
    }
  });
});
