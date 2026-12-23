import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { randomBytes } from 'node:crypto';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';
import { LoginThrottle } from './login-throttle';
import { AuditModule } from '../audit/audit.module';

/**
 * AuthModule (Plan 10-04, req 2). Reimplemented standalone from b2b-api (D-04).
 *
 * SECRET DISCIPLINE (HMAC-secret-from-env, mirrors subscriber-auth.guard:65-68):
 * the JWT signing secret is SUS_JWT_SECRET. In production a missing, short or
 * placeholder secret is a fail-loud configuration error (throw at module load:
 * no silent insecure default in a live build). Outside production a per-process random fallback
 * keeps the dev/test loop working without a configured secret, at the cost of
 * tokens not surviving a restart. A 12h expiry bounds a leaked token's lifetime.
 *
 * Exports AuthService + the two guards so app.module can register them as the
 * ordered global APP_GUARDs (JwtAuthGuard then RolesGuard).
 */
/** The shortest signing secret accepted in production (32 bytes of entropy as hex or base64). */
export const MIN_PRODUCTION_SECRET_LENGTH = 32;

/** Placeholder values from the docs and templates; a production build must never sign with one. */
const PLACEHOLDER_SECRETS = new Set(['change-me', 'local-dev-secret-change-me', 'secret', 'changeme']);

export function resolveJwtSecret(env: NodeJS.ProcessEnv = process.env): string {
  const secret = env.SUS_JWT_SECRET;
  if (env.NODE_ENV === 'production') {
    if (!secret) {
      throw new Error(
        'SUS_JWT_SECRET is required in production. Refusing to sign JWTs with an insecure default.',
      );
    }
    if (secret.length < MIN_PRODUCTION_SECRET_LENGTH || PLACEHOLDER_SECRETS.has(secret)) {
      throw new Error(
        `SUS_JWT_SECRET is too weak for production: use at least ${MIN_PRODUCTION_SECRET_LENGTH} random characters, not a placeholder.`,
      );
    }
    return secret;
  }
  // A placeholder copied from .env.example counts as unset: a published value must never sign.
  if (secret && secret.length > 0 && !PLACEHOLDER_SECRETS.has(secret)) return secret;
  // Non-production fallback: unguessable per-process secret (tokens do not
  // survive a restart, which is fine for dev/test).
  return randomBytes(32).toString('hex');
}

@Module({
  imports: [
    AuditModule,
    JwtModule.register({
      secret: resolveJwtSecret(),
      // Pin the algorithm on both sides so a token can never pick its own (no "none", no RS/HS
      // confusion).
      signOptions: { expiresIn: '12h', algorithm: 'HS256' },
      verifyOptions: { algorithms: ['HS256'] },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, RolesGuard, LoginThrottle],
  exports: [AuthService, JwtAuthGuard, RolesGuard],
})
export class AuthModule {}
