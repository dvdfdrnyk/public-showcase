import { Logger as NestLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

/**
 * SUS API bootstrap. Reimplemented standalone from b2b-api (D-04 — do NOT import
 * from b2b-api). The HTTP surface (helmet, rate limit, body-size cap, safe-error
 * filter, ValidationPipe(422), CORS allowlist) lives in configureApp (app.setup.ts)
 * so the http-surface e2e suite tests exactly what runs here; then
 * enableShutdownHooks() -> listen.
 */
async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));

  configureApp(app);

  const bootstrapLogger = new NestLogger('Bootstrap');
  app.enableShutdownHooks();
  const port = process.env.PORT ?? 4010;
  try {
    await app.listen(port);
  } catch (err) {
    // A taken port is almost always a SECOND API instance (a duplicate launcher run, or a
    // stale process still bound) — an operator state, not a code fault. Fail with a clear
    // one-line message and a clean exit instead of an unhandled EADDRINUSE stack trace.
    // We deliberately do NOT auto-pick another port the way Vite does: the frontend is wired
    // to a FIXED API origin (VITE_SUS_API_BASE), so moving the API would silently break it.
    // Free the port (stop the other instance) or set PORT to relocate the WHOLE stack.
    if ((err as NodeJS.ErrnoException)?.code === 'EADDRINUSE') {
      bootstrapLogger.error(
        `Port ${String(port)} is already in use — the SUS API is likely already running there. ` +
          `Not starting a second instance; exiting. Stop the other one (or set PORT) and retry.`,
      );
      await app.close().catch(() => undefined);
      process.exit(0);
    }
    throw err;
  }
}
void bootstrap();
