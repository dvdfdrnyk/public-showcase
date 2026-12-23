import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService } from './auth.service';
import { PUBLIC_KEY } from './public.decorator';
import type { AuthedRequest } from './current-user.decorator';

/**
 * Global JWT auth guard (Plan 10-04, T-10-15). Reimplemented standalone from the
 * b2b-api ApiKeyGuard / subscriber-auth.guard control flow (D-04 — no import).
 *
 *   1. @Public() routes (login, health) skip auth (Reflector PUBLIC_KEY).
 *   2. Read the Bearer token from the Authorization HEADER ONLY — never a query
 *      param (a query param would leak the token into access logs / referrers).
 *      Missing / malformed -> 401.
 *   3. Verify the JWT (AuthService.verify), then re-check the account in the
 *      database (AuthService.resolveActive) and attach the principal with the
 *      CURRENT role: req.user = { userId, orgId, role }. Invalid / expired token,
 *      unknown or deactivated user -> 401.
 *
 * Registered as the FIRST global APP_GUARD (before RolesGuard) in app.module so
 * RolesGuard can read the role off the attached principal.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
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
    if (!token) {
      throw new UnauthorizedException('missing bearer token');
    }
    const claimed = await this.auth.verify(token);
    if (!claimed) {
      throw new UnauthorizedException('invalid or expired token');
    }
    // The signature only proves who the user WAS at sign-in. Re-check the account so a
    // deactivated user is locked out and a role change applies on the next request.
    const principal = await this.auth.resolveActive(claimed);
    if (!principal) {
      throw new UnauthorizedException('invalid or expired token');
    }

    req.user = principal;
    return true;
  }

  /** Header-only Bearer extraction; null on missing/malformed (never a query param). */
  private extractBearer(header: string | string[] | undefined): string | null {
    const value = Array.isArray(header) ? header[0] : header;
    if (!value) return null;
    const [scheme, token] = value.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
    return token.trim();
  }
}
