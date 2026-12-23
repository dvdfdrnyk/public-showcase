import { Module } from '@nestjs/common';
import { DevController } from './dev.controller';
import { AuthModule } from '../auth/auth.module';

/**
 * DevModule (Plan 10-04) — the NODE_ENV-gated two-org seed + probe surface.
 * Registered in the AppModule graph ONLY outside production (app.module
 * conditional) so the destructive seed/reset routes never reach a live build;
 * the controller's requireDev() gate is the runtime belt-and-suspenders.
 *
 *   - AuthModule provides AuthService (the seed hashes passwords via
 *     AuthService.hashPassword).
 *   - PrismaModule is @Global (Wave 0) so PrismaService injects without an
 *     explicit import; the controller writes orgs/users/deals directly.
 */
@Module({
  imports: [AuthModule],
  controllers: [DevController],
})
export class DevModule {}
