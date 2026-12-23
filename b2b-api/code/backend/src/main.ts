import { HttpStatus, Logger as NestLogger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import helmet from 'helmet';
import { dirname, join } from 'node:path';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { setupOpenApi } from './docs/openapi.bootstrap';

/** JSON body-size cap (T-09-21 DoS). Oversize → 413. Default 256KB; env-overridable. */
const MAX_BODY_BYTES = Number(process.env.UNDERWRITE_MAX_BODY_BYTES ?? 256 * 1024);

async function bootstrap() {
  // rawBody: true is required so the Mode-B Plaid Hosted Link webhook guard
  // (Plan 09) can verify the SHA-256 of the exact bytes Plaid signed
  // (request_body_sha256 is whitespace-sensitive). Mirrors apps/api/src/main.ts.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    rawBody: true,
  });
  app.useLogger(app.get(Logger));
  app.use(helmet());

  // JSON body-size limit (T-09-21): a body over the cap returns 413 before the
  // handler runs. This 256KB cap is the array-size DoS backstop now that the old
  // DTO `@ArrayMaxSize` positions cap was removed (2026-06-17): a portfolio over
  // SYNC_POSITION_LIMIT is enqueued onto the async bulk lane rather than rejected.
  // useBodyParser re-registers the json parser with the limit (built into
  // @nestjs/platform-express — no direct express dependency needed).
  app.useBodyParser('json', { limit: MAX_BODY_BYTES });

  // Global safe-error filter (Req 14, T-09-22): every error → sanitized
  // {error, code, message}; no stack / internal-id leak.
  app.useGlobalFilters(new AllExceptionsFilter());

  // Global validation: malformed Mode-A input → 422 (UNPROCESSABLE_ENTITY), never
  // a 500. whitelist strips unknown keys; transform applies the DTO types. The
  // safe-error filter normalizes the 422 body.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
    }),
  );

  // CORS allowlist from B2B_CORS_ORIGINS (comma-separated absolute URLs). NO
  // allow-all; an empty allowlist warns (and, in production, throws) rather than
  // silently CORS-blocking every browser request. Auth is an Authorization
  // header (never a cookie) so credentialed CORS is intentionally NOT enabled.
  const corsOrigins = (process.env.B2B_CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const invalidOrigins = corsOrigins.filter((o) => {
    try {
      new URL(o);
      return false;
    } catch {
      return true;
    }
  });
  const bootstrapLogger = new NestLogger('Bootstrap');
  if (invalidOrigins.length > 0) {
    bootstrapLogger.warn(
      `B2B_CORS_ORIGINS contains non-absolute origin(s): ${invalidOrigins.join(', ')} — these will never match a browser Origin header.`,
    );
  }
  if (corsOrigins.length === 0) {
    const msg =
      'B2B_CORS_ORIGINS is empty — every cross-origin browser request will be CORS-blocked. Set it to the comma-separated dashboard origin(s).';
    if (process.env.NODE_ENV === 'production') {
      throw new Error(msg);
    }
    bootstrapLogger.warn(msg);
  }
  app.enableCors({ origin: corsOrigins });

  // Versioned OpenAPI 3 spec (D-25, Req 13/4) served at /docs. Mounted AFTER the
  // global exception filter + ValidationPipe + body-size limit (above) — setup only
  // adds the docs middleware and does NOT touch those. The document injects the three
  // FIELD_TIERS-generated tier schemas so the docs cannot drift from the served shape.
  // The docs theme's fonts are self-hosted from the @fontsource packages.
  for (const pkg of ['inter', 'playfair-display']) {
    const dir = join(dirname(require.resolve(`@fontsource/${pkg}/package.json`)), 'files');
    app.useStaticAssets(dir, { prefix: `/docs-fonts/${pkg}/` });
  }
  setupOpenApi(app);

  app.enableShutdownHooks();
  const port = process.env.PORT || 8090;
  await app.listen(port);
}
bootstrap();
