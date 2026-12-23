import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiKeyRegistry } from './api-key.registry';
import { type AuthedRequest, PUBLIC_KEY } from './api-key.decorator';

/**
 * Global B2B API-key guard (Plan 03, Req 5). Mirrors apps/api's
 * BearerAuthGuard control flow, swapping the principal shape:
 *
 *   1. @Public() routes (health, Plaid webhook, /docs) skip auth.
 *   2. Read `Authorization: Bearer sk_<env>_<random>` (header-only, over TLS —
 *      D-25); missing / malformed → 401.
 *   3. Resolve the key server-side via the hash-at-rest registry; unknown /
 *      revoked / disabled → 401 (T-09-07/10).
 *   4. Attach the principal: req.account.{id,env} + apiKeyId + outputTier +
 *      rateTier, so downstream guards/controllers read without re-resolving.
 *
 * APP_GUARD registration (ordered before the throttler) happens in Plan 08's
 * app.module wiring; this class is exported by AuthModule.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly registry: ApiKeyRegistry,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<
      AuthedRequest & {
        headers: Record<string, string | string[] | undefined>;
      }
    >();

    const token = this.extractBearer(req.headers['authorization']);
    const principal = await this.registry.resolveKey(token);
    if (!principal) {
      throw new UnauthorizedException('invalid or missing API key');
    }

    req.account = { id: principal.accountId, env: principal.env };
    req.apiKeyId = principal.apiKeyId;
    req.outputTier = principal.outputTier;
    req.rateTier = principal.rateTier;

    return true;
  }

  /** Copy of apps/api auth.guard.ts:69-77 — header-only, null on malformed. */
  private extractBearer(header: string | string[] | undefined): string | null {
    const value = Array.isArray(header) ? header[0] : header;
    if (!value) return null;
    const [scheme, token] = value.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
    return token.trim();
  }
}
