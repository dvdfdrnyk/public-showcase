/**
 * Structure Audit placeholder page (CONTEXT D-19; orchestrator brief).
 *
 * Phase 11 ships the ConventionDeviationBanner with a link to this page, but
 * the full deviation analysis surface is deferred to a future Phase 11.x
 * triggered todo. Until then, this page renders a "Coming soon" notice and
 * informs the user that deviations are logged to AuditLog with action
 * `convention_deviation_observed`.
 *
 * Static server component: it fetches no request-time data, so it is not made
 * `async`/does not `await params` (that was the only thing coupling it to the
 * request). The `[id]`-dependent back-link is the `BackToProjectLink` client
 * component, keeping this page body statically renderable + full-route-cacheable
 * instead of re-rendered on every request.
 */
import BackToProjectLink from './BackToProjectLink';

export default function StructurePage() {
  return (
    <div
      style={{
        maxWidth: 720,
        margin: '4rem auto',
        padding: '0 1.5rem',
        color: '#EFECE7',
      }}
    >
      <h1 style={{ fontSize: 24, lineHeight: '32px', fontWeight: 600, marginBottom: 16 }}>
        Structure Audit
      </h1>
      <p style={{ color: '#A39C8F', fontSize: 14, lineHeight: '22px' }}>
        Coming soon. Detailed structure-deviation analysis for this project is
        not yet available. Until then, convention deviations for this project
        are logged to AuditLog with action{' '}
        <code
          style={{
            backgroundColor: '#1C1C1C',
            border: '1px solid #2E2E2E',
            padding: '1px 6px',
            fontSize: 12, lineHeight: '16px',
            fontFamily:
              'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
          }}
        >
          convention_deviation_observed
        </code>
        .
      </p>
      <p style={{ marginTop: 24 }}>
        <BackToProjectLink />
      </p>
    </div>
  );
}
