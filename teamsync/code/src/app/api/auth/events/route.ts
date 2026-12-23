import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { registerSSE, unregisterSSE } from '@/lib/sse';
import { isDemoMode } from '@/lib/demo';

export const GET = withAuth(async (_req, _ctx, user) => {
  // Demo mode has no live updates (the client never opens the stream), so the
  // server holds no long-lived connection open for a visitor either.
  if (isDemoMode()) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const accountId = String(user._id);
  const encoder = new TextEncoder();
  let registered: ReadableStreamDefaultController<Uint8Array> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      registered = controller;
      // At most MAX_STREAMS_PER_ACCOUNT per account (lib/sse.ts).
      registerSSE(accountId, controller);
      // Initial keepalive so the browser knows the connection is open
      controller.enqueue(encoder.encode(': keepalive\n\n'));
    },
    cancel() {
      if (registered) unregisterSSE(accountId, registered);
    },
  });

  return new NextResponse(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
});
