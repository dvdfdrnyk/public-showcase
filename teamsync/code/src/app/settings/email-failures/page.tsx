import { EmailFailuresPanel } from '@/components/admin/EmailFailuresPanel';

/**
 * Phase 14 Plan 14-07 Task 07-5 — admin Settings "Recent email failures" page.
 *
 * Host-only access is enforced at the /api/admin/email-events endpoint (403 for
 * non-host). The page itself is statically navigable; non-hosts see the API's
 * error response inside the panel.
 */
export default function EmailFailuresPage() {
  return <EmailFailuresPanel />;
}
