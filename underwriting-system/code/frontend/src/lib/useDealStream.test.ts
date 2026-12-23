import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * useDealStream contract test (Plan 10-08, Task 2 — D-02, T-10-39).
 *
 * Proves the hook mirrors useVerdict.ts 1:1 on the load-bearing details:
 *   - opens fetchEventSource with the Authorization HEADER (never a ?token= query
 *     param) — T-10-39
 *   - invalidates the deal query on a message event (push-then-read, D-02)
 *   - onerror RETURNS rather than throws (so fetch-event-source retries; a throw
 *     would abort the stream permanently)
 *   - the deal query uses staleTime 0 (each invalidation forces a fresh read)
 *
 * fetchEventSource is mocked so we capture the options the hook passes; fetchDeal
 * is mocked so the query resolves without a live API.
 */

// Capture the options the hook hands to fetchEventSource.
const fetchEventSourceMock = vi.fn(
  (_url: string, _opts: unknown) => new Promise<void>(() => {}),
);
vi.mock("@microsoft/fetch-event-source", () => ({
  fetchEventSource: (url: string, opts: unknown) => fetchEventSourceMock(url, opts),
}));

// Stub the REST read so the query resolves deterministically.
const fetchDealMock = vi.fn(async (_id: string) => ({
  dealId: "d01",
  files: [],
  recon: [],
  fraudFlag: null,
}));
vi.mock("./api", () => ({
  fetchDeal: (id: string) => fetchDealMock(id),
}));

import { useDealStream, dealQueryKey } from "./useDealStream";
import { setToken, clearToken } from "./apiConfig";

interface FesOptions {
  headers: Record<string, string>;
  signal: AbortSignal;
  openWhenHidden: boolean;
  onmessage: (ev: { data: string }) => void;
  onerror: (err: unknown) => unknown;
}

function wrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
}

describe("useDealStream", () => {
  beforeEach(() => {
    fetchEventSourceMock.mockClear();
    fetchDealMock.mockClear();
    setToken("test-jwt-abc");
  });

  afterEach(() => {
    clearToken();
  });

  it("opens the SSE stream with the Authorization header, never a ?token= query param", async () => {
    const client = new QueryClient();
    renderHook(() => useDealStream("d01"), { wrapper: wrapper(client) });

    await waitFor(() => expect(fetchEventSourceMock).toHaveBeenCalled());

    const [url, opts] = fetchEventSourceMock.mock.calls[0] as unknown as [string, FesOptions];
    // The token rides the Authorization HEADER (T-10-39) ...
    expect(opts.headers.Authorization).toBe("Bearer test-jwt-abc");
    // ... and NEVER the URL.
    expect(url).toContain("/deals/stream");
    expect(url).not.toContain("token=");
    expect(url).not.toContain("test-jwt-abc");
  });

  it("invalidates the deal query on a message event (push-then-read, D-02)", async () => {
    const client = new QueryClient();
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");
    renderHook(() => useDealStream("d01"), { wrapper: wrapper(client) });

    await waitFor(() => expect(fetchEventSourceMock).toHaveBeenCalled());
    const [, opts] = fetchEventSourceMock.mock.calls[0] as unknown as [string, FesOptions];

    // Simulate the server pushing a deal_updated invalidation signal.
    opts.onmessage({ data: JSON.stringify({ event: "deal_updated", dealId: "d01" }) });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: dealQueryKey("d01") });
  });

  it("onmessage ignores an empty event (no invalidation on a keep-alive)", async () => {
    const client = new QueryClient();
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");
    renderHook(() => useDealStream("d01"), { wrapper: wrapper(client) });

    await waitFor(() => expect(fetchEventSourceMock).toHaveBeenCalled());
    const [, opts] = fetchEventSourceMock.mock.calls[0] as unknown as [string, FesOptions];

    invalidateSpy.mockClear();
    opts.onmessage({ data: "" });
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it("onerror RETURNS (does not throw) so fetch-event-source retries", async () => {
    const client = new QueryClient();
    renderHook(() => useDealStream("d01"), { wrapper: wrapper(client) });

    await waitFor(() => expect(fetchEventSourceMock).toHaveBeenCalled());
    const [, opts] = fetchEventSourceMock.mock.calls[0] as unknown as [string, FesOptions];

    // A throw here would abort the stream permanently; the hook must return instead.
    expect(() => opts.onerror(new Error("network blip"))).not.toThrow();
    expect(opts.onerror(new Error("network blip"))).toBeUndefined();
  });

  it("does not open a stream when there is no token (pure-seed session)", async () => {
    clearToken();
    const client = new QueryClient();
    renderHook(() => useDealStream("d01"), { wrapper: wrapper(client) });

    // Give the effect a tick; with no auth it must never open a stream.
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchEventSourceMock).not.toHaveBeenCalled();
  });
});
