import { randomUUID } from 'crypto';

/**
 * A caller may send its own `x-correlation-id` so a request can be traced
 * across services. The value is echoed in the response header and written to
 * every log line, so only a short id made of safe characters is accepted;
 * anything else (too long, spaces, control characters, a repeated header) is
 * replaced by a fresh UUID.
 */
const SAFE_CORRELATION_ID = /^[A-Za-z0-9._:-]{1,128}$/;

export function resolveCorrelationId(header: unknown): string {
  if (typeof header === 'string' && SAFE_CORRELATION_ID.test(header)) {
    return header;
  }
  return randomUUID();
}
