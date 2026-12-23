/**
 * Time limits for every call TeamSync makes to another service (GitHub, the
 * Anthropic API, email). A slow or hanging service can then hold a request, a
 * socket and a job for a bounded time only, never indefinitely.
 */

/** GitHub REST and OAuth calls. */
export const OUTBOUND_TIMEOUT_MS = 15_000;
/** One AI summary request (the SDK's own retries are capped at one). */
export const AI_TIMEOUT_MS = 30_000;
/** SMTP connection, greeting and idle-socket limits, and the SES request limit. */
export const EMAIL_CONNECT_TIMEOUT_MS = 10_000;
export const EMAIL_SOCKET_TIMEOUT_MS = 20_000;

/**
 * fetch with a deadline: the request is aborted after `timeoutMs` unless the
 * caller's own signal aborts it first. Used directly for the OAuth and device
 * flow calls, and passed to every Octokit as its `request.fetch`.
 */
export function timedFetch(
  input: string | URL | Request,
  init: RequestInit = {},
  timeoutMs: number = OUTBOUND_TIMEOUT_MS,
): Promise<Response> {
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, deadline]) : deadline;
  return fetch(input, { ...init, signal });
}
