import { Logger as NestLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import helmet from 'helmet';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { productionConfigProblems } from './common/production-config';

/** JSON body-size cap for parity / defense-in-depth with b2b-api + mca-parser
 *  (DoS backstop). Oversize → 413. Default 256KB; env-overridable. NOTE: the real
 *  large-portfolio fix is the server-side returns reconstruction (stop shipping
 *  per-position csvReturns in the request body) — this cap sits BEHIND that, it is
 *  NOT the bandaid. */
const MAX_BODY_BYTES = Number(process.env.API_MAX_BODY_BYTES ?? 256 * 1024);

async function bootstrap() {
  // The local stack's demo values (published bearer tokens, all-zero keys, the
  // unauthenticated dev routes) are refused outside development.
  if (process.env.NODE_ENV === 'production') {
    const problems = productionConfigProblems(process.env);
    if (problems.length > 0) {
      throw new Error(`refusing to start in production: ${problems.join('; ')}`);
    }
  }
  // rawBody: true required by PlaidWebhookGuard to compute SHA-256 of the
  // exact bytes Plaid signed (Plaid request_body_sha256 is whitespace-sensitive).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true, rawBody: true });
  app.useLogger(app.get(Logger));
  app.use(helmet());
  // JSON body-size limit (parity with b2b-api): a body over MAX_BODY_BYTES returns
  // 413 before the handler runs. useBodyParser re-registers the json parser with
  // the limit (built into @nestjs/platform-express; compatible with rawBody: true).
  app.useBodyParser('json', { limit: MAX_BODY_BYTES });
  // Req 11 / T-08-08: explicit two-origin allowlist (cardholder app + dev/ops
  // monitor) from DEMO_CORS_ORIGINS, comma-separated. NO allow-all.
  //
  // WR-01 (08 REVIEW): three hardening fixes.
  //   1. FAIL LOUD on an empty allowlist. An empty `origin: []` makes the cors
  //      package reject EVERY browser request with no log — a silent, confusing
  //      demo failure. We log a clear warning (and, outside test, throw at
  //      bootstrap) so a misconfigured deploy is caught immediately rather than
  //      surfacing as "the app can't reach the API for no visible reason".
  //   2. VALIDATE that each configured origin is an absolute URL — a bare host
  //      or typo never silently matches.
  //   3. DROP `credentials: true`. Auth is a Bearer HEADER (never a cookie), so
  //      credentialed CORS is unnecessary; keeping it invites a future "fix" of
  //      the empty-array case to `origin: true`/`*`, which with credentials is a
  //      cross-origin credential-exposure footgun.
  const corsOrigins = (process.env.DEMO_CORS_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const invalidOrigins = corsOrigins.filter((o) => {
    try {
      // Absolute URL required (scheme://host[:port]); relative/bare hosts throw.
      new URL(o);
      return false;
    } catch {
      return true;
    }
  });
  const bootstrapLogger = new NestLogger('Bootstrap');
  if (invalidOrigins.length > 0) {
    bootstrapLogger.warn(
      `DEMO_CORS_ORIGINS contains non-absolute origin(s): ${invalidOrigins.join(', ')} — these will never match a browser Origin header.`,
    );
  }
  if (corsOrigins.length === 0) {
    const msg =
      'DEMO_CORS_ORIGINS is empty — every cross-origin browser request will be CORS-blocked. Set it to the comma-separated app + monitor origins.';
    if (process.env.NODE_ENV === 'production') {
      throw new Error(msg);
    }
    bootstrapLogger.warn(msg);
  }
  app.enableCors({
    origin: corsOrigins,
  });
  app.enableShutdownHooks();
  const port = process.env.PORT || 8080;
  await app.listen(port);
}
bootstrap();
