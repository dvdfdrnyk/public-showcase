// Stub of `jose` for Jest. The real package is ESM-only (v6) and ts-jest
// can't transform it through pnpm's nested .pnpm/ layout. The Plaid webhook
// guard is the only consumer. Its spec (plaid-webhook.guard.spec.ts) mocks
// jose's three calls itself; the live signal test against the running API is
// tools/test-webhook.mjs.

export type JWK = Record<string, unknown>;
export type CryptoKey = unknown;

export function decodeProtectedHeader(): never {
  throw new Error('jose stubbed in tests — use tools/test-webhook.mjs for guard');
}

export async function importJWK(): Promise<never> {
  throw new Error('jose stubbed in tests — use tools/test-webhook.mjs for guard');
}

export async function jwtVerify(): Promise<never> {
  throw new Error('jose stubbed in tests — use tools/test-webhook.mjs for guard');
}
