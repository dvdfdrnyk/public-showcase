// Typed REST client for the SUS broker frontend (Plan 10-08).
//
// The "READ" half of the D-02 push-then-read contract: useDealStream's SSE event
// invalidates a TanStack Query whose queryFn calls fetchDeal(id) here. Every call
// sends the bearer in the Authorization HEADER via authHeader() (NEVER a URL query
// param, T-10-39).
//
// RETURN SHAPES MIRROR THE 10-03 SEED SHAPES (src/seed/seedData.ts) so the
// seed -> live swap in 10-15 is a SOURCE change (which module the screen imports),
// not a SHAPE change. The types below are re-exported from the seed module to keep
// the single source of truth.

import { API_BASE, authHeader, handleUnauthorized } from "./apiConfig";
import type {
  DashboardSummary,
  DealRow,
  DealProcessing,
  DealRecord,
  Discrepancy,
  MerchantProfile,
  MatchesView,
  OffersView,
  LendersView,
  LenderCriteria,
  SendGates,
  SettingsView,
} from "@/seed/seedData";

/** A failed API call. status carries the HTTP code so callers can branch (e.g. 401). */
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Core fetch wrapper: prefixes API_BASE, spreads the Authorization header + JSON
 * content type, and maps a non-2xx into an ApiError (never a silent failure).
 */
async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...authHeader(),
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    // A 401 on any authed call means the bearer is missing/expired/invalid: drop it
    // and bounce to sign-in. EXCEPT the login exchange itself — its 401 is a normal
    // "wrong credentials" that the Login screen surfaces inline (no redirect loop).
    if (res.status === 401 && path !== "/auth/login") {
      handleUnauthorized();
    }
    throw new ApiError(`request to ${path} failed (${res.status})`, res.status);
  }
  // 204 / empty body -> undefined (callers that expect a body type never hit this).
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

// ── auth ────────────────────────────────────────────────────────────────────

export interface LoginResponse {
  token: string;
}

/**
 * POST /auth/login — exchange email+password for a JWT. The caller persists the
 * token via setToken() (apiConfig); this client only performs the exchange. The
 * token is NOT placed in any URL — it is returned in the response body and then
 * carried in the Authorization header on every subsequent call.
 */
export async function login(email: string, password: string): Promise<LoginResponse> {
  return apiFetch<LoginResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

// ── deals (the SSE-invalidated reads) ─────────────────────────────────────────

/** GET /deals — the org-scoped deal list (screen 2). */
export async function fetchDeals(params?: {
  status?: string;
  search?: string;
}): Promise<DealRow[]> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set("status", params.status);
  if (params?.search) qs.set("search", params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch<DealRow[]>(`/deals${suffix}`);
}

/**
 * GET /deals/:id — the single-deal snapshot. THIS is the read useDealStream's
 * query invalidates on every SSE event (push-then-read, D-02). The processing
 * view (per-file status + recon) lives under the deal.
 */
export async function fetchDeal(id: string): Promise<DealProcessing> {
  return apiFetch<DealProcessing>(`/deals/${encodeURIComponent(id)}`);
}

/** GET /analytics/summary — the dashboard headline stats + activity feed (screen 1). */
export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  return apiFetch<DashboardSummary>("/analytics/summary");
}

/** GET /deals/:id/scrub — the merchant scrub profile (screen 5). */
export async function fetchMerchantProfile(id: string): Promise<MerchantProfile> {
  return apiFetch<MerchantProfile>(`/deals/${encodeURIComponent(id)}/scrub`);
}

/**
 * GET /deals/:id/record — the EDITABLE merchant record (business identity + owners) for the Merchant
 * Profile screen. The sensitive owner fields (ssn / dateOfBirth / homeAddress) come back present but
 * empty: they are never stored, only filled by the application-parser at retrieval (Phase 11 PII).
 */
export async function fetchDealRecord(id: string): Promise<DealRecord> {
  return apiFetch<DealRecord>(`/deals/${encodeURIComponent(id)}/record`);
}

/**
 * The PATCH /deals/:id body — a PARTIAL update of the merchant record (mirrors the api UpdateDealDto).
 * There is intentionally NO slot for owner ssn / dateOfBirth / homeAddress, so those can never be
 * sent for storage (the server also strips them defensively). All fields optional.
 */
export interface UpdateDealRecordBody {
  legalName?: string;
  dba?: string;
  ein?: string;
  naics?: string;
  state?: string;
  timeInBusinessMonths?: number;
  entityType?: string;
  business?: {
    industryName?: string;
    businessStartDate?: string;
    businessAddress?: string;
    secondaryAddress?: string;
    city?: string;
    zip?: string;
    requestedAmount?: string;
    useOfFunds?: string;
  };
  owners?: Array<{
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    ownershipPct?: number | null;
  }>;
}

/** PATCH /deals/:id — save the edited merchant record. Returns the fresh record. */
export async function updateDealRecord(
  id: string,
  body: UpdateDealRecordBody,
): Promise<DealRecord> {
  return apiFetch<DealRecord>(`/deals/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

/**
 * The RAW discrepancy row the API returns. Its field names are FLAT and differ from the FE view
 * shape (Discrepancy in seedData.ts): checkName / comparedStatement / comparedApplication /
 * similarity. fetchDiscrepancies maps these into the nested view shape the screens + grouping read,
 * so live mode surfaces the real per-check values (not a generic fallback). Seed mode already uses
 * the view shape directly.
 */
interface RawDiscrepancy {
  id: string;
  kind: "consistency" | "statistical";
  checkName?: string | null;
  severity?: "info" | "warning" | "error" | null;
  detail: string;
  comparedStatement?: string | null;
  comparedApplication?: string | null;
  similarity?: number | null;
  status: "open" | "approved" | "disqualified";
}

/**
 * GET /deals/:id/discrepancies — the kind-agnostic discrepancy register (plan 10.5-05). Returns
 * BOTH the §9 consistency rows and the §10 statistical rows together (the server filters on
 * org/deal/status, never on kind). The Discrepancy Review section reads this; an SSE deal event
 * invalidates the query so the list refreshes (push-then-read, D-02). The flat API row is mapped
 * to the FE Discrepancy view shape (check / compared / similarityPercent).
 */
export async function fetchDiscrepancies(id: string): Promise<Discrepancy[]> {
  const rows = await apiFetch<RawDiscrepancy[]>(`/deals/${encodeURIComponent(id)}/discrepancies`);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    check: r.checkName ?? "",
    detail: r.detail,
    status: r.status,
    severity: r.severity ?? "warning",
    compared:
      r.comparedStatement != null || r.comparedApplication != null
        ? { statement: r.comparedStatement ?? "", application: r.comparedApplication ?? "" }
        : null,
    similarityPercent: r.similarity ?? null,
  }));
}

/**
 * POST /deals/:id/discrepancies/:discrepancyId/resolve — approve (one click) or disqualify (a
 * reason is required). The resolution is append-only audited server-side (plan 10.5-05). The
 * resolve UI is advisory; the authoritative send-gate is re-checked server-side.
 */
export async function resolveDiscrepancy(
  dealId: string,
  discrepancyId: string,
  body: { action: "approve" } | { action: "disqualify"; reason: string },
): Promise<void> {
  return apiFetch<void>(
    `/deals/${encodeURIComponent(dealId)}/discrepancies/${encodeURIComponent(discrepancyId)}/resolve`,
    { method: "POST", body: JSON.stringify(body) },
  );
}

/**
 * GET /deals/:id/send-gates — the three pre-send gate states (consent + duplicate-guard +
 * discrepancy-resolution) read together for Review and send (plan 10.5-05). The FE disable is
 * advisory; the authoritative gate is re-checked server-side on the send (T-105-18).
 */
export async function fetchSendGates(id: string): Promise<SendGates> {
  return apiFetch<SendGates>(`/deals/${encodeURIComponent(id)}/send-gates`);
}

/** GET /deals/:id/matches — qualified + disqualified lender matches (screen 6). */
export async function fetchMatches(id: string): Promise<MatchesView> {
  return apiFetch<MatchesView>(`/deals/${encodeURIComponent(id)}/matches`);
}

/**
 * POST /deals/:id/match — RUN knockout->fit matching for a deal, persist the run, and return the
 * fresh ranked results (same MatchesView shape as the GET). Wired to the "Re-run matching" action on
 * Review & send, and mirrors the demo's auto-run-on-parse. The server maps the persisted run to
 * MatchesView before returning (matching.controller POST returns toMatchesView).
 */
export async function runMatch(id: string): Promise<MatchesView> {
  return apiFetch<MatchesView>(`/deals/${encodeURIComponent(id)}/match`, { method: "POST" });
}

/** GET /deals/:id/offers — the response timeline + offer comparison (screen 9). */
export async function fetchOffers(id: string): Promise<OffersView> {
  return apiFetch<OffersView>(`/deals/${encodeURIComponent(id)}/offers`);
}

/** GET /lenders — the lender table + active criteria set (screen 8). */
export async function fetchLenders(): Promise<LendersView> {
  return apiFetch<LendersView>("/lenders");
}

// ── lenders: per-lender criteria read + write (live mode, admin) ──────────────
//
// The backend criteria endpoints already exist + are e2e-tested (PUT/GET /lenders/:id/criteria,
// POST /lenders, PATCH /lenders/:id). These are the FE clients (previously missing). GET returns the
// FE-shaped LenderCriteria so every opened lender shows ITS OWN criteria (not the aggregate
// first-lender set from GET /lenders).

/**
 * GET /lenders/:id/criteria — the ACTIVE criteria for ONE lender, in the FE LenderCriteria shape.
 * null when the lender has no criteria version yet (a fresh/new lender renders the blank schema).
 */
export async function fetchLenderCriteria(lenderId: string): Promise<LenderCriteria | null> {
  return apiFetch<LenderCriteria | null>(`/lenders/${encodeURIComponent(lenderId)}/criteria`);
}

/** The criteria payload the editor collects (ENGINE shape; mirrors the api LenderCriteriaDto). */
export interface LenderCriteriaInput {
  minMonthlyRevenue: number;
  minTimeInBusinessMonths: number;
  ficoFloor: number;
  restrictedIndustries: string[];
  restrictedStates: string[];
  maxExistingPositions: number;
  positionAppetite: 1 | 2 | 3;
  maxNegativeDays: number;
  nsfTolerance: number;
  advanceSizeMin: number;
  advanceSizeMax: number;
  minAverageDailyBalance: number;
  advanceMultiple: number;
  requiredPackageContents?: string[];
}

/** The PUT /lenders/:id/criteria body (mirrors the api SaveCriteriaDto). */
export interface SaveLenderCriteriaBody {
  criteria: LenderCriteriaInput;
  weights?: {
    revenue?: number;
    timeInBusiness?: number;
    fico?: number;
    positions?: number;
    averageDailyBalance?: number;
  };
}

/** The newly-written criteria version (only `version` is load-bearing for the FE save toast). */
export interface SavedCriteriaVersion {
  version: number;
  effectiveAt: string;
}

/**
 * PUT /lenders/:id/criteria — persist a NEW criteria version (append-only; admin-only server-side).
 * Returns the fresh version. After a save the caller re-runs matching (runMatch) to re-qualify deals
 * against the new active criteria.
 */
export async function saveLenderCriteria(
  lenderId: string,
  body: SaveLenderCriteriaBody,
): Promise<SavedCriteriaVersion> {
  return apiFetch<SavedCriteriaVersion>(`/lenders/${encodeURIComponent(lenderId)}/criteria`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

/** The POST /lenders body (mirrors the api CreateLenderDto). */
export interface CreateLenderBody {
  name: string;
  status?: "active" | "paused";
  affinity?: "none" | "preferred" | "strong";
}

/** POST /lenders — create a lender (admin). Returns the new lender id. */
export async function createLender(body: CreateLenderBody): Promise<{ id: string }> {
  return apiFetch<{ id: string }>("/lenders", { method: "POST", body: JSON.stringify(body) });
}

/** PATCH /lenders/:id — pause / reactivate or set affinity (admin). */
export async function setLenderStatus(
  lenderId: string,
  body: { status?: "active" | "paused"; affinity?: "none" | "preferred" | "strong" },
): Promise<void> {
  return apiFetch<void>(`/lenders/${encodeURIComponent(lenderId)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

/** GET /settings — team, sending identity, plan/usage, gated auto-send (screen 10). */
export async function fetchSettings(): Promise<SettingsView> {
  return apiFetch<SettingsView>("/settings");
}

// ── deal creation + file upload (the New deal intake, screen 3) ────────────────

/**
 * The POST /deals body (the API CreateDealDto, 10-06). merchantName is required by the DTO; the
 * New deal form maps its own field set onto this shape. Mirrors the server contract exactly.
 */
export interface CreateDealDto {
  merchantName: string;
  legalName: string;
  dba?: string;
  ein: string;
  naics: string;
  state: string;
  timeInBusinessMonths: number;
  entityType: string;
  /** Owners captured at intake (the five non-sensitive fields); persisted into record_details. */
  owners?: Array<{
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    ownershipPct?: number | null;
  }>;
}

/** The created deal. Only the id is load-bearing here (the FE selects it + navigates). */
export interface CreatedDeal {
  id: string;
}

/** POST /deals — create a deal from the intake form. Returns the new deal (its UUID id). */
export async function createDeal(body: CreateDealDto): Promise<CreatedDeal> {
  return apiFetch<CreatedDeal>("/deals", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/**
 * POST /deals/:id/files — multipart upload for one file-type group (statement | application |
 * consent | voided_check). The form field name is `fileType`; one-or-more files ride as `files`.
 *
 * NOTE the Content-Type is NOT set manually: the browser must set the multipart boundary itself,
 * so we drop apiFetch (which forces application/json) and call fetch directly, still spreading the
 * Authorization header (authHeader, T-10-39). A non-2xx maps to an ApiError like the JSON client.
 */
/** One owner as the application parser returns it for in-session auto-fill — INCLUDES sensitive. */
export interface ApplicationAutofillOwner {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  ownershipPct: number | null;
  ssn: string;
  dateOfBirth: string;
  homeAddress: string;
}

/** One application's synchronous parse outcome, returned by the upload (Merchant Profile auto-fill). */
export interface UploadedApplicationResult {
  fileId: string;
  ok: boolean;
  variantId?: string;
  /** Full FE-shaped record for in-session form auto-fill (business identity + owners incl. sensitive). */
  autofill?: { business: Partial<Record<string, string>>; owners: ApplicationAutofillOwner[] };
  needsAttention?: boolean;
  error?: { message?: string; detail?: string };
}

/** The POST /deals/:id/files response (files stored + per-application synchronous parse results). */
export interface UploadFilesResult {
  dealId: string;
  fileType: string;
  files: Array<{ id: string; fileType: string; originalName: string }>;
  applications?: UploadedApplicationResult[];
}

export async function uploadDealFiles(
  dealId: string,
  fileType: string,
  files: File[],
): Promise<UploadFilesResult> {
  const form = new FormData();
  form.append("fileType", fileType);
  for (const file of files) form.append("files", file);

  const res = await fetch(`${API_BASE}/deals/${encodeURIComponent(dealId)}/files`, {
    method: "POST",
    // Authorization only — never a manual Content-Type (the browser sets the multipart boundary).
    headers: { ...authHeader() },
    body: form,
  });
  if (!res.ok) {
    throw new ApiError(`upload to /deals/${dealId}/files failed (${res.status})`, res.status);
  }
  return (await res.json()) as UploadFilesResult;
}

// ── file removal (Underwriting documents, live mode only) ─────────────────────
//
// Soft-exclude first (reversible): the file is hidden from the active list + stops counting toward
// the deal's values. From the excluded state the user can recover it or permanently delete it.

/** POST /deals/:id/files/:fileId/exclude — soft-exclude a statement (stops counting; reversible). */
export async function excludeDealFile(dealId: string, fileId: string): Promise<void> {
  return apiFetch<void>(
    `/deals/${encodeURIComponent(dealId)}/files/${encodeURIComponent(fileId)}/exclude`,
    { method: "POST" },
  );
}

/** POST /deals/:id/files/:fileId/recover — bring a soft-excluded statement back. */
export async function recoverDealFile(dealId: string, fileId: string): Promise<void> {
  return apiFetch<void>(
    `/deals/${encodeURIComponent(dealId)}/files/${encodeURIComponent(fileId)}/recover`,
    { method: "POST" },
  );
}

/** DELETE /deals/:id/files/:fileId — permanently delete a statement + its parsed data. */
export async function deleteDealFile(dealId: string, fileId: string): Promise<void> {
  return apiFetch<void>(
    `/deals/${encodeURIComponent(dealId)}/files/${encodeURIComponent(fileId)}`,
    { method: "DELETE" },
  );
}

// ── demo controls (Settings, live mode only) ──────────────────────────────────

/** The GET /demo/status shape: whether the caller's org is populated + a few headline counts. */
export interface DemoStatus {
  populated: boolean;
  counts: { deals: number; lenders: number; offers: number };
}

/** POST /demo/populate — seed the caller's org with demo deals/lenders/offers (worker parses). */
export async function populateDemo(): Promise<void> {
  return apiFetch<void>("/demo/populate", { method: "POST" });
}

/** POST /demo/reset — empty the caller's org back to a clean slate. */
export async function resetDemo(): Promise<void> {
  return apiFetch<void>("/demo/reset", { method: "POST" });
}

/** GET /demo/status — populated yes/no + counts for the Settings demo-data status line. */
export async function fetchDemoStatus(): Promise<DemoStatus> {
  return apiFetch<DemoStatus>("/demo/status");
}

/**
 * POST /demo/deals/:id/simulate-offers — DEMO ONLY: after a send, generate a spread of lender
 * offers so the deal flows into Submissions + Closing on a single deal (no real funder replies to a
 * send). Idempotent server-side (a no-op once the deal already has offers). Returns how many offers
 * were created. Only called in live/demo mode from the Review and send action.
 */
export async function simulateDealOffers(id: string): Promise<{ created: number; alreadyPresent: number }> {
  return apiFetch<{ created: number; alreadyPresent: number }>(
    `/demo/deals/${encodeURIComponent(id)}/simulate-offers`,
    { method: "POST" },
  );
}

// ── worker health + control (Settings, live mode + local-dev only) ─────────────
//
// The parse-worker liveness surface (mirrors the api WorkerHealth shape). These have NO seed
// equivalent — the Settings card + the app-wide watcher call them directly, guarded on isLiveMode().
// In a deployed multi-container env the routes do not exist (the platform manages the worker), so
// the callers must FAIL SOFT on a 404 (an ApiError with status 404), never surfacing a hard error.

/** Worker liveness as reported by GET /worker/health. */
export interface WorkerHealth {
  status: "running" | "stale" | "down";
  lastHeartbeatAt: string | null;
  ageSeconds: number | null;
  autoRestart: boolean;
  workerId: string | null;
}

/** GET /worker/health — parse-worker liveness + the auto-restart setting. */
export async function fetchWorkerHealth(): Promise<WorkerHealth> {
  return apiFetch<WorkerHealth>("/worker/health");
}

/** POST /worker/restart — ask the supervisor to relaunch the worker. */
export async function restartWorker(): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>("/worker/restart", { method: "POST" });
}

/** POST /worker/auto-restart — toggle whether the supervisor recovers a crashed/hung worker. */
export async function setWorkerAutoRestart(enabled: boolean): Promise<{ autoRestart: boolean }> {
  return apiFetch<{ autoRestart: boolean }>("/worker/auto-restart", {
    method: "POST",
    body: JSON.stringify({ enabled }),
  });
}
