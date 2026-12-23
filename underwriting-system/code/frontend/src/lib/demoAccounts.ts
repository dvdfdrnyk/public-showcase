// Demo-only clickable login roster for the SUS broker frontend.
//
// Mirrors the API's seeded two-org fixture (api/src/dev/dev.controller.ts SEED): two orgs, each
// with an Admin + a Rep. The Login screen lists these as ONE-CLICK sign-ins so a fresh demo start
// is a matter of clicks (no typing) — the standard-card SignIn account-picker pattern, adapted to
// the SUS email+password -> JWT model (each button runs the REAL POST /auth/login with the seeded
// credentials, then persists the returned JWT exactly like the manual form).
//
// These are SYNTHETIC test credentials (D-23), safe in the bundle for an internal demo. The picker
// is gated on VITE_SUS_DEMO_LOGINS so a production build never lists credentials: the launcher sets
// it for local/demo runs; a bare build leaves it off (login hardening — see App.tsx sign-out + the
// global 401 -> /login bounce in apiConfig.handleUnauthorized).

export interface DemoAccount {
  email: string;
  password: string;
  role: "admin" | "rep";
  roleLabel: string;
  /** Owning org (the seed org name). */
  org: string;
  /** Short context shown under the account in the picker. */
  hint: string;
}

/**
 * The four seeded accounts. Org A (Northgate) is the org the demo-data builder populates, so it is
 * listed first; org B (Westbrook) is a second org kept for cross-tenant isolation demos (it starts
 * empty until you populate it from Settings while signed in as that org).
 */
export const DEMO_ACCOUNTS: DemoAccount[] = [
  { email: "admin.a@example.test", password: "admin-a-pw-1234", role: "admin", roleLabel: "Admin", org: "Northgate Holdings", hint: "Primary demo org" },
  { email: "rep.a@example.test", password: "rep-a-pw-1234", role: "rep", roleLabel: "Rep", org: "Northgate Holdings", hint: "Primary demo org" },
  { email: "admin.b@example.test", password: "admin-b-pw-1234", role: "admin", roleLabel: "Admin", org: "Westbrook Holdings", hint: "Second org, cross-tenant" },
  { email: "rep.b@example.test", password: "rep-b-pw-1234", role: "rep", roleLabel: "Rep", org: "Westbrook Holdings", hint: "Second org, cross-tenant" },
];

/**
 * Whether to show the one-click demo account picker on the Login screen. ON only when
 * VITE_SUS_DEMO_LOGINS === "true" (the launcher sets it for local/demo runs); a production build
 * leaves it unset so seeded credentials are never listed in a real deployment.
 */
export function demoLoginsEnabled(): boolean {
  return (import.meta.env.VITE_SUS_DEMO_LOGINS as string | undefined) === "true";
}
