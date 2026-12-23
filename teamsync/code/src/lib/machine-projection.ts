import { Account } from '@/models';

/**
 * Machine-facing positive-projection data lib (SR-06, SR-07, SR-10, SR-11).
 *
 * Extends the `lib/accounts.ts` positive-projection discipline (v2.0.7) for
 * every machine-reachable (Bearer credential) read: this module NEVER selects
 * the two encrypted GitHub OAuth token fields or the password hash field —
 * they are simply absent from the field list below, so a machine surface
 * cannot leak them even by a future refactor mistake (excluded by absence,
 * not by a denylist someone has to remember to update).
 *
 * SR-10 second authorization axis: beyond "is the caller allowed to read this
 * route at all" (the endpoint allowlist, `lib/machine-allowlist.ts`), each
 * individual account's `email` and `github_login` are only returned to a
 * machine credential when THAT account's own `machine_access_opt_in` is
 * `true`. Default off; never backfilled; an absent field (every pre-existing
 * document, per the additive-with-default idiom on `Account.ts`) is treated
 * identically to `false` — opted out.
 *
 * SR-07: this module never imports the OAuth token's secret-key derivation
 * module and never calls its token-reveal function. No machine-reachable code
 * path may reach that key material — the positive projection below cannot
 * accidentally re-expose a secret it never asked the database for.
 *
 * SR-11 per-surface minimum field lists (documented here; the remaining
 * surfaces are implemented route-by-route as plan 21-06 builds each
 * `/api/machine/**` handler — each one MUST apply its own positive projection
 * at the read site and MUST run any embedded account/member data through
 * `projectMachineAccount` below; none may fall back to a raw, unprojected
 * Mongo document):
 *
 *  - Roster (`GET /api/machine/accounts`): see `MACHINE_ACCOUNT_FIELDS` below.
 *  - Projects / project detail (`GET /api/machine/projects[/:id]`): title,
 *    classification, tags, status/activity summary, member roster (each
 *    member gated through `projectMachineAccount`) — no repo credentials, no
 *    host-only annotations.
 *  - Tags (`GET /api/machine/tags`): slug, label, color only.
 *  - Inbox (`GET /api/machine/projects/:id/inbox[/:issueNumber]`,
 *    `GET /api/machine/inbox/search`): issue number, title, body, author
 *    (gated through `projectMachineAccount`), status, timestamps — no
 *    admin-only annotations.
 */

/**
 * Documented minimum positive field list for the machine account roster
 * (SR-11). `email` and `github_login` are included in the DB-level
 * projection (so `projectMachineAccount` below can read them alongside
 * `machine_access_opt_in`) but are stripped from the object actually RETURNED
 * to a caller unless the subject account has opted in (SR-10). The two
 * encrypted OAuth token fields and the password hash field are never named
 * here — they are excluded by absence, per SR-06/G-06.
 */
export const MACHINE_ACCOUNT_FIELDS = {
  name: 1,
  status: 1,
  role: 1,
  tag_color: 1,
  working_on_today: 1,
  // Opt-in-gated PII (SR-10) — read here, gated at the point of return.
  email: 1,
  github_login: 1,
  machine_access_opt_in: 1,
} as const;

/** Anything shaped like a positively-projected account document — i.e. it may
 * carry the opt-in-gated PII fields plus whatever other already-minimized
 * fields the caller selected, but nothing else is assumed or required. */
interface MachineGatableAccount {
  email?: string | null;
  github_login?: string | null;
  machine_access_opt_in?: boolean;
}

/**
 * Applies the SR-10 subject-consent PII gate to a single, already
 * positively-projected account-like object: `email` and `github_login` pass
 * through only when `machine_access_opt_in === true`; every other case
 * (explicit `false`, or the field simply absent on a pre-existing document)
 * strips both fields to `undefined`. Used both by `getMachineRoster` below
 * and by any future machine surface that embeds account/member data (e.g. a
 * project's member list or an inbox thread's author) — those callers must
 * still apply their OWN positive projection before calling this function;
 * this function only enforces the consent axis, not field minimization.
 */
export function projectMachineAccount<T extends MachineGatableAccount>(raw: T): T {
  if (raw.machine_access_opt_in === true) return raw;
  return { ...raw, email: undefined, github_login: undefined };
}

/**
 * The machine-facing account roster (SR-06, SR-10, SR-11). A positive
 * projection — the two encrypted OAuth token fields and the password hash
 * field are never selected from the database — with the opt-in PII gate
 * applied per account before returning. Mirrors `lib/accounts.ts`'s
 * `getAllAccounts` shape but is a deliberately separate function/module: do
 * NOT widen `getAllAccounts` (it serves the human roster) to add machine
 * behavior, and do not call this from any human/SSR surface.
 */
export async function getMachineRoster() {
  const accounts = await Account.find({ role: { $ne: 'system' } }, MACHINE_ACCOUNT_FIELDS).lean();
  return accounts.map((account) => projectMachineAccount(account));
}
