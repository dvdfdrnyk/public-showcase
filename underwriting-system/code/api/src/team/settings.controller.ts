import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Put,
} from '@nestjs/common';
import { TeamService } from './team.service';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';
import { SetRetentionDto } from './dto/team.dto';

/**
 * SettingsController (Plan 10-18, Task 2; feature-list section 11). The org settings
 * surface backing screen 10. NOT @Public(), so the global JwtAuthGuard requires a
 * verified JWT; orgId comes from the verified token, NEVER the body (D-19).
 *
 *   - GET /settings              sending-identity + plan/usage + retention config (any role).
 *   - PUT /settings/retention    store the retention-policy CONFIGURATION (@Roles('admin'),
 *                                T-10-73). This ONLY stores the setting; it does NOT run a
 *                                deletion job (the enforcement JOB is Phase 11, T-10-76).
 *
 * sending-identity + plan/usage are DISPLAY-only for this wave (no live billing — Stripe
 * is P2; no email transmission — Phase 10 sends nothing).
 */
@Controller('settings')
export class SettingsController {
  constructor(private readonly team: TeamService) {}

  @Get()
  async getSettings(@CurrentUser() user: AuthPrincipal) {
    return this.team.getSettings({ orgId: user.orgId });
  }

  @Put('retention')
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  async setRetention(
    @CurrentUser() user: AuthPrincipal,
    @Body() dto: SetRetentionDto,
  ) {
    return this.team.setRetention(
      { orgId: user.orgId, actorId: user.userId },
      dto.retentionDays,
    );
  }
}
