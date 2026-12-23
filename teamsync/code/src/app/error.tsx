'use client';

import Link from 'next/link';
import DisplayText from '@/components/DisplayText';

/**
 * Next.js root-segment error boundary (#28 step 8c).
 *
 * Catches any unhandled error thrown by a page or layout below the root
 * segment that wasn't handled gracefully by a route handler. Belt-and-
 * suspenders for the withFreshToken/session_expired path landed in #28
 * steps 8a + 8b — those should catch the common case (expired OAuth token
 * on /structure), but this boundary catches anything else (transient DB
 * blip, unexpected throw, unhandled API shape, etc.) so users never see
 * the Next.js dev runtime page in production.
 *
 * Must be a Client Component per Next.js spec — receives `error` + `reset`
 * props. `reset()` re-renders the segment that errored; the "Back to
 * projects" link is the escape hatch when the error reproduces on retry.
 *
 * For session-expired specifically, page.tsx handles the redirect upstream
 * (returns NEXT_REDIRECT before throwing) — this boundary won't fire for
 * that case.
 *
 * The page shows only its own message (David, 2026-12-21): never the
 * error's message or its digest, on the page, in an attribute or in the
 * browser console. The digest stays on the server's log entry.
 */
export default function Error({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div
      className="min-h-screen flex flex-col items-center justify-start"
      style={{ backgroundColor: '#121212' }}
    >
      <div className="w-full max-w-sm mx-auto mt-24 px-6 text-center">
        <h1
          className="font-[family-name:var(--font-display)] tracking-widest uppercase mb-1"
          style={{ color: '#EFECE7', fontSize: '1.5rem', lineHeight: '32px' }}
        >
          <DisplayText>Something went wrong</DisplayText>
        </h1>
        <p
          className="text-xs uppercase tracking-widest mb-8"
          style={{ color: '#A39C8F' }}
        >
          Unexpected error
        </p>

        <p className="text-sm mb-6" style={{ color: '#A39C8F' }}>
          An unexpected error occurred while loading this page. You can try
          again, or head back to the project list.
        </p>


        <button
          type="button"
          onClick={reset}
          className="btn-trim btn-pad-2 text-xs font-medium uppercase tracking-widest w-full mb-3"
          style={{
            backgroundColor: '#EFECE7',
            color: '#121212',
          }}
        >
          Try again
        </button>

        <Link
          href="/projects"
          className="block text-xs uppercase tracking-widest mt-2"
          style={{ color: '#A39C8F' }}
        >
          ← Back to projects
        </Link>
      </div>
    </div>
  );
}
