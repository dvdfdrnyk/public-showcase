import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { TeamService } from './team.service';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';
import { AssignRoleDto, InviteUserDto } from './dto/team.dto';

/**
 * TeamController (Plan 10-18, Task 2, req 2/3; feature-list section 11). The team /
 * identity admin surface. NOT @Public(), so the global JwtAuthGuard requires a
 * verified JWT and attaches req.user; orgId comes from the verified token, NEVER the
 * URL/body (D-19, T-10-74).
 *
 * ADMIN-ONLY MUTATIONS (T-10-73, mirrors the 10-10 lender-criteria admin gate):
 * every team mutation (invite / role / deactivate) carries @Roles('admin') so a rep
 * hitting it gets 403 (the RolesGuard runs after the JwtAuthGuard). The READ (the
 * team roster) is open to any authenticated principal in the org — a rep can see the
 * team but cannot change it.
 *
 *   - GET   /team                        org-scoped roster (any role)
 *   - POST  /team/invite                 create a member (@Roles('admin')) -> 201
 *   - PATCH /team/:userId/role           reassign role (@Roles('admin'))
 *   - PATCH /team/:userId/deactivate     deactivate (@Roles('admin'))
 */
@Controller('team')
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get()
  async list(@CurrentUser() user: AuthPrincipal) {
    return this.team.list({ orgId: user.orgId });
  }

  @Post('invite')
  @Roles('admin')
  async invite(@CurrentUser() user: AuthPrincipal, @Body() dto: InviteUserDto) {
    return this.team.invite(
      { orgId: user.orgId, actorId: user.userId },
      { email: dto.email, password: dto.password, role: dto.role },
    );
  }

  @Patch(':userId/role')
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  async assignRole(
    @CurrentUser() user: AuthPrincipal,
    @Param('userId') userId: string,
    @Body() dto: AssignRoleDto,
  ) {
    return this.team.assignRole(
      { orgId: user.orgId, actorId: user.userId },
      userId,
      dto.role,
    );
  }

  @Patch(':userId/deactivate')
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  async deactivate(
    @CurrentUser() user: AuthPrincipal,
    @Param('userId') userId: string,
  ) {
    return this.team.deactivate(
      { orgId: user.orgId, actorId: user.userId },
      userId,
    );
  }
}
