// @vitest-environment jsdom
/**
 * Settings → Profile, Notifications and Preload: every field takes its limit
 * from lib/limits.ts, the avatar upload refuses what the upload route would
 * before sending it, and an avatar URL the server would refuse is not sent.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { IMAGE_TOO_LARGE, UNSUPPORTED_IMAGE } from '@/lib/upload-error';

vi.mock('@/lib/actions/machine-opt-in', () => ({ setMachineAccessOptIn: vi.fn(async () => undefined) }));

const ME = { _id: 'aaaaaaaaaaaaaaaaaaaaaaaa', role: 'member', name: 'Jane Doe' };
const respond = (status: number, body: unknown) =>
  ({ ok: status < 300, status, headers: new Headers(), json: async () => body }) as unknown as Response;

let fetchMock: ReturnType<typeof vi.fn>;
/** The account's stored avatar_url, as GET /api/accounts/:id answers. */
let storedAvatar: string | null = null;

beforeEach(() => {
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/auth/me') return respond(200, { user: ME });
    if (url === `/api/accounts/${ME._id}` && init?.method === 'PATCH') return respond(200, { account: { ...ME } });
    if (url === `/api/accounts/${ME._id}`) return respond(200, { account: { ...ME, tag_color: '#3B82F6', avatar_url: storedAvatar } });
    if (url === '/api/accounts') return respond(200, { accounts: [] });
    if (url === '/api/files') return respond(200, { url: '/api/files/bbbbbbbbbbbbbbbbbbbbbbbb' });
    return respond(200, {});
  });
  vi.stubGlobal('fetch', fetchMock);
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
  storedAvatar = null;
});

async function renderSettings() {
  const { default: SettingsPage } = await import('./page');
  const view = render(<SettingsPage />);
  await screen.findByDisplayValue('Jane Doe');
  return view;
}

const patches = () => fetchMock.mock.calls.filter(([url, init]) => url === `/api/accounts/${ME._id}` && init?.method === 'PATCH');
const uploads = () => fetchMock.mock.calls.filter(([url]) => url === '/api/files');

describe('Settings field limits', () => {
  it('profile: name 64, tag colour 7 (#rrggbb), avatar URL 512, avatar file png/jpeg/gif/webp', async () => {
    const { container } = await renderSettings();
    expect((screen.getByPlaceholderText('Your name') as HTMLInputElement).maxLength).toBe(64);
    // Tag colour: 7, held in code rather than maxLength (E1, v2.0.11; the E1 tests below).
    const color = screen.getByPlaceholderText('#6b7280') as HTMLInputElement;
    expect(color.hasAttribute('maxlength')).toBe(false);
    fireEvent.change(color, { target: { value: '#3E7FD6FF' } });
    expect(color.value).toBe('#3E7FD6');
    expect((screen.getByPlaceholderText('Or paste a URL…') as HTMLInputElement).maxLength).toBe(512);
    expect(container.querySelector('input[type="file"]')?.getAttribute('accept')).toBe('image/png,image/jpeg,image/gif,image/webp');
  });

  it('notifications and preload: digest hour 1–12, minute 0–59, max projects 1–50, whole numbers', async () => {
    const { container } = await renderSettings();
    const numbers = [...container.querySelectorAll('input[type="number"]')].map((el) => [
      el.getAttribute('min'),
      el.getAttribute('max'),
      el.getAttribute('step'),
    ]);
    expect(numbers).toEqual([
      ['1', '12', '1'],
      ['0', '59', '1'],
      ['1', '50', '1'],
    ]);
    // The preload range the field takes is the one its hint states.
    expect(screen.getByText('How many to warm per run (1–50).')).toBeTruthy();
  });
});

describe('Settings avatar', () => {
  function pick(container: HTMLElement, file: File) {
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
  }

  it('a picture over 5 MB is refused before it is sent, with the upload route\'s sentence', async () => {
    const { container } = await renderSettings();
    const big = new File(['x'], 'big.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 5_000_001 });
    pick(container, big);
    expect(await screen.findByText(IMAGE_TOO_LARGE)).toBeTruthy();
    expect(uploads()).toHaveLength(0);
  });

  it('an SVG is refused before it is sent', async () => {
    const { container } = await renderSettings();
    pick(container, new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' }));
    expect(await screen.findByText(UNSUPPORTED_IMAGE)).toBeTruthy();
    expect(uploads()).toHaveLength(0);
  });

  it('a picture of exactly 5 MB is uploaded', async () => {
    const { container } = await renderSettings();
    const ok = new File(['x'], 'ok.png', { type: 'image/png' });
    Object.defineProperty(ok, 'size', { value: 5_000_000 });
    pick(container, ok);
    await waitFor(() => expect(uploads()).toHaveLength(1));
  });

  it.each([
    'https://example.com/me.png',
    'http://avatars.githubusercontent.com/u/1',
    'data:image/png;base64,AAAA',
    'javascript:alert(1)',
    '/api/files/not-an-id',
    `https://avatars.githubusercontent.com/u/1?${'v'.repeat(512)}`,
  ])('an avatar URL the server refuses (%s) is not sent: "Could not save profile."', async (url) => {
    await renderSettings();
    fireEvent.change(screen.getByPlaceholderText('Or paste a URL…'), { target: { value: url } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }));
    expect(await screen.findByText('Could not save profile.')).toBeTruthy();
    expect(patches()).toHaveLength(0);
  });

  it.each(['https://avatars.githubusercontent.com/u/12345?v=4', '/api/files/bbbbbbbbbbbbbbbbbbbbbbbb'])(
    'an allowed avatar URL (%s) is saved',
    async (url) => {
      await renderSettings();
      fireEvent.change(screen.getByPlaceholderText('Or paste a URL…'), { target: { value: url } });
      fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }));
      await waitFor(() => expect(patches()).toHaveLength(1));
      expect(JSON.parse(String(patches()[0][1]?.body)).avatar_url).toBe(url);
    },
  );
});

describe('Settings avatar: remove and unchanged', () => {
  it('Remove then Save sends avatar_url null, so the server clears the picture', async () => {
    storedAvatar = '/api/files/bbbbbbbbbbbbbbbbbbbbbbbb';
    await renderSettings();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    const body = JSON.parse(String(patches()[0][1]?.body));
    expect('avatar_url' in body).toBe(true);
    expect(body.avatar_url).toBeNull();
  });

  it('an unchanged stored picture is sent as it is, even one the rule would refuse if new', async () => {
    storedAvatar = 'https://example.com/old.png';
    await renderSettings();
    fireEvent.change(screen.getByDisplayValue('Jane Doe'), { target: { value: 'Jane Q Doe' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }));
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(JSON.parse(String(patches()[0][1]?.body)).avatar_url).toBe('https://example.com/old.png');
    expect(screen.queryByText('Could not save profile.')).toBeNull();
  });

  it('changing that picture to another refused one is still refused before sending', async () => {
    storedAvatar = 'https://example.com/old.png';
    await renderSettings();
    fireEvent.change(screen.getByPlaceholderText('Or paste a URL…'), { target: { value: 'https://example.com/new.png' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Profile' }));
    expect(await screen.findByText('Could not save profile.')).toBeTruthy();
    expect(patches()).toHaveLength(0);
  });
});

describe('Settings upload errors never show a code', () => {
  it('a route answer that is not a plain sentence shows the upload fallback', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockImplementation(async (url: string) => {
      if (url === '/api/auth/me') return respond(200, { user: ME });
      if (url === `/api/accounts/${ME._id}`) return respond(200, { account: { ...ME, tag_color: '#3B82F6', avatar_url: null } });
      if (url === '/api/files') return respond(400, { error: 'file field missing' });
      return respond(200, {});
    });
    const { container } = await renderSettings();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } });
    expect(await screen.findByText('Image upload failed. Try again.')).toBeTruthy();
    expect(screen.queryByText(/file field missing/)).toBeNull();
  });
});

describe('E1 (v2.0.11): the tag colour field keeps a hex typed, pasted or filled in, and saves it', () => {
  const field = () => screen.getByPlaceholderText('#6b7280') as HTMLInputElement;
  const save = () => fireEvent.click(screen.getByRole('button', { name: /save profile/i }));
  const sentColor = () => JSON.parse(String((patches().at(-1)![1] as RequestInit).body)).tag_color;

  it('typed over the stored colour, one key at a time', async () => {
    await renderSettings();
    let typed = '';
    for (const key of '#3E7FD6') {
      typed += key;
      fireEvent.change(field(), { target: { value: typed } });
    }
    expect(field().value).toBe('#3E7FD6');
    save();
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(sentColor()).toBe('#3E7FD6');
  });

  it('pasted over the selection, with the spaces a copy can bring dropped', async () => {
    await renderSettings();
    field().select();
    fireEvent.paste(field(), { clipboardData: { getData: () => ' #3E7FD6 \n' } });
    fireEvent.change(field(), { target: { value: ' #3E7FD6 ' } });
    expect(field().value).toBe('#3E7FD6');
    save();
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(sentColor()).toBe('#3E7FD6');
  });

  it('filled in by a program in one step', async () => {
    await renderSettings();
    const input = field();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '#3E7FD6');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(field().value).toBe('#3E7FD6');
    save();
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(sentColor()).toBe('#3E7FD6');
  });

  it('an invalid value is sent as before, and the server’s refusal says the profile was not saved', async () => {
    await renderSettings();
    const answer = fetchMock.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      init?.method === 'PATCH' ? respond(400, { error: 'tag_color must be a hex colour like #3B82F6' }) : answer(url, init),
    );
    fireEvent.change(field(), { target: { value: '#3E7' } });
    save();
    await screen.findByText('Could not save profile.');
    expect(sentColor()).toBe('#3E7');
  });
});
