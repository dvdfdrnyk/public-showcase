import { Module } from '@nestjs/common';
import { TeamController } from './team.controller';
import { SettingsController } from './settings.controller';
import { TeamService } from './team.service';
import { AuthModule } from '../auth/auth.module';

/**
 * TeamModule (Plan 10-18, Task 2, req 2/3; feature-list section 11). Wires the team /
 * identity admin surface (TeamController) + the org settings surface
 * (SettingsController) + the org-scoped TeamService.
 *
 * PrismaModule + AuditModule are @Global (Wave 0 / 10-04) so PrismaService +
 * AuditService inject without an explicit import. AuthModule is imported for
 * AuthService.hashPassword (the invite path hashes the temporary credential).
 *
 * Team mutations are admin-only (@Roles('admin') on the controller, T-10-73) and
 * org-scoped (orgId IN every WHERE, D-19/T-10-74); deactivation sets the auth-reject
 * flag (T-10-75); invites are stored, not transmitted (T-10-77); retention config is
 * stored only (the enforcement JOB is Phase 11, T-10-76).
 */
@Module({
  imports: [AuthModule],
  controllers: [TeamController, SettingsController],
  providers: [TeamService],
  exports: [TeamService],
})
export class TeamModule {}
