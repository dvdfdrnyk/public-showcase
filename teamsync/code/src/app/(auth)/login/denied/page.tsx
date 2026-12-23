import Link from 'next/link';
import DisplayText from '@/components/DisplayText';

/**
 * /login/denied — D-NEW-2 org-gate rejection landing page.
 *
 * /api/auth/github/callback 302s here when verifyOrgMembership returns false.
 * No state, no fetch; pure static server component.
 */
export default function DeniedPage() {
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
          Access denied
        </p>

        <p className="text-sm mb-3" style={{ color: '#EFECE7' }}>
          Sign-in requires membership in the team&apos;s GitHub organization.
        </p>

        <p className="text-xs mb-8" style={{ color: '#A39C8F' }}>
          Contact your team admin to be added.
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
