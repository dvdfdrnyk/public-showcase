import { HttpStatus, ValidationPipe, type MessageEvent } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { firstValueFrom, toArray, take, timeout } from 'rxjs';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { DealsSseController } from '../src/stream/deals-sse.controller';
import { DealEventsService } from '../src/stream/deal-events.service';
import type { AuthPrincipal } from '../src/auth/current-user.decorator';

/**
 * SSE emit-side e2e (Plan 10-08, Task 1 — D-02 invalidation, D-07 DB-as-bus,
 * T-10-37 cross-org isolation, T-10-38 unauthenticated -> 401).
 *
 * The headline contract: GET /deals/stream emits an org-scoped `deal_updated`
 * INVALIDATION signal ({ event, dealId } only — NO row data) when a parse_job
 * reaches a terminal state, scoped to the bearer's org. Org A NEVER receives org
 * B's events; an unauthenticated subscribe is rejected (401).
 *
 * Two layers are exercised:
 *   1. The org-scope FILTER (T-10-37) is proven deterministically by resolving the
 *      controller's Observable for an org-A principal and driving DealEventsService
 *      .emit() for org A + org B — asserting org A's stream carries org A's event
 *      and NOT org B's, and the payload is invalidation-only. (A real long-lived
 *      SSE socket over supertest is non-deterministic; the Observable IS the @Sse
 *      contract NestJS serializes, so this proves the same isolation invariant.)
 *   2. The AUTH GATE (T-10-38) is proven over real HTTP: an unauthenticated
 *      GET /deals/stream -> 401 (the route is guarded, not @Public).
 *
 * SUS_SSE_POLL_DISABLE=true keeps the background poll loop off so emit() is the
 * sole event source (deterministic). Runs against the live SUS DB on :5434 with an
 * explicit SUS_DATABASE_URL (project memory: never unset / :5432 / :5433).
 */
describe('deals SSE invalidation stream (e2e)', () => {
  let app: INestApplication;
  let controller: DealsSseController;
  let dealEvents: DealEventsService;

  const ORG_A = 'org_aaaa1111';
  const ORG_B = 'org_bbbb2222';

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.SUS_SSE_POLL_DISABLE = 'true';

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ bufferLogs: false });
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      }),
    );
    await app.init();

    controller = app.get(DealsSseController);
    dealEvents = app.get(DealEventsService);
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.SUS_SSE_POLL_DISABLE;
  });

  it('org A stream receives org A deal_updated as an invalidation signal (no row data)', async () => {
    const principalA: AuthPrincipal = { userId: 'u_a', orgId: ORG_A, role: 'rep' };

    // Resolve the FIRST event org A's stream emits, then drive emits.
    const first = firstValueFrom(
      controller.stream(principalA).pipe(take(1), timeout(2000)),
    );

    // Drive an org-A terminal flip onto the bus.
    dealEvents.emit({ event: 'deal_updated', dealId: 'deal_a0001', orgId: ORG_A });

    const ev = (await first) as MessageEvent;
    expect(ev.type).toBe('deal_updated');
    // Invalidation signal ONLY — event name + dealId, NO statement/transaction data.
    expect(ev.data).toEqual({ event: 'deal_updated', dealId: 'deal_a0001' });
    expect(Object.keys(ev.data as object).sort()).toEqual(['dealId', 'event']);
  });

  it('org A stream does NOT receive org B events (cross-org isolation, T-10-37)', async () => {
    const principalA: AuthPrincipal = { userId: 'u_a', orgId: ORG_A, role: 'rep' };

    // Collect every event org A sees until its OWN sentinel arrives. If org B's
    // event leaked, it would appear before the sentinel and fail the assertion.
    const collected = firstValueFrom(
      controller
        .stream(principalA)
        .pipe(
          take(1), // org A's stream stops at the first event it is allowed to see
          toArray(),
          timeout(2000),
        ),
    );

    // Emit org B's event FIRST (must be filtered out), then org A's sentinel.
    dealEvents.emit({ event: 'deal_updated', dealId: 'deal_b0001', orgId: ORG_B });
    dealEvents.emit({ event: 'file_parsed', dealId: 'deal_a_sentinel', orgId: ORG_A });

    const events = (await collected) as MessageEvent[];
    // The ONLY event org A sees is its own sentinel — org B's never arrived.
    expect(events).toHaveLength(1);
    expect(events[0].data).toEqual({ event: 'file_parsed', dealId: 'deal_a_sentinel' });
    const dealIds = events.map((e) => (e.data as { dealId: string }).dealId);
    expect(dealIds).not.toContain('deal_b0001');
  });

  it('unauthenticated GET /deals/stream -> 401 (guarded, T-10-38)', async () => {
    await request(app.getHttpServer()).get('/deals/stream').expect(401);
  });
});
