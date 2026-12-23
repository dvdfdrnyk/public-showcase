// In-process SSE connection registry — works for single-process dev/prod deployments.
import { registerProcessMap } from '@/lib/process-maps';
// For multi-instance deployments, replace with Redis pub/sub.

type Controller = ReadableStreamDefaultController<Uint8Array>;

/** Open streams one account may hold (tabs, devices); opening another closes the oldest. */
export const MAX_STREAMS_PER_ACCOUNT = 5;

const connections = registerProcessMap('sse.connections', 'off-in-demo', new Map<string, Set<Controller>>());

/**
 * Sent to a stream closed by the cap. A browser EventSource reconnects on its
 * own a few seconds after the server closes a stream, and that reconnect would
 * close the next oldest tab's stream, and so on in a loop once an account has
 * more tabs open than the cap. The `evicted` event tells the client to stop
 * (AppShell closes its EventSource), and `retry` makes a client without that
 * handler (an older cached page) wait a day before trying again. The evicted
 * tab still notices a revoked session on its next focus check.
 */
export const EVICTED_MESSAGE = 'retry: 86400000\nevent: evicted\ndata: {}\n\n';
const evicted = new TextEncoder().encode(EVICTED_MESSAGE);

export function registerSSE(accountId: string, controller: Controller) {
  const streams = connections.get(accountId) ?? new Set<Controller>();
  streams.add(controller);
  connections.set(accountId, streams);
  // Bounded: a script can't hold an unbounded number of sockets open.
  while (streams.size > MAX_STREAMS_PER_ACCOUNT) {
    const oldest = streams.values().next().value as Controller;
    streams.delete(oldest);
    try {
      oldest.enqueue(evicted);
      oldest.close();
    } catch {
      // already closed
    }
  }
}

/** Forgets one stream, or every stream of the account when none is named. */
export function unregisterSSE(accountId: string, controller?: Controller) {
  const streams = connections.get(accountId);
  if (!streams) return;
  if (controller) streams.delete(controller);
  else streams.clear();
  if (streams.size === 0) connections.delete(accountId);
}

/** Open streams for an account (for tests and the cap). */
export function streamCount(accountId: string): number {
  return connections.get(accountId)?.size ?? 0;
}

export function pushInvalidation(accountId: string) {
  const streams = connections.get(accountId);
  if (!streams) return;
  const message = new TextEncoder().encode('event: invalidate\ndata: {}\n\n');
  for (const controller of [...streams]) {
    try {
      controller.enqueue(message);
    } catch {
      streams.delete(controller);
    }
  }
  if (streams.size === 0) connections.delete(accountId);
}
