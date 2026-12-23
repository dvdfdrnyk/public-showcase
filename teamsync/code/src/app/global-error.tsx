'use client';

/**
 * Phase 15 Plan 15-08 T08-2 — Next.js root error boundary (D-14).
 *
 * Catches errors that escape per-segment error.tsx boundaries (rare). Per
 * Next.js 16 contract:
 *   - Must be a Client Component (`'use client'`)
 *   - REPLACES the root layout on error → must render `<html><body>` itself
 *   - Only active in production builds (`next dev` shows the framework
 *     error overlay instead)
 *   - Receives the same {error, reset} props as error.tsx
 *
 * App-wide try/catch resilience scope: this is the LAST resort before the
 * App Runner container would crash. Errors logged to stdout → CloudWatch via
 * OBS-01.
 *
 * The page shows only its own message (David, 2026-12-21): never the
 * error's message or its digest, on the page, in an attribute or in the
 * browser console. The digest stays on the server's log entry.
 */
export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'sans-serif', padding: '2rem', background: '#121212', color: '#EFECE7' }}>
        <div style={{ maxWidth: '600px', margin: '2rem auto' }}>
          <h2 style={{ color: '#cc0000' }}>Application Error</h2>
          <p>A critical error occurred and the application could not recover.</p>

          <button
            onClick={reset}
            style={{
              padding: '0.5rem 1rem',
              marginTop: '1rem',
              cursor: 'pointer',
              background: '#EFECE7',
              color: '#121212',
              border: 'none',
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
