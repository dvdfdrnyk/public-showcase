import { SetMetadata } from '@nestjs/common';

/**
 * @Roles('admin') metadata (Plan 10-04, req 2, T-10-14). Reimplemented standalone
 * from the b2b-api analog (D-04). The global RolesGuard reads ROLES_KEY via the
 * Reflector AFTER JwtAuthGuard has attached req.user, and 403s a principal whose
 * role is not in the required set.
 */
export type Role = 'rep' | 'admin';

export const ROLES_KEY = 'roles';

/** Restrict a route/handler to one or more roles (e.g. @Roles('admin')). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
