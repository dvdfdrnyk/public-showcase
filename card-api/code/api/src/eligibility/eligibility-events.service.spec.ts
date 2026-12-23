/**
 * Phase 5.1 D-09: EligibilityEventsService unit specs.
 *
 * Covers:
 *   - Transition detection (no-op when nothing changes; emit on outcome change;
 *     emit on reason-code add / remove; emit on first-ever evaluation).
 *   - Payload privacy (T-5.1-EVENT-PRIV): emitted payload has ONLY the 6 keys
 *     documented in CONTEXT.md D-09 — userId, previous_outcome, new_outcome,
 *     reason_codes_added, reason_codes_removed, timestamp. No position_ids,
 *     no classified_positions, no holdings.
 *   - Test-mode log-only path: when NODE_ENV === 'test', the publisher never
 *     calls PutEventsCommand — it only emits a logger.log call.
 *   - Failure handling: if a downstream publish path throws, the failure is
 *     caught + logged via logger.warn; no exception propagates to the caller.
 *
 * D-09 design: event delivery is best-effort. The DB row is the source of
 * truth. Phase 5.1 writes the row first, then emits. Phase 6.5 consumers
 * (LendAPI, NotificationModule, audit pipeline) subscribe asynchronously.
 */

import { Test } from '@nestjs/testing';
import { EligibilityEventsService } from './eligibility-events.service';
import { REASON_CODES } from '@23-street/risk-core';
import type { EligibilityOutcome, EligibilityReasonCode } from '@23-street/risk-core';

function rc(
  code: keyof typeof REASON_CODES,
  severity: EligibilityReasonCode['severity'] = 'hard_reject',
): EligibilityReasonCode {
  return {
    code: REASON_CODES[code],
    tier: 'L4',
    section: 'B',
    severity,
    position_ids: ['h-1'],
    detected_at: '2026-05-13T12:00:00.000Z',
  };
}

function eligibleOutcome(codes: EligibilityReasonCode[] = []): EligibilityOutcome {
  return {
    outcome: 'eligible',
    reasonCodes: codes,
    filteredHoldingIds: new Set(),
    engineInvoked: true,
  };
}

function hardRejectOutcome(codes: EligibilityReasonCode[]): EligibilityOutcome {
  return { outcome: 'hard_reject', reasonCodes: codes, engineInvoked: false };
}

function softDemoteOutcome(codes: EligibilityReasonCode[]): EligibilityOutcome {
  return {
    outcome: 'soft_demote',
    reasonCodes: codes,
    fallbackLimit: 1500,
    engineInvoked: false,
  };
}

async function buildService(): Promise<EligibilityEventsService> {
  const moduleRef = await Test.createTestingModule({
    providers: [EligibilityEventsService],
  }).compile();
  return moduleRef.get(EligibilityEventsService);
}

describe('EligibilityEventsService.publish — transition detection', () => {
  let service: EligibilityEventsService;
  let logSpy: jest.SpyInstance;

  beforeEach(async () => {
    service = await buildService();
    logSpy = jest.spyOn((service as any).logger, 'log');
  });

  afterEach(() => jest.restoreAllMocks());

  it('no-op when previous outcome equals current outcome AND reason codes identical', async () => {
    const codes = [rc('adr', 'position_drop')];
    const prev = eligibleOutcome(codes);
    const curr = eligibleOutcome(codes);

    await service.publish('u1', prev, curr);

    // logger.log called zero times — no event emitted.
    expect(logSpy).not.toHaveBeenCalled();
  });

  it('publishes when previous=null (first eligibility evaluation)', async () => {
    const curr = hardRejectOutcome([rc('naked_short_call')]);

    await service.publish('u1', null, curr);

    expect(logSpy).toHaveBeenCalledTimes(1);
    const payload = logSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.previous_outcome).toBeNull();
    expect(payload.new_outcome).toBe('hard_reject');
  });

  it('publishes when outcome transitions hard_reject → eligible', async () => {
    const prev = hardRejectOutcome([rc('naked_short_call')]);
    const curr = eligibleOutcome([]);

    await service.publish('u-recover', prev, curr);

    expect(logSpy).toHaveBeenCalledTimes(1);
    const payload = logSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.previous_outcome).toBe('hard_reject');
    expect(payload.new_outcome).toBe('eligible');
    expect(payload.reason_codes_removed).toEqual(['naked_short_call']);
    expect(payload.reason_codes_added).toEqual([]);
  });

  it('publishes when reason codes added (same outcome, growing reason set)', async () => {
    // e.g. user adds an ADR while remaining eligible.
    const prev = eligibleOutcome([rc('adr', 'position_drop')]);
    const curr = eligibleOutcome([
      rc('adr', 'position_drop'),
      rc('fixed_income', 'position_drop'),
    ]);

    await service.publish('u-add', prev, curr);

    expect(logSpy).toHaveBeenCalledTimes(1);
    const payload = logSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.reason_codes_added).toEqual(['fixed_income']);
    expect(payload.reason_codes_removed).toEqual([]);
  });

  it('publishes when reason codes removed (same outcome, shrinking reason set)', async () => {
    const prev = eligibleOutcome([
      rc('adr', 'position_drop'),
      rc('fixed_income', 'position_drop'),
    ]);
    const curr = eligibleOutcome([rc('adr', 'position_drop')]);

    await service.publish('u-remove', prev, curr);

    expect(logSpy).toHaveBeenCalledTimes(1);
    const payload = logSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.reason_codes_removed).toEqual(['fixed_income']);
    expect(payload.reason_codes_added).toEqual([]);
  });
});

describe('EligibilityEventsService.publish — log-only path (NODE_ENV=test OR AWS_REGION unset)', () => {
  it('uses log-only path when AWS_REGION is unset (local-dev default) — payload carries mode=log-only', async () => {
    // Local dev (.env.local) leaves AWS_REGION unset. The publisher takes the
    // log-only branch via the `!process.env.AWS_REGION` arm of the gate. This
    // spec defensively temp-unsets AWS_REGION in case the test runner has it
    // set, so the assertion holds regardless of NODE_ENV value.
    const prevAwsRegion = process.env.AWS_REGION;
    delete process.env.AWS_REGION;

    try {
      const service = await buildService();
      const logSpy = jest.spyOn((service as any).logger, 'log');

      const curr = softDemoteOutcome([rc('short_iron_condor', 'soft_demote')]);
      await service.publish('u-soft', null, curr);

      expect(logSpy).toHaveBeenCalledTimes(1);
      const payload = logSpy.mock.calls[0][0] as Record<string, unknown>;
      expect(payload.mode).toBe('log-only');
    } finally {
      if (prevAwsRegion !== undefined) process.env.AWS_REGION = prevAwsRegion;
    }
  });

  it('uses log-only path when NODE_ENV === "test" even if AWS_REGION IS set (test environment guard)', async () => {
    // Defensive guard: if a CI runner has AWS_REGION set but NODE_ENV=test,
    // we MUST NOT make real AWS calls. The publisher honors NODE_ENV=test
    // first.
    const prevAwsRegion = process.env.AWS_REGION;
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.AWS_REGION = 'us-east-1';
    process.env.NODE_ENV = 'test';

    try {
      const service = await buildService();
      const logSpy = jest.spyOn((service as any).logger, 'log');

      const curr = hardRejectOutcome([rc('naked_short_call')]);
      await service.publish('u-test-guard', null, curr);

      expect(logSpy).toHaveBeenCalledTimes(1);
      const payload = logSpy.mock.calls[0][0] as Record<string, unknown>;
      expect(payload.mode).toBe('log-only');
    } finally {
      if (prevAwsRegion === undefined) delete process.env.AWS_REGION;
      else process.env.AWS_REGION = prevAwsRegion;
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }
  });
});

describe('EligibilityEventsService.publish — T-5.1-EVENT-PRIV payload privacy', () => {
  it('emitted payload contains ONLY the 6 documented keys + mode (log-only); no position_ids, no classified_positions, no holdings', async () => {
    const service = await buildService();
    const logSpy = jest.spyOn((service as any).logger, 'log');

    const curr = hardRejectOutcome([rc('naked_short_call')]);

    await service.publish('user-12345-deadbeef', null, curr);

    expect(logSpy).toHaveBeenCalledTimes(1);
    const payload = logSpy.mock.calls[0][0] as Record<string, unknown>;
    const keys = Object.keys(payload).sort();

    // 6 D-09 contract keys + 1 internal `mode` marker added by the log-only path.
    // The `mode` key is for log inspection only and is NOT part of the
    // EventBridge Detail payload that publishes to production.
    expect(keys).toEqual(
      [
        'mode',
        'new_outcome',
        'previous_outcome',
        'reason_codes_added',
        'reason_codes_removed',
        'timestamp',
        'userId',
      ].sort(),
    );

    // Defense-in-depth: assert specific PII-bearing keys are NOT present.
    expect(payload).not.toHaveProperty('position_ids');
    expect(payload).not.toHaveProperty('positionIds');
    expect(payload).not.toHaveProperty('classified_positions');
    expect(payload).not.toHaveProperty('classifiedPositions');
    expect(payload).not.toHaveProperty('holdings');
    expect(payload).not.toHaveProperty('securities');
  });

  it('reason_codes_added / reason_codes_removed contain ONLY string codes, NOT full EligibilityReasonCode objects (no position_ids leak via the reason-code arrays)', async () => {
    const service = await buildService();
    const logSpy = jest.spyOn((service as any).logger, 'log');

    const codeWithPositions: EligibilityReasonCode = {
      code: REASON_CODES.naked_short_call,
      tier: 'L4',
      section: 'B',
      severity: 'hard_reject',
      position_ids: ['internal-uuid-not-to-leak'],
      detected_at: '2026-05-13T12:00:00.000Z',
    };
    const curr = hardRejectOutcome([codeWithPositions]);

    await service.publish('u-priv', null, curr);

    const payload = logSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.reason_codes_added).toEqual(['naked_short_call']);
    // Stringify the entire payload and assert the position-id is NOT anywhere in it.
    expect(JSON.stringify(payload)).not.toContain('internal-uuid-not-to-leak');
  });
});

describe('EligibilityEventsService.publish — failure handling', () => {
  it('does NOT throw when an internal publishing path errors — failures are swallowed + logged', async () => {
    const service = await buildService();
    // Force the log call itself to throw — simulates a downstream failure.
    jest.spyOn((service as any).logger, 'log').mockImplementationOnce(() => {
      throw new Error('boom-inside-logger');
    });
    const warnSpy = jest.spyOn((service as any).logger, 'warn');

    const curr = hardRejectOutcome([rc('naked_short_call')]);

    // Must not throw.
    await expect(service.publish('u-fail', null, curr)).resolves.toBeUndefined();
    expect(warnSpy).toHaveBeenCalled();
  });
});
