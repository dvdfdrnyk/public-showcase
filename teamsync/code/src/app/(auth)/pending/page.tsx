'use client';

import Link from 'next/link';
import DisplayText from '@/components/DisplayText';

export default function PendingPage() {
  return (
    <div
      className="min-h-screen flex flex-col items-center justify-start"
      style={{ backgroundColor: '#121212' }}
    >
      <div className="w-full max-w-sm mx-auto mt-24 px-6 text-center">
        {/* Heading */}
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
          Account pending
        </p>

        {/* Status message */}
        <p
          className="text-sm mb-3"
          style={{ color: '#EFECE7' }}
        >
          Your account is awaiting approval.
        </p>

        <p
          className="text-xs mb-8"
          style={{ color: '#A39C8F' }}
        >
          Once approved, you can sign in. Contact the team admin if you have any questions.
        </p>

        {/* Link */}
        <Link
          href="/login"
          className="text-xs underline uppercase tracking-widest"
          style={{ color: '#A39C8F' }}
        >
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
