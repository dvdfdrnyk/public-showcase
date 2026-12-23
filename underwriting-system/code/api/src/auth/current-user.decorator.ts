import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Role } from './roles.decorator';

/**
 * The auth principal attached by JwtAuthGuard after a verified JWT (Plan 10-04).
 * Reimplemented standalone from the b2b-api api-key.decorator analog (D-04). The
 * shape is the SUS tenant identity carried on every authenticated request:
 *   { userId, orgId, role } — orgId is the tenant scope every owned query uses.
 */
export interface AuthPrincipal {
  userId: string;
  orgId: string;
  role: Role;
}

/** Request shape after JwtAuthGuard runs (the guard attaches `user`). */
export interface AuthedRequest {
  user?: AuthPrincipal;
}

/**
 * Param decorator returning the guard-attached principal for a handler:
 *
 *   listDeals(@CurrentUser() user: AuthPrincipal) { ... }
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthPrincipal | undefined => {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    return req.user;
  },
);
