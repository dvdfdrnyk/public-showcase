import { describe, it, expect, vi } from 'vitest';
import { registerSSE, unregisterSSE, pushInvalidation, streamCount, MAX_STREAMS_PER_ACCOUNT, EVICTED_MESSAGE } from './sse';

function fakeController() {
  return { enqueue: vi.fn(), close: vi.fn() } as unknown as ReadableStreamDefaultController<Uint8Array> & {
    enqueue: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
  };
}

describe('SSE registry', () => {
  it('holds at most MAX_STREAMS_PER_ACCOUNT streams per account, closing the oldest', () => {
    const streams = Array.from({ length: MAX_STREAMS_PER_ACCOUNT + 2 }, fakeController);
    for (const s of streams) registerSSE('acct-cap', s);
    expect(streamCount('acct-cap')).toBe(MAX_STREAMS_PER_ACCOUNT);
    expect(streams[0].close).toHaveBeenCalled();
    expect(streams[1].close).toHaveBeenCalled();
    expect(streams[2].close).not.toHaveBeenCalled();
    // An evicted stream is told to stop, and not to reconnect for a day, so
    // the browser's automatic reconnect can't evict the next tab in a loop.
    const sent = new TextDecoder().decode(streams[0].enqueue.mock.calls[0][0] as Uint8Array);
    expect(sent).toBe(EVICTED_MESSAGE);
    expect(sent).toMatch(/^retry: 86400000\n/);
    expect(sent).toContain('event: evicted\n');
    unregisterSSE('acct-cap');
    expect(streamCount('acct-cap')).toBe(0);
  });

  it('signs out every open tab of a suspended account, and forgets a closed stream', () => {
    const a = fakeController();
    const b = fakeController();
    registerSSE('acct-tabs', a);
    registerSSE('acct-tabs', b);
    pushInvalidation('acct-tabs');
    expect(a.enqueue).toHaveBeenCalledTimes(1);
    expect(b.enqueue).toHaveBeenCalledTimes(1);

    unregisterSSE('acct-tabs', a);
    expect(streamCount('acct-tabs')).toBe(1);
    b.enqueue.mockImplementation(() => {
      throw new Error('closed');
    });
    pushInvalidation('acct-tabs');
    expect(streamCount('acct-tabs')).toBe(0);
  });
});
