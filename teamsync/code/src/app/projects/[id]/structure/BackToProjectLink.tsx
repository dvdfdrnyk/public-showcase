'use client';

import { useParams } from 'next/navigation';

/**
 * Tiny client component that resolves the `[id]` route param for the "back to
 * project" link. Extracted so the StructurePage server component can be fully
 * static (no `await params`, no dynamic data) — the only per-request input on
 * this placeholder page was this link's href.
 */
export default function BackToProjectLink() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  return (
    <a
      href={`/projects/${id}`}
      style={{ color: '#EFECE7', textDecoration: 'underline' }}
    >
      ← Back to project
    </a>
  );
}
