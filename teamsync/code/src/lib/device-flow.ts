import { assertNotDemo } from './demo';
/**
 * GitHub OAuth device-code flow (SR-03) — ported from the dep-free reference
 * implementation at `.claude/teamsync/gh-app-auth.cjs` (that module's
 * `requestDeviceCode`/`classifyPollResponse`/`pollForToken`/`refreshAccessToken`
 * quartet), adapted to TypeScript for server-side use by the operator CLI
 * (`code/scripts/machine-credential.ts`, plan 21-08).
 *
 * This is enrollment plumbing ONLY — it obtains a GitHub user-to-server
 * access token via the device flow so the CLI can immediately call the
 * EXISTING, verbatim-reused `verifyOrgMembership` + `getPrimaryVerifiedEmail`
 * gates (`code/src/lib/github-app.ts`) before minting anything. This module
 * mints no credential itself, stores nothing, and is not imported by any
 * route or by `server.ts` — the device-flow ceremony runs only inside the
 * out-of-band CLI (SR-18 reconciliation, spec Pattern 3).
 *
 * Every network call goes through an injectable `deps.post` transport (plus
 * `deps.sleep`/`deps.now` for the poll loop's timing) so the entire state
 * machine unit-tests fully offline — no real HTTP, no real clock. The
 * default transport uses the platform `fetch` (Node 20 built-in — no new
 * dependency) to POST form-encoded bodies to github.com, mirroring
 * `github-app.ts`'s existing `exchangeCodeForToken`/`refreshUserToken` POST
 * shape.
 *
 * Client_id: callers pass `process.env.GITHUB_OAUTH_CLIENT_ID` (the existing
 * web OAuth App "teamsync-app", scopes `read:user user:email read:org`)
 * — read at call time by the CLI, never at this module's load time. Do NOT
 * use the separate Issues-only CLI App —
 * it lacks `read:org`/`user:email`.
 */

import { timedFetch } from './outbound';

const GITHUB_HOST = 'https://github.com';
const DEVICE_CODE_PATH = '/login/device/code';
const ACCESS_TOKEN_PATH = '/login/oauth/access_token';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const SLOW_DOWN_BUMP_S = 5;
const DEFAULT_INTERVAL_S = 5;
const DEFAULT_EXPIRES_S = 900;

export interface TransportResponse {
  status: number;
  json: Record<string, unknown> | null;
}

/** Injectable transport seam — `post` (network), `sleep` (poll wait), `now` (clock). */
export interface DeviceFlowDeps {
  post?: (path: string, params: Record<string, string>) => Promise<TransportResponse>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/** Default transport: `fetch` (Node built-in, no new dependency) form-encoded POST to github.com. */
async function defaultPost(path: string, params: Record<string, string>): Promise<TransportResponse> {
  // Demo kill-switch: no device-flow call ever leaves the machine in demo mode.
  assertNotDemo('GitHub device flow');
  const res = await timedFetch(`${GITHUB_HOST}${path}`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(params).toString(),
  });
  let json: Record<string, unknown> | null = null;
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export interface DeviceCodeResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  interval: number;
  expires_in: number;
}

/** STEP 1 — POST github.com/login/device/code, returns the device/user code pair. */
export async function requestDeviceCode(
  clientId: string,
  deps: DeviceFlowDeps = {},
): Promise<DeviceCodeResponse> {
  const post = deps.post ?? defaultPost;
  const res = await post(DEVICE_CODE_PATH, { client_id: clientId });
  const j = res.json ?? {};
  // Surface GitHub's own error reason first (e.g. device_flow_disabled) — it
  // rides on non-2xx statuses (400), so this must take precedence over the
  // bare status-only throw below, which is now the fallback for a non-2xx
  // response that carries no error body (null / unparseable JSON).
  if (j.error) {
    throw new Error(
      `device-code request error: ${String(j.error)}${j.error_description ? ' — ' + String(j.error_description) : ''}`,
    );
  }
  if (!res || res.status < 200 || res.status >= 300 || !res.json) {
    throw new Error(`device-code request failed (status=${res ? res.status : '?'})`);
  }
  return {
    device_code: String(j.device_code),
    user_code: String(j.user_code),
    verification_uri:
      typeof j.verification_uri === 'string' ? j.verification_uri : 'https://github.com/login/device',
    expires_in: typeof j.expires_in === 'number' ? j.expires_in : DEFAULT_EXPIRES_S,
    interval: typeof j.interval === 'number' ? j.interval : DEFAULT_INTERVAL_S,
  };
}

export type PollState = 'success' | 'pending' | 'slow_down' | 'denied' | 'expired' | 'error';

export interface DeviceTokenBundle {
  access_token: string;
  token_type: string;
  expires_in?: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
}

export interface ClassifiedPollResponse {
  state: PollState;
  token?: DeviceTokenBundle;
  interval?: number;
  error?: string;
  error_description?: string;
}

/**
 * Pure classifier for a single poll response — every GitHub device-flow
 * response state (`authorization_pending`, `slow_down`, `access_denied`,
 * `expired_token`, success, and any other error payload).
 */
export function classifyPollResponse(res: TransportResponse | null): ClassifiedPollResponse {
  const j = (res && res.json) || {};
  if (j.access_token) {
    return {
      state: 'success',
      token: {
        access_token: String(j.access_token),
        token_type: typeof j.token_type === 'string' ? j.token_type : 'bearer',
        expires_in: typeof j.expires_in === 'number' ? j.expires_in : undefined,
        refresh_token: typeof j.refresh_token === 'string' ? j.refresh_token : undefined,
        refresh_token_expires_in:
          typeof j.refresh_token_expires_in === 'number' ? j.refresh_token_expires_in : undefined,
      },
    };
  }
  switch (j.error) {
    case 'authorization_pending':
      return { state: 'pending' };
    case 'slow_down':
      return { state: 'slow_down', interval: typeof j.interval === 'number' ? j.interval : undefined };
    case 'access_denied':
      return { state: 'denied', error: String(j.error) };
    case 'expired_token':
      return { state: 'expired', error: String(j.error) };
    case undefined:
    case null:
      return { state: 'error', error: `unexpected response (status=${res ? res.status : '?'})` };
    default:
      // unsupported_grant_type, incorrect_client_credentials, incorrect_device_code, …
      return {
        state: 'error',
        error: String(j.error),
        error_description: typeof j.error_description === 'string' ? j.error_description : undefined,
      };
  }
}

export interface PollOptions extends DeviceFlowDeps {
  interval?: number;
  expiresIn?: number;
}

/**
 * STEP 2 — polls github.com/login/oauth/access_token until success, denial,
 * expiry, or an unrecoverable error. Honors the server-advised `interval`,
 * bumps it by 5s on `slow_down`, and never polls past the device code's own
 * `expiresIn` deadline. Fully offline-testable via injected `deps`.
 */
export async function pollForToken(
  clientId: string,
  deviceCode: string,
  opts: PollOptions = {},
): Promise<DeviceTokenBundle> {
  const post = opts.post ?? defaultPost;
  const sleep = opts.sleep ?? defaultSleep;
  const now = opts.now ?? Date.now;
  let interval = opts.interval ?? DEFAULT_INTERVAL_S;
  const expiresIn = opts.expiresIn ?? DEFAULT_EXPIRES_S;
  const deadline = now() + expiresIn * 1000;

  for (;;) {
    if (now() >= deadline) {
      throw new Error('device code expired before authorization completed — restart enrollment.');
    }
    await sleep(interval * 1000);
    const res = await post(ACCESS_TOKEN_PATH, {
      client_id: clientId,
      device_code: deviceCode,
      grant_type: DEVICE_GRANT,
    });
    const c = classifyPollResponse(res);
    if (c.state === 'success') return c.token!;
    if (c.state === 'pending') continue;
    if (c.state === 'slow_down') {
      interval = Math.max(interval + SLOW_DOWN_BUMP_S, c.interval || 0);
      continue;
    }
    if (c.state === 'expired') {
      throw new Error('device code expired (expired_token) — restart enrollment.');
    }
    if (c.state === 'denied') {
      throw new Error('authorization denied by the user (access_denied).');
    }
    throw new Error(
      `token poll failed: ${c.error || 'unknown'}${c.error_description ? ' — ' + c.error_description : ''}`,
    );
  }
}

/**
 * Rotation-aware refresh — exchanges a device-flow refresh token for a fresh
 * access token. No `client_secret` (device-flow tokens refresh without one).
 * Not used by the enrollment CLI today (enrollment is a single poll-to-success
 * ceremony per run) but ported alongside the rest of the state machine for
 * completeness / future reuse, mirroring `gh-app-auth.cjs`'s `refreshAccessToken`.
 */
export async function refreshAccessToken(
  clientId: string,
  refreshToken: string,
  deps: DeviceFlowDeps = {},
): Promise<DeviceTokenBundle> {
  const post = deps.post ?? defaultPost;
  const res = await post(ACCESS_TOKEN_PATH, {
    client_id: clientId,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
  const j = res.json || {};
  if (j.access_token) {
    return {
      access_token: String(j.access_token),
      token_type: typeof j.token_type === 'string' ? j.token_type : 'bearer',
      expires_in: typeof j.expires_in === 'number' ? j.expires_in : undefined,
      refresh_token: typeof j.refresh_token === 'string' ? j.refresh_token : undefined,
      refresh_token_expires_in:
        typeof j.refresh_token_expires_in === 'number' ? j.refresh_token_expires_in : undefined,
    };
  }
  const err = j.error ? String(j.error) : `status=${res ? res.status : '?'}`;
  throw new Error(`refresh failed: ${err}${j.error_description ? ' — ' + String(j.error_description) : ''}`);
}
