import Link from 'next/link';
import DisplayText from '@/components/DisplayText';

/**
 * /login/no-email — D-NEW-4 missing-primary-verified-email landing page.
 *
 * /api/auth/github/callback 302s here when getPrimaryVerifiedEmail returns null
 * (the user has no primary verified email on their GitHub account).
 * No state, no fetch; pure static server component.
 */
export default function NoEmailPage() {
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
          <DisplayText>team-sync</DisplayText>
        </h1>
        <p
          className="text-xs uppercase tracking-widest mb-10"
          style={{ color: '#A39C8F' }}
        >
          No verified email
        </p>

        <p className="text-sm mb-3" style={{ color: '#EFECE7' }}>
          team-sync requires a primary verified email on your GitHub account.
        </p>

        <p className="text-xs mb-8" style={{ color: '#A39C8F' }}>
          Verify your email at{' '}
          <a
            href="https://github.com/settings/emails"
            target="_blank"
            rel="noopener noreferrer"
            className="underline"
            style={{ color: '#EFECE7' }}
          >
            github.com/settings/emails
          </a>
          , then try signing in again.
        </p>

        <div className="flex flex-col gap-3 items-center">
          <Link
            href="/login"
            className="text-xs underline uppercase tracking-widest"
            style={{ color: '#EFECE7' }}
          >
            Try again
          </Link>
        </div>
      </div>
    </div>
  );
}
