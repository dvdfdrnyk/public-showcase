/**
 * The local stack runs on published demo values: the bearer tokens in
 * docker-compose.yml (`demo-token-*`), all-zero encryption keys and the
 * unauthenticated dev routes. They are fine on a laptop and wrong anywhere
 * else, so a production start refuses them instead of trusting a deploy to
 * have replaced every one.
 *
 * Returns the problems found (empty when the configuration is acceptable);
 * main.ts throws on a non-empty list when NODE_ENV=production.
 */
const ALL_ZERO_KEY = /^0+$/;

export function productionConfigProblems(env: NodeJS.ProcessEnv): string[] {
  const problems: string[] = [];

  for (const name of ['LOCAL_SECRET_ENCRYPTION_KEY', 'ACATS_AUTH_ENCRYPTION_KEY']) {
    const value = env[name];
    if (value && ALL_ZERO_KEY.test(value)) {
      problems.push(`${name} is the all-zero demo key`);
    }
  }

  const tokens = env.DEMO_BEARER_TOKENS;
  if (tokens) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(tokens);
    } catch {
      // TokenRegistry rejects malformed JSON on its own.
    }
    if (parsed && typeof parsed === 'object') {
      const published = Object.keys(parsed as Record<string, unknown>).filter((t) =>
        t.startsWith('demo-token-'),
      );
      if (published.length > 0) {
        // Count only: token values are never logged.
        problems.push(`DEMO_BEARER_TOKENS holds ${published.length} published demo token(s)`);
      }
    }
  }

  if (env.DEV_ENDPOINTS_ENABLED === 'true') {
    problems.push('DEV_ENDPOINTS_ENABLED=true (the dev routes are unauthenticated)');
  }

  return problems;
}
