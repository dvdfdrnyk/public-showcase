// Stub of `jose` for Jest. The real package is ESM-only (v6) and ts-jest can't
// transform it through pnpm's nested .pnpm/ layout. PlaidWebhookGuard (Plan 09) is
// the only consumer; the guard's live verification is exercised by the key-gated
// sandbox smoke / a running-API webhook signal, not by a Jest unit (the guard is
// copied VERBATIM from the Phase 8 guard that is itself validated live). If you
// need guard logic under Jest, replace this stub with real mocks or ts-jest ESM.
// Mirrors apps/api/test/__mocks__/jose.ts.

export type JWK = Record<string, unknown>;
export type CryptoKey = unknown;

export function decodeProtectedHeader(): never {
  throw new Error('jose stubbed in tests — verify the webhook guard live (sandbox smoke)');
}

export async function importJWK(): Promise<never> {
  throw new Error('jose stubbed in tests — verify the webhook guard live (sandbox smoke)');
}

export async function jwtVerify(): Promise<never> {
  throw new Error('jose stubbed in tests — verify the webhook guard live (sandbox smoke)');
}
