import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PUBLIC_KEY, ROLES_KEY } from './roles.decorator';
import { TokenRegistry, type Role } from './token-registry';

/**
 * Demo bearer-token guard (Req 11). Mirrors PlaidWebhookGuard's CanActivate
 * shape. NO Cognito — tokens are opaque pre-seeded secrets resolved by
 * TokenRegistry (D-08 / D-24).
 *
 *   1. `@Public()` routes (e.g. /health) skip auth entirely.
 *   2. Read `Authorization: Bearer <token>`; missing/invalid → 401 (T-08-05).
 *   3. Resolve `{ userId, role }` and attach to the request.
 *   4. If the handler declares `@Roles(...)` and the principal's role is not
 *      among them → 403 (T-08-07).
 *
 * Per-resource own-scope (cardholder can't read another user's verdict,
 * T-08-06) is enforced at the controller via `assertOwnScope` because it needs
 * the route's `:userId` param.
 */
@Injectable()
export class BearerAuthGuard implements CanActivate {
  constructor(
    private readonly registry: TokenRegistry,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | string[] | undefined>;
      userId?: string;
      userRole?: Role;
    }>();

    const token = this.extractBearer(req.headers['authorization']);
    const principal = this.registry.resolveToken(token);
    if (!principal) {
      throw new UnauthorizedException('invalid or missing bearer token');
    }

    req.userId = principal.userId;
    req.userRole = principal.role;

    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requiredRoles && requiredRoles.length > 0) {
      if (!requiredRoles.includes(principal.role)) {
        throw new ForbiddenException('insufficient role for this resource');
      }
    }

    return true;
  }

  private extractBearer(
    header: string | string[] | undefined,
  ): string | null {
    const value = Array.isArray(header) ? header[0] : header;
    if (!value) return null;
    const [scheme, token] = value.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
    return token.trim();
  }
}
