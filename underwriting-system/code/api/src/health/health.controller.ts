import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/public.decorator';

/**
 * Liveness route. @Public() so the global JwtAuthGuard (Plan 10-04) skips it —
 * health must answer without a token. The jest e2e smoke (test/health.e2e-spec.ts)
 * hits this.
 */
@Controller('health')
export class HealthController {
  @Public()
  @Get()
  check(): { status: string } {
    return { status: 'ok' };
  }
}
