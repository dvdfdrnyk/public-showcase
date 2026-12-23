/**
 * What an error response may say about a caught error.
 *
 * Raw messages from GitHub, Octokit, Mongo or the crypto layer can carry
 * repository names, key values from duplicate-key errors, URLs and internal
 * state, so they stay in the server log. The response gets only the upstream
 * HTTP status or the app's own error class name, enough for the client to
 * tell a rate limit from a missing file.
 */
const KNOWN_ERRORS = new Set([
  'RateLimitError',
  'ForbiddenError',
  'NotFoundError',
  'ConflictError',
  'GitHubNotConnectedError',
  'DemoDisabledError',
  'ValidationError',
]);

export function publicErrorDetail(err: unknown, where: string): string {
  console.error(`[${where}]`, err);
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === 'number') return `upstream status ${status}`;
  const name = err instanceof Error ? err.name : '';
  if (KNOWN_ERRORS.has(name)) return name;
  return 'internal error (details in the server log)';
}
