import { z } from 'zod';

/**
 * Phase 14 Plan 14-04 Task 04-1. GITHUB_APP_SECRET whole-blob JSON parser (D-06).
 *
 * In production (App Runner), CDK injects the entire `teamsync/github-app` Secrets
 * Manager JSON blob as `process.env.GITHUB_APP_SECRET`. The shape is anticipated to
 * evolve (v2.1 webhook_secret) — `z.looseObject` allows extra fields.
 *
 * Fail-fast on any failure: `process.exit(1)` so App Runner's health check fails
 * and the instance restarts. Partial init is anti-pattern per D-06.
 */

// looseObject: allow extra fields (forward-compat per D-06).
const GitHubAppSecretSchema = z.looseObject({
  app_id: z.string().min(1),
  installation_id: z.string().min(1),
  client_id: z.string().min(1),
  client_secret: z.string().min(1),
  private_key_pem: z.string().includes('-----BEGIN'),
});

export type GitHubAppSecret = z.infer<typeof GitHubAppSecretSchema>;

function exitWithError(message: string, detail?: unknown): never {
  console.error(message, detail ?? '');
  process.exit(1);
  // Pacify TS control-flow analysis — process.exit is no-return in Node but TS doesn't know that.
  throw new Error('unreachable');
}

export function parseGitHubAppSecret(raw: string | undefined): GitHubAppSecret {
  if (!raw) {
    exitWithError('[app-secret] GITHUB_APP_SECRET env var is missing or empty');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    exitWithError(`[app-secret] GITHUB_APP_SECRET is not valid JSON: ${message}`);
  }

  const result = GitHubAppSecretSchema.safeParse(parsed);
  if (!result.success) {
    exitWithError(
      '[app-secret] GITHUB_APP_SECRET schema validation failed:',
      JSON.stringify(z.treeifyError(result.error), null, 2),
    );
  }

  return result.data;
}

// Memoize: parse once at boot.
let cached: GitHubAppSecret | null = null;

export function getGitHubAppSecret(): GitHubAppSecret {
  if (!cached) cached = parseGitHubAppSecret(process.env.GITHUB_APP_SECRET);
  return cached;
}

/** Test-only helper: reset the cache between tests. */
export function _resetAppSecretCache(): void {
  cached = null;
}
