// safe-error.ts: what gets LOGGED for an error (the response side is the
// AllExceptionsFilter's job).
//
// Only the error's type, message, stack and a few scalar codes are kept, never
// the error object itself. Some errors carry the request that failed: an HTTP
// error from the Plaid SDK holds its request config, with the PLAID-CLIENT-ID and
// PLAID-SECRET headers and the body it sent (an access_token or public_token), and
// a logger that serializes the whole object writes all of that out. pino's
// redaction can't help there: the paths are arbitrary and nested.

export interface SafeLoggedError {
  type: string;
  message: string;
  /** A scalar error code (Node, Prisma, Plaid SDK), when the error has one. */
  code?: string | number;
  /** The upstream HTTP status, for an HTTP client error. */
  status?: number;
  /** Plaid's own error code (for example INVALID_ACCESS_TOKEN), never its request. */
  upstreamCode?: string;
  stack?: string;
}

export function safeError(err: unknown): SafeLoggedError {
  if (!(err instanceof Error)) {
    return { type: typeof err, message: 'a non-Error value was thrown' };
  }
  const e = err as Error & {
    code?: unknown;
    response?: { status?: unknown; data?: { error_code?: unknown } };
  };
  const out: SafeLoggedError = { type: e.name, message: e.message, stack: e.stack };
  if (typeof e.code === 'string' || typeof e.code === 'number') out.code = e.code;
  if (typeof e.response?.status === 'number') out.status = e.response.status;
  if (typeof e.response?.data?.error_code === 'string') out.upstreamCode = e.response.data.error_code;
  return out;
}
