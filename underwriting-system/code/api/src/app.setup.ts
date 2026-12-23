import { HttpStatus, Logger as NestLogger, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import {
  createRateLimitMiddleware,
  rateLimitOptionsFromEnv,
} from './common/rate-limit.middleware';

/**
 * The HTTP surface of the API, in one place so main.ts and the http-surface e2e suite apply the
 * SAME configuration. Order (the b2b-api analog, plus the rate limiter):
 *   helmet() -> per-client rate limit -> body-size cap -> AllExceptionsFilter ->
 *   ValidationPipe(422) -> CORS allowlist.
 *
 * Every value is read from the environment at call time.
 */

/** JSON body-size cap (DoS guard). Oversize -> 413. Default 256KB; env-overridable. */
export function maxBodyBytes(): number {
  const n = Number(process.env.SUS_MAX_BODY_BYTES);
  return Number.isFinite(n) && n > 0 ? n : 256 * 1024;
}

/** The CORS allowlist from SUS_CORS_ORIGINS (comma-separated absolute URLs). */
export function corsOriginsFromEnv(): string[] {
  return (process.env.SUS_CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

export function configureApp(app: NestExpressApplication): void {
  const bootstrapLogger = new NestLogger('Bootstrap');

  // No X-Powered-By banner; helmet removes it too, this keeps it off even if helmet changes.
  app.disable('x-powered-by');
  app.use(helmet());

  // Per-client request limit (429 + Retry-After over the window). The login route has its own,
  // stricter failure-based limiter (LoginThrottle).
  app.use(createRateLimitMiddleware(rateLimitOptionsFromEnv()));

  // JSON and form body-size limits: a body over the cap returns 413 before the handler runs.
  app.useBodyParser('json', { limit: maxBodyBytes() });
  app.useBodyParser('urlencoded', { limit: maxBodyBytes(), extended: false });

  // Global safe-error filter: no stack, internal message or raw input ever reaches a client.
  app.useGlobalFilters(new AllExceptionsFilter());

  // Global validation: malformed input -> 422, never a 500. whitelist strips
  // unknown keys; transform applies the DTO types.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
    }),
  );

  // CORS allowlist. No allow-all; an empty allowlist warns (throws in production) rather than
  // silently CORS-blocking every browser request. Auth is an Authorization header (never a
  // cookie) so credentialed CORS is intentionally NOT enabled.
  const corsOrigins = corsOriginsFromEnv();
  const invalidOrigins = corsOrigins.filter((o) => {
    try {
      new URL(o);
      return false;
    } catch {
      return true;
    }
  });
  if (invalidOrigins.length > 0) {
    bootstrapLogger.warn(
      `SUS_CORS_ORIGINS contains non-absolute origin(s): ${invalidOrigins.join(', ')}. These will never match a browser Origin header.`,
    );
  }
  if (corsOrigins.length === 0) {
    const msg =
      'SUS_CORS_ORIGINS is empty, so every cross-origin browser request will be CORS-blocked. Set it to the comma-separated FE origin(s).';
    if (process.env.NODE_ENV === 'production') {
      throw new Error(msg);
    }
    bootstrapLogger.warn(msg);
  }
  app.enableCors({ origin: corsOrigins });
}
