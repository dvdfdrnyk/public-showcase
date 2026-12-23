import { NextResponse } from 'next/server';

/**
 * POST /api/auth/login — 410 Gone in team-sync v2.0 (OAuth-only direction).
 *
 * Password sign-in has been retired per the post-plan-check revision.
 * v1 sessions in-flight gracefully expire within 24h via the existing JWT
 * cookie TTL; new sign-ins go through /api/auth/github/start.
 *
 * The route is left in place rather than deleted because 410 with a clear
 * message is more user-friendly than 404 for any v1 client (e.g., a stale
 * browser tab) probing the legacy endpoint.
 */
export async function POST() {
  return NextResponse.json(
    {
      error: 'gone',
      message:
        'Sign in with GitHub at /login.',
    },
    { status: 410 },
  );
}
