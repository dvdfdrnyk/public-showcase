import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DealsSseController } from './deals-sse.controller';
import { DealEventsService } from './deal-events.service';

/**
 * StreamModule (Plan 10-08) — the SSE emit side of the D-02 push-then-read
 * contract. Reimplemented standalone (D-04).
 *
 *   - DealEventsService: the parse_job terminal-flip poll -> RxJS Subject bus.
 *   - DealsSseController: @Sse('deals/stream') filtered to the bearer's org.
 *
 * AuthModule is imported so the global JwtAuthGuard (an APP_GUARD using the
 * AuthModule-provided instance) governs /deals/stream — the route is NOT @Public,
 * so an unauthenticated subscribe is rejected (401, T-10-38). PrismaModule is
 * @Global, so PrismaService injects into DealEventsService without an explicit
 * import.
 *
 * DealEventsService is exported so a later worker-callback / NOTIFY bridge (Ph11)
 * can push events from another module without re-instantiating the bus.
 */
@Module({
  imports: [AuthModule],
  controllers: [DealsSseController],
  providers: [DealEventsService],
  exports: [DealEventsService],
})
export class StreamModule {}
