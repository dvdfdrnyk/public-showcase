import { Body, Controller, HttpCode, HttpStatus, Ip, Post } from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto } from './login.dto';
import { Public } from './public.decorator';

/**
 * AuthController (Plan 10-04, req 2). POST /auth/login is @Public() (the global
 * JwtAuthGuard skips it) and returns { token } on a valid email+password or 401
 * (UnauthorizedException from AuthService.login) otherwise, and 429 after too many
 * recent failures from the same address (LoginThrottle). Explicit 200 (not the
 * default 201) since login returns a token rather than creating a resource.
 */
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDto, @Ip() ip: string): Promise<{ token: string }> {
    return this.auth.login(dto.email, dto.password, ip);
  }
}
