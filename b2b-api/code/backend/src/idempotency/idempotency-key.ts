// The Idempotency-Key header, read the same way by every route that honors it:
// the sync underwrite interceptor, the sync route's overflow to the bulk lane,
// and the bulk route. The value is stored with the account, so it is capped at
// 255 characters (Stripe's limit); a longer one gets 400 instead of being stored.

import { BadRequestException } from '@nestjs/common';

export const IDEMPOTENCY_KEY_MAX_LENGTH = 255;

/** The header's value, undefined when absent or empty; 400 when over the cap. */
export function readIdempotencyKey(req: {
  headers?: Record<string, string | string[] | undefined>;
}): string | undefined {
  const raw = req.headers?.['idempotency-key'] ?? req.headers?.['Idempotency-Key'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return undefined;
  if (value.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
    throw new BadRequestException(
      `Idempotency-Key must be at most ${IDEMPOTENCY_KEY_MAX_LENGTH} characters`,
    );
  }
  return value;
}
