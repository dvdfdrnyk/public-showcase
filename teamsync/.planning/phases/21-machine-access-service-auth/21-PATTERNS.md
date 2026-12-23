# Phase 21: Machine-Access — Delegated Service Auth (TeamSync side) - Pattern Map

**Mapped:** 2026-07-24
**Files analyzed:** 20 (13 new, 7 modified)
**Analogs found:** 18 / 20 (2 partial/none — rate-limiter + import-graph guard)

> Scope note: this phase is `DRAFT`/gate-blocked (owner sign-off required before any mint). This map is
> for the planner only — it assigns *code patterns to copy*, not authorization to execute. Every
> excerpt below is from `code/src/**` on branch `main`, verified 2026-07-24. Where the spec cites a
> line range (spec §6.2), the analog is quoted at that exact range.

---

## File Classification

| New/Modified File | New/Mod | Role | Data Flow | Closest Analog | Match Quality | SR |
|---|---|---|---|---|---|---|
| `code/src/models/MachineCredential.ts` | new | model | CRUD + TTL | `code/src/models/RevokedToken.ts` + `RequestLog.ts` + `Account.ts` | exact (schema+index+TTL) | SR-01, SR-17 |
| `code/src/lib/machine-auth.ts` (machine resolver) | new | service (auth) | request-response | `code/src/lib/auth.ts:32-58` (`resolveUserFromToken`) | exact (partition seam) | SR-02, SR-04 |
| `code/src/lib/machine-allowlist.ts` (endpoint allowlist + intersection) | new | config (data) | transform | `code/src/app/api/auth/accounts/[id]/status/route.ts:7-8` (checked-in `as const` allowlist) | role-match | SR-05 |
| `code/src/lib/machine-accounts.ts` (opt-in-gated positive projection) | new | service (data lib) | CRUD | `code/src/lib/accounts.ts:36-55` (`getAllAccounts` positive projection) | exact | SR-06, SR-10, SR-11 |
| `code/src/lib/device-flow.ts` (server-side enrollment) | new | service | request-response (poll) | the TeamSync CLI's GitHub App auth module (device-code flow) + `code/src/lib/github-app.ts:93-243` | exact (port to TS) | SR-03 |
| `code/scripts/machine-credential.ts` (operator mint/list/revoke CLI) | new | script/CLI | batch | `code/scripts/promote-to-host.ts` + `code/src/lib/encryption.ts:44-52` (CSPRNG) | exact | SR-18 |
| `code/src/lib/machine-audit.ts` (machine-call log writer) | new | service | event-driven | `code/src/lib/audit.ts:121-156` (`recordAudit`, never-throws) | exact | SR-12 |
| `code/src/lib/machine-rate-limit.ts` (per-credential limit + anomaly) | new | middleware | request-response | *(no analog — see No Analog Found)* | none | SR-13 |
| `code/src/app/api/machine/**/route.ts` (Bearer read endpoints) | new | controller/route | request-response | `code/src/app/api/accounts/[id]/route.ts:7-13` (`withAuth` GET) | role-match | SR-05, SR-06, SR-14 |
| `code/src/lib/machine-resolver.partition.test.ts` (import-graph guard) | new | test | — | *(partial — see No Analog Found)* | partial | SR-02 |
| `code/src/**/machine-access.acceptance.test.ts` (§5.4 12-scenario suite) | new | test | — | `code/src/app/api/accounts/route.test.ts` + `code/src/test-utils/auth.ts:8-15` | exact | §5.4 |
| `<ciso-toolkit>/incident_response.md` (revocation runbook ref) | mod | doc | — | *(doc — Checklist A addition)* | n/a | SR-15 |
| `code/src/lib/machine-inventory.ts` OR inventory doc (service-account registry) | new | config/doc | — | `code/src/models/AuditLog.ts` (append-only registry style) | partial | SR-16 |
| `code/src/lib/auth.ts` | mod | service (auth) | request-response | *(self — add machine branch + pin `algorithms` + harden RequestLog)* | exact | SR-02, SR-12, SR-13 |
| `code/src/models/Account.ts` | mod | model | CRUD | *(self — additive `machine_access_opt_in` boolean, pattern of `view_preference`)* | exact | SR-10 |
| `code/src/models/RequestLog.ts` | mod | model | CRUD | *(self — additive fields, pattern of `AuditLog` optional-field widening)* | exact | SR-12 |
| `code/src/models/index.ts` | mod | config (barrel) | — | *(self — export `MachineCredential`)* | exact | SR-01 |
| `code/src/app/settings/page.tsx` | mod | component | request-response | `code/src/app/settings/page.tsx:289-305,715` (`ToggleRow` + `handlePrefToggle`) | exact (in-file) | SR-10 |
| `code/src/lib/actions/machine-opt-in.ts` (self-only setter) | new | service action | CRUD | `code/src/lib/actions/view-preference.ts:26-32` (`'use server'`, self-derived) | exact | SR-10 |
| `code/src/lib/github-app.ts` | mod (maybe) | service | request-response | *(self — reuse `refreshUserToken`/`withFreshToken`; DO NOT reach `getInstallationOctokit`)* | exact | SR-14 |

---

## Pattern Assignments

### `code/src/models/MachineCredential.ts` (model, CRUD + TTL) — SR-01, SR-17

**Analogs:** `code/src/models/RevokedToken.ts` (whole), `code/src/models/RequestLog.ts:11-19`, `code/src/models/Account.ts:198-201`.

**Schema + TTL-index skeleton** — copy from `RevokedToken.ts` (its `expires_at` + `expireAfterSeconds: 0` is *exactly* the "revocation = row expiry / row delete" model D-7/SR-17 wants):
```typescript
// RevokedToken.ts:8-17
const RevokedTokenSchema = new Schema<RevokedTokenDocument>({
  jti: { type: String, required: true, unique: true },
  expires_at: { type: Date, required: true },
});
RevokedTokenSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });   // TTL: Mongo auto-deletes at expires_at
const RevokedToken =
  mongoose.models.RevokedToken ?? mongoose.model<RevokedTokenDocument>('RevokedToken', RevokedTokenSchema);
```
**Mirror this because:** the `expireAfterSeconds: 0` on a `Date` field is the ready-made "bounded access-token lifetime" primitive (SR-17) — the refresh row lives longer, the access-token row TTLs itself out. The `mongoose.models.X ?? mongoose.model(...)` guard is the mandatory HMR-safe registration idiom used by every model in this repo.

**Field set required by SR-01** (store only a *hash*, never the secret): `credential_id`, `owner_account_id` (ref `Account`), `kind: 'delegated' | 'service'`, `scope: string[]`, `secret_hash`, `expires_at`, `revoked_at`, `last_used_at`, `created_by`. Use the enum + ref style from `Account.ts`:
```typescript
// Account.ts:108-112 — enum + default idiom; :128 — ObjectId ref idiom
status: { type: String, enum: ['pending', 'active', 'suspended', 'denied'], required: true },
role: { type: String, enum: ['host', 'member', 'system'], default: 'member' },
active_projects: [{ type: Schema.Types.ObjectId, ref: 'Project' }],
```
**Mirror this because:** the planner needs `owner_account_id` as a real `ref: 'Account'` so SR-15's "no credential without a resolvable owner" is a schema constraint, and `kind`/`scope` as enum/typed arrays. **Do NOT add any JWT/signing field** (G-01) — the secret is a raw CSPRNG string, hashed at rest (see the operator CLI analog for `randomBytes`).

---

### `code/src/lib/machine-auth.ts` (service/auth, request-response) — SR-02, SR-04 — THE PARTITION SEAM

**Analog:** `code/src/lib/auth.ts:32-58` (`resolveUserFromToken`) and `:60-92` (`withAuth`).

The whole risk (T-01) is that this ONE resolver is shared by both `withAuth` and `getAuthedUser`:
```typescript
// auth.ts:32-58 — the SHARED, type-blind resolver (do NOT teach it about machine creds)
export async function resolveUserFromToken(token: string | undefined): Promise<AccountDocument | null> {
  if (!token) return null;
  let payload: { sub: string; jti: string; exp: number };
  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET!);
    const { payload: p } = await jwtVerify(token, secret);   // auth.ts:40 — SR-13: pin algorithms:['HS256'] here
    payload = p as typeof payload;
  } catch { return null; }
  await connectDB();
  const [revoked, user] = await Promise.all([
    RevokedToken.findOne({ jti: payload.jti }).lean(),
    Account.findById(payload.sub).lean<AccountDocument>(),
  ]);
  if (revoked) return null;
  if (!user || user.status !== 'active') return null;   // <-- SR-04 caller-status revalidation lives HERE
  return user;
}
```
**Mirror this because (the seam):** the new `resolveMachineCredential(bearer)` must be a **separate exported function in a separate module**, reachable *only* from `withAuth`'s new machine branch — never imported by `getAuthedUser` (auth.ts:105-108) or any Server Component (G-02, SR-02). Copy the *shape* (opaque lookup → `connectDB()` → live `Account.findById(owner).lean()` → `status !== 'active'` reject) but resolve by **hashing the Bearer secret and looking up `MachineCredential`**, then re-read the owner Account live for SR-04. The `if (!user || user.status !== 'active') return null` line is the exact SR-04 revalidation to reproduce against the *owner* account so offboarding is automatic.

**`withAuth` machine branch** — modify `auth.ts:60-92`:
```typescript
// auth.ts:64 — today: cookie only
const user = await resolveUserFromToken(req.cookies.get('token')?.value);
if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
```
**Mirror this because:** the branch discriminates on transport (`Authorization: Bearer` header present → machine resolver; else cookie → JWT resolver) — but per spec §1.2 the *header is not the boundary, the resolver is*. The type check must NOT be only here (G-02); the structural guarantee is that a machine secret is opaque and fails `jwtVerify` in the cookie resolver by construction (SR-01).

---

### `code/src/lib/machine-accounts.ts` (data lib, CRUD) — SR-06, SR-10, SR-11

**Analog:** `code/src/lib/accounts.ts:36-55` (`getAllAccounts`).
```typescript
// accounts.ts:37-54 — POSITIVE projection (allowlist), NOT a denylist
return Account.find(
  { role: { $ne: 'system' } },
  { name: 1, email: 1, status: 1, role: 1, tag_color: 1, avatar_url: 1,
    github_login: 1, github_avatar_url: 1, working_on_today: 1, pinned_projects: 1 },
).lean();
```
**Mirror this because:** SR-06 requires *every* machine-reachable read to use a positive projection so `github_oauth_token_enc` / `github_oauth_refresh_token_enc` / `password_hash` are excluded by *absence* (a new field is safe by default). The machine variant is *stricter*: it must also drop `email` + `github_login` **unless the subject's `machine_access_opt_in === true`** (SR-10 — the second authz axis), and trim to the SR-11 minimum. Build it as a NEW function/module (do not widen `getAllAccounts`, which serves the human roster) so the machine field-set is independently testable per SR-06/SR-11 Verify.

---

### `code/src/lib/device-flow.ts` (service, poll) — SR-03

**Analog (port to server-side TS):** the TeamSync CLI's GitHub App auth module — the dep-free device-code flow. Reuse these named, transport-injectable pure functions:
```javascript
// gh-app-auth.cjs — the four functions to port verbatim (they are already unit-tested against injected fakes)
requestDeviceCode(clientId, deps)          // POST github.com/login/device/code
formatUserPrompt(dev)                       // prints user_code + verification_uri (NOT a secret)
classifyPollResponse(res)                   // pure: 'success'|'pending'|'slow_down'|'denied'|'expired'|'error'
pollForToken(clientId, deviceCode, opts)    // honors interval + slow_down bump + expiry deadline
refreshAccessToken(clientId, refreshToken)  // rotation-aware refresh, NO client_secret
```
**Mirror this because:** the device-flow ceremony is already solved and battle-tested here; port the classify/poll/refresh trio and the `deps.post`/`deps.sleep`/`deps.now` injection seam so the TeamSync-side enrollment unit-tests offline. **Enrollment must then call the EXISTING org + email gates** — do not re-implement them:
```typescript
// github-app.ts:213-225 + :236-243 — reuse VERBATIM (SR-03: org gate holds by construction)
export async function verifyOrgMembership(accessToken, org = process.env.GITHUB_ORG_SLUG ?? 'example-org'): Promise<boolean> { ... res.data?.state === 'active' ... }
export async function getPrimaryVerifiedEmail(accessToken): Promise<string | null> { ... e.primary && e.verified ... }
```
Also reuse `github-app.ts:133-171 refreshUserToken` (server-side rotation) and `:348-398 withFreshToken` for SR-14 proxied reads.

---

### `code/scripts/machine-credential.ts` (operator CLI, batch) — SR-18

**Analogs:** `code/scripts/promote-to-host.ts` (whole) + `code/src/lib/encryption.ts:44-52` (CSPRNG).

CLI scaffold — copy from `promote-to-host.ts`:
```typescript
// promote-to-host.ts:19-27,29-36,71-74 — dotenv → connectDB → argv → exit codes; NO HTTP, NO route
import 'dotenv/config';
import { config as dotenvConfig } from 'dotenv';
dotenvConfig({ path: path.resolve(process.cwd(), '.env.local') });
import { connectDB } from '../src/lib/db';
import Account from '../src/models/Account';
async function main() {
  const identifier = process.argv[2];
  if (!identifier) { console.error('Usage: ...'); process.exit(1); }
  await connectDB();
  ...
}
main().catch((err) => { console.error(err); process.exit(1); });
```
**Mirror this because:** this is the *only* sanctioned mint surface (SR-18, G-03, G-11) — a `tsx scripts/…` operator tool with dotenv + `connectDB` + argv verbs (`mint` / `list` / `revoke`) and process exit codes, with **no HTTP route, no admin UI, no env-flag**. It must be excluded from the prod bundle (like every other `code/scripts/*.ts`).

High-entropy secret generation — copy the CSPRNG idiom already in the repo:
```typescript
// encryption.ts:47 — CSPRNG; SR-01 wants ≥256 bits → randomBytes(32)
const iv = randomBytes(12);   // pattern: import { randomBytes } from 'crypto'; use randomBytes(32).toString('hex')
```
**Mirror this because:** the mint verb generates `randomBytes(32)` (256-bit) as the returned-once secret, stores **only its hash** on `MachineCredential`, and prints the plaintext once (SR-01 Verify: grepping the collection for the issued secret returns nothing).

---

### `code/src/lib/machine-audit.ts` + `code/src/models/RequestLog.ts` (mod) (event-driven / model) — SR-12

**Analogs:** `code/src/lib/audit.ts:121-156` (`recordAudit`, never-throws dual-write), `code/src/lib/auth.ts:75-88` (the fire-and-forget to REPLACE for machine calls), `code/src/models/AuditLog.ts:190-234` (optional-field widening), `code/src/models/RequestLog.ts:11-19`.

The current machine-blind, silently-discarding logger (spec T-08 — this is what SR-12 must NOT do for machine calls):
```typescript
// auth.ts:77-85 — fire-and-forget with silent .catch(()=>{})
void RequestLog.create({
  account_id: user._id, route: url.pathname, method: req.method,
  timestamp: new Date(), duration_ms: Date.now() - start,
}).catch(() => { /* silently discard */ });
```
The never-throws-but-surfaces-failure pattern to mirror instead:
```typescript
// audit.ts:140-155 — DB write failed → emit `dual_write_failed: true` structured log (CloudWatch alarms on it), DO NOT throw
} catch (err) {
  try {
    console.log(JSON.stringify({ tag: 'audit', ...auditDoc, dual_write_failed: true, error: ... }));
  } catch { /* last-resort */ }
}
```
**Mirror this because:** SR-12 says a logging failure *on a machine call* must be surfaced (metric/error), not swallowed — copy `recordAudit`'s `dual_write_failed` structured-log escape hatch instead of `auth.ts`'s bare `.catch(()=>{})`. Extend `RequestLog` with `auth_method: 'cookie'|'machine'`, `acting_credential_id`, `on_behalf_of` (Account id), `source_ip` using `AuditLog.ts`'s additive-optional-field idiom (`{ type: ..., required: false }`) so existing rows load unchanged.

---

### `code/src/app/api/machine/**/route.ts` (controller, request-response) — SR-05, SR-06, SR-14

**Analog:** `code/src/app/api/accounts/[id]/route.ts:7-13` (`withAuth` GET) and the host-gate at `:34-37`.
```typescript
// accounts/[id]/route.ts:7-13 — withAuth wrapper contract
export const GET = withAuth(async (_req, context, _user) => {
  const { id } = await context.params;
  await connectDB();
  const account = await Account.findById(id, { token: 0 }).lean();
  ...
});
// :35-37 — the host gate to REPLICATE as a permanent machine exclusion (SR-05/G-07)
if (user.role !== 'host') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
```
**Mirror this because:** machine routes reuse the same `withAuth(handler)` wrapper (so the machine branch flows through), and the `user.role !== 'host'` gate is the analog for SR-05's **permanent host-admin exclusion for every machine credential** — except for machine callers it is unconditional (even a host's own delegated credential gets 403 on host-admin capabilities, G-07). For SR-14, GitHub-backed reads must go through `withFreshToken(ownerAccount, op)` (github-app.ts:348), **never** `getInstallationOctokit()` (github-app.ts:427).

---

### `code/src/models/Account.ts` (mod) + `code/src/lib/actions/machine-opt-in.ts` + `settings/page.tsx` (mod) — SR-10

**Additive boolean field** — analog `Account.ts:134-138` (`view_preference`) / `:113` (`default`):
```typescript
// Account.ts:134-138 — additive field with a default → NO backfill migration needed
view_preference: { type: String, enum: ['grid', 'table', 'list'], default: 'grid' },
```
**Mirror this because:** `machine_access_opt_in: { type: Boolean, default: false }` is additive-with-default so existing docs read back `false` *without a backfill* — which is exactly SR-10/G-10 ("default off, NOT backfilled to true"). Add to both the `AccountDocument` interface (:28-102) and the schema (:104-188). SR-10 Verify (migration review confirms every existing account lands `false`) is satisfied by construction because `.lean()` reads skip defaults → `undefined` → treated as false at point of use (same reasoning as the `view_preference` comment at :51-55).

**Self-only setter** — analog `code/src/lib/actions/view-preference.ts:26-32`:
```typescript
// view-preference.ts:26-32 — 'use server'; user derived from SESSION, never from a client id
export async function setViewPreference(mode: ViewPreference): Promise<void> {
  if (mode !== 'grid' && mode !== 'table' && mode !== 'list') return;
  const user = await getAuthedUser();              // <-- self-only: caller can only mutate their OWN doc
  if (!user) return;
  await connectDB();
  await Account.updateOne({ _id: user._id }, { $set: { view_preference: mode } });
}
```
**Mirror this because:** SR-10 requires the flag be "settable only by the account holder" — deriving the subject from `getAuthedUser()` (never a client-supplied id) is the exact self-only guarantee, and `{ _id: user._id }` makes cross-account writes structurally impossible.

**Settings toggle UI** — analog `settings/page.tsx:715` (`ToggleRow`) + `:298-305` (`handlePrefToggle`):
```typescript
// settings/page.tsx:298-305 — optimistic toggle with revert-on-failure
function handlePrefToggle(key) {
  const previous = prefs;
  const next = { ...prefs, [key]: !prefs[key] };
  setPrefs(next);
  void patchPrefs({ [key]: next[key] }).then((ok) => { if (!ok) setPrefs(previous); });
}
// :715 usage
<ToggleRow label="..." checked={prefs.notify_on.thread_reply} onChange={() => handleNotifyOnToggle('thread_reply')} />
```
**Mirror this because:** the opt-in surface (SR-10 "settings-surface toggle") drops straight into the existing `ToggleRow` + optimistic-with-revert pattern already used for every preference on this page — a new toggle wired to the self-only setter above.

---

### `code/src/**/machine-access.acceptance.test.ts` (test) — §5.4 (12 scenarios) + SR-01/SR-02 negatives

**Analogs:** `code/src/app/api/accounts/route.test.ts` (MongoMemoryServer + `makeAuthCookie` + blob-exfil assertions), `code/src/test-utils/auth.ts:8-15` (`makeAuthCookie`), `code/src/app/api/auth/github/callback/route.test.ts:7-31` (env setup).

Cookie-replay negative (§5.4 #1 / SR-01 / SR-02 / T-01) — the helper that produces the attack input:
```typescript
// test-utils/auth.ts:8-15 — returns a COOKIE header value `token=<jwt>` (spec §0 calls this out as the exact backdoor shape)
export async function makeAuthCookie(accountId: string): Promise<string> {
  const token = await new SignJWT({ sub: accountId, jti: uuidv4() })
    .setProtectedHeader({ alg: 'HS256' }).setExpirationTime('1h').sign(secret);
  return `token=${token}`;
}
```
Blob-exfil assertion (§5.4 #4 / SR-06 / T-04) — copy the loop from the accounts test:
```typescript
// accounts/route.test.ts:65-70 — assert NO secret fields in any response
for (const account of body.accounts) {
  expect(account.password_hash).toBeUndefined();
  expect(account.github_oauth_token_enc).toBeUndefined();
  expect(account.github_oauth_refresh_token_enc).toBeUndefined();
}
```
In-memory Mongo + env harness — copy `beforeAll`/`afterAll` from either test file:
```typescript
// accounts/route.test.ts:11-19 / callback/route.test.ts:7-18
mongod = await MongoMemoryServer.create();
process.env.MONGODB_URI = mongod.getUri();
process.env.JWT_SECRET = '...';
// callback test also seeds GITHUB_OAUTH_ENC_KEY (64 hex), GITHUB_ORG_SLUG, APP_URL
```
**Mirror this because:** the §5.4 suite runs against synthetic data with the same `MongoMemoryServer` + `makeAuthCookie` + `NextRequest({ headers: { Cookie }})` harness every route test uses. The new suite adds a `machine`-header variant (Bearer) and the *negative* direction: a valid machine credential presented as `token=<secret>` must fail both an API route (`withAuth`) AND an SSR page (`getAuthedUser`) — assert 401/redirect (SR-01/SR-02 Verify). Seed one opted-in + one non-opted-in Account for the consent-gate scenario (#6).

---

## Shared Patterns

### Model registration (every new model)
**Source:** `code/src/models/RevokedToken.ts:15-17`, `code/src/models/index.ts:1-14`
```typescript
const RevokedToken = mongoose.models.RevokedToken ?? mongoose.model<...>('RevokedToken', schema);
// then add to the barrel:  export { default as MachineCredential } from './MachineCredential';
```
**Apply to:** `MachineCredential.ts` + `models/index.ts`. The `models.X ?? model(...)` guard is mandatory (HMR/hot-reload double-registration). Add TS type export alongside the default.

### `withAuth` route contract
**Source:** `code/src/lib/auth.ts:60-92`, `code/src/app/api/accounts/[id]/route.ts:7`
**Apply to:** every machine route. `export const GET = withAuth(async (req, context, user) => {...})`, `const { id } = await context.params` (params is a Promise — Next 15), `await connectDB()` before any model call.

### Env-at-call-time (never module-load)
**Source:** `code/src/lib/encryption.ts:26-35`, `code/src/lib/github-app.ts:64-67`
```typescript
const hex = process.env.GITHUB_OAUTH_ENC_KEY;
if (!hex) throw new Error('GITHUB_OAUTH_ENC_KEY environment variable is not set');
```
**Apply to:** device-flow client-id, any new secret. Read inside the function so a missing env throws inside the request, not at import. **SR-07:** the machine runtime must NOT be able to reach `GITHUB_OAUTH_ENC_KEY` (`getKey()` in encryption.ts) — no machine-allowlisted route may transitively call `decryptToken` on a way that returns key-derived material.

### Never-throws audit + status revalidation
**Source:** `code/src/lib/audit.ts:121-156` (never-throws), `code/src/lib/auth.ts:56` (`status !== 'active'`)
**Apply to:** `machine-audit.ts` (surface failures via `dual_write_failed` flag, don't swallow — SR-12) and `machine-auth.ts` (re-read owner Account, reject non-`active` — SR-04).

### Positive projection at every read surface
**Source:** `code/src/lib/accounts.ts:36-55`
**Apply to:** every machine-facing data lib (SR-06/SR-11). Allowlist fields; never a denylist; never return a raw `Account` doc to a machine serializer (G-06).

---

## No Analog Found

Files with no close match — planner should use RESEARCH.md / build fresh:

| File | Role | Data Flow | Reason |
|---|---|---|---|
| `code/src/lib/machine-rate-limit.ts` | middleware | request-response | No in-app rate limiter exists — spec §3.3 confirms "`withAuth` implements no rate limiting today." All `rate.?limit`/`429` matches in `code/src/lib/**` are *GitHub API* rate-limit handling (`github/client.ts`, `github/cache.ts`), not a per-caller request limiter. SR-13 (per-credential limits + volume-anomaly alert + `last_used_at`) is net-new; nearest reusable primitive is `MachineCredential.last_used_at` updates + a Mongo count-in-window query. |
| `code/src/lib/machine-resolver.partition.test.ts` (import-graph/lint guard) | test/tooling | — | No existing import-graph assertion or custom lint rule enforces a module-reachability partition. SR-02 Verify ("a static check fails the build if any UI/SSR module imports the machine resolver") needs a new dependency-cruiser/ESLint-no-restricted-imports rule or a small AST test — no repo precedent to copy. |
| `code/src/lib/machine-inventory.ts` / inventory doc (SR-16) | config/doc | — | Partial only: `AuditLog.ts` gives an append-only-registry *shape*, but there is no service-account inventory today (spec §3.9: CIS 5.5 "Not Met"). Likely a checked-in data/doc artifact + the `MachineCredential` collection reconciled 1:1, not a code analog. |
| `<ciso-toolkit>/incident_response.md` Checklist A (SR-15 runbook) | doc | — | Documentation addition (revocation runbook referenced from Checklist A). Not code; no `code/src/**` analog. Lives outside the app tree. |

---

## Metadata

**Analog search scope:** `code/src/lib/`, `code/src/models/`, `code/src/app/api/`, `code/src/app/settings/`, `code/src/lib/actions/`, `code/src/test-utils/`, `code/scripts/`, the TeamSync CLI folder
**Files scanned (read in full or targeted):** 18 (`auth.ts`, `accounts.ts`, `Account.ts`, `github-app.ts`, `test-utils/auth.ts`, `RevokedToken.ts`, `RequestLog.ts`, `AuditLog.ts`, `audit.ts`, `SystemConfig.ts`, `callback/route.ts` + `.test.ts`, `gh-app-auth.cjs`, `promote-to-host.ts`, `encryption.ts`, `accounts/route.test.ts`, `accounts/[id]/route.ts`, `status/route.ts`, `view-preference.ts`, `settings/page.tsx` targeted, `models/index.ts`)
**Spec §6.2 file:line anchors confirmed against live code:** all 13 rows verified on branch `main`.
**Pattern extraction date:** 2026-07-24
