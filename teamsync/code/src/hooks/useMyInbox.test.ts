// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useMyInbox } from './useMyInbox';

const json401 = (error: string) =>
  new Response(JSON.stringify({ error }), { status: 401, headers: { 'Content-Type': 'application/json' } });

afterEach(() => vi.restoreAllMocks());

describe('useMyInbox: what a 401 means', () => {
  it("maps no_github_token to 'no_github' (signing in again would not help)", async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(json401('no_github_token'));
    const { result } = renderHook(() => useMyInbox());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe('no_github');
  });

  it("keeps 'session_expired' for any other 401", async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(json401('session_expired'));
    const { result } = renderHook(() => useMyInbox());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBe('session_expired');
  });
});
