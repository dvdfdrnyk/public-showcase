import { SetMetadata } from '@nestjs/common';

/**
 * @Public() metadata (Plan 10-04, T-10-15). Reimplemented standalone from the
 * b2b-api api-key.decorator analog (D-04 — no import). The global JwtAuthGuard
 * reads PUBLIC_KEY via the Reflector and SKIPS auth for routes marked @Public()
 * (login + health only — every other route requires a verified JWT).
 */
export const PUBLIC_KEY = 'isPublic';

/** Marks a route as unauthenticated — the global JwtAuthGuard skips it. */
export const Public = () => SetMetadata(PUBLIC_KEY, true);
