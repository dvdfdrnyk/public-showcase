import { NextResponse } from 'next/server';

/**
 * POST /api/auth/register — 410 Gone in team-sync v2.0 (OAuth-only direction).
 *
 * Self-registration via password has been retired per the post-plan-check revision.
 * New users sign in with GitHub at /login; the team admin (host) approves new
 * members via the existing pending-approval flow.
 *
 * The route is left in place rather than deleted because 410 with a clear
 * message is more user-friendly than 404 for any v1 client probing the legacy
 * endpoint.
 */
export async function POST() {
  return NextResponse.json(
    {
      error: 'gone',
      message:
        'Sign in with GitHub at /login. A team admin approves new members.',
    },
    { status: 410 },
  );
}
