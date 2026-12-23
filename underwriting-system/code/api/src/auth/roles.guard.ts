import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY, type Role } from './roles.decorator';
import type { AuthedRequest } from './current-user.decorator';

/**
 * Global role guard (Plan 10-04, req 2, T-10-14). Reimplemented standalone (D-04).
 *
 * Reads the @Roles(...) metadata via Reflector. A handler/class with NO @Roles
 * is open to any authenticated principal (JwtAuthGuard already required a valid
 * token). When @Roles is present, a principal whose role is not in the required
 * set gets 403 — a rep hitting an @Roles('admin') route is rejected; an admin
 * passes.
 *
 * Registered as the SECOND global APP_GUARD (AFTER JwtAuthGuard) so req.user is
 * already attached. @Public() routes never reach a protected handler so they are
 * implicitly exempt; a missing principal on a non-public route is treated as a
 * forbidden state (defence in depth — JwtAuthGuard should already have 401'd).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required || required.length === 0) return true;

    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const role = req.user?.role;
    if (!role || !required.includes(role)) {
      throw new ForbiddenException('insufficient role');
    }
    return true;
  }
}
