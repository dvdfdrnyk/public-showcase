// @vitest-environment jsdom
/**
 * Settings → Email failures: the recipient filter holds at most an email
 * address (254 characters) and asks the server once typing pauses, not once
 * per keystroke.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { EmailFailuresPanel, RECIPIENT_DEBOUNCE_MS } from './EmailFailuresPanel';

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ events: [], suppression_by_recipient: {} }) }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function recipientField(): HTMLInputElement {
  return screen.getByPlaceholderText('user@example.com') as HTMLInputElement;
}

function requestedRecipients(): (string | null)[] {
  return fetchMock.mock.calls.map(([url]) => new URL(String(url), 'http://x').searchParams.get('recipient'));
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('EmailFailuresPanel recipient filter', () => {
  it('holds at most 254 characters', async () => {
    render(<EmailFailuresPanel />);
    await flush();
    expect(recipientField().maxLength).toBe(254);
  });

  it('sends one request after typing pauses, not one per keystroke', async () => {
    render(<EmailFailuresPanel />);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1); // the first load
    for (const value of ['a', 'al', 'ali', 'alice@x.io']) {
      fireEvent.change(recipientField(), { target: { value } });
      await act(async () => {
        vi.advanceTimersByTime(100);
      });
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(RECIPIENT_DEBOUNCE_MS);
    });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(requestedRecipients()).toEqual([null, 'alice@x.io']);
  });

  it('Refresh uses what is typed now, without waiting', async () => {
    render(<EmailFailuresPanel />);
    await flush();
    fireEvent.change(recipientField(), { target: { value: ' bob@x.io ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await flush();
    expect(requestedRecipients()).toEqual([null, 'bob@x.io']);
    // The pause that follows asks nothing new.
    await act(async () => {
      vi.advanceTimersByTime(RECIPIENT_DEBOUNCE_MS * 2);
    });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
