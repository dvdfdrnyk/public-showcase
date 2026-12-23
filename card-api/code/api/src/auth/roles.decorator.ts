import { ForbiddenException, SetMetadata } from '@nestjs/common';
import type { Role } from './token-registry';

/**
 * Metadata key read by BearerAuthGuard via Reflector. A handler decorated with
 * `@Roles('devops')` is reachable only by a `devops` principal; a cardholder
 * token hitting it gets 403 (T-08-07 — elevation of privilege).
 */
export const ROLES_KEY = 'roles';

/**
 * Restrict a route handler to one or more roles.
 *
 *   @Roles('devops')              // dev/ops monitor + sim-drive only
 *   @Roles('cardholder', 'devops')
 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/**
 * Metadata key for routes the guard should not authenticate (health, etc).
 */
export const PUBLIC_KEY = 'isPublic';

/**
 * Marks a route as unauthenticated — the global BearerAuthGuard skips it.
 * Used for `/health` liveness/readiness probes.
 */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/**
 * Request shape after BearerAuthGuard runs: the guard attaches `userId` +
 * `userRole` onto the request object.
 */
export interface AuthedRequest {
  userId?: string;
  userRole?: Role;
}

/**
 * Enforce cardholder own-scope on `:userId`-parameterised routes (T-08-06 —
 * a cardholder cannot read another user's verdict). `devops` is all-scope and
 * bypasses the check.
 *
 *   assertOwnScope(req, paramUserId);  // throws 403 on cross-user access
 */
export function assertOwnScope(req: AuthedRequest, targetUserId: string): void {
  if (req.userRole === 'devops') return;
  if (req.userId !== targetUserId) {
    throw new ForbiddenException('cardholder may only access its own resources');
  }
}
