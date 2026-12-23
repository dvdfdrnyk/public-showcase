import { IsEmail, IsIn, IsInt, IsString, Length, Max, Min } from 'class-validator';
import type { Role } from '../../auth/roles.decorator';

/**
 * Team / settings DTOs (Plan 10-18, Task 2, req 2). Every field is class-validator
 * constrained so a malformed body is a 422 (the global ValidationPipe,
 * errorHttpStatusCode UNPROCESSABLE_ENTITY), NEVER a 500. The global pipe runs with
 * whitelist:true, so an unlisted field is stripped — a body cannot smuggle an orgId
 * or any server-owned field (orgId always comes from the verified JWT, D-19).
 */

/** The two assignable roles (req 2). */
export const ROLES = ['rep', 'admin'] as const;

/** InviteUserDto — the admin-only new-member intake. Email + temporary credential + role. */
export class InviteUserDto {
  @IsEmail({}, { message: 'email must be a valid email address' })
  email!: string;

  /**
   * The invited member's initial credential. Phase 10 stores it (bcrypt-hashed) so
   * the invited user can authenticate; the email-send is Phase 11 (T-10-77 — the
   * invite is stored, NOT transmitted). A length floor blocks an empty credential.
   */
  @IsString()
  @Length(8, 200)
  password!: string;

  @IsIn(ROLES, { message: `role must be one of ${ROLES.join(', ')}` })
  role!: Role;
}

/** AssignRoleDto — the admin-only role reassignment body. */
export class AssignRoleDto {
  @IsIn(ROLES, { message: `role must be one of ${ROLES.join(', ')}` })
  role!: Role;
}

/**
 * SetRetentionDto — the admin-only retention-policy CONFIGURATION body (T-10-76).
 * retentionDays is stored as the configured setting; NOTHING in Phase 10 reads it to
 * delete data (the retention/deletion enforcement JOB is Phase 11). Bounded 1..3650
 * (a day floor + a ~10-year ceiling) so a nonsensical value is a 422.
 */
export class SetRetentionDto {
  @IsInt()
  @Min(1)
  @Max(3650)
  retentionDays!: number;
}
