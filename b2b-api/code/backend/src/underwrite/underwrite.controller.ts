import {
  Body,
  Controller,
  ForbiddenException,
  forwardRef,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiSecurity,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { API_KEY_SECURITY_SCHEME } from '../docs/openapi.bootstrap';
import { UnderwriteService } from './underwrite.service';
import { ModeARequestDto, SYNC_POSITION_LIMIT } from './dto/mode-a.dto';
import { ModeBRequestDto } from './dto/mode-b.dto';
import { ModeCRequestDto } from './dto/mode-c.dto';
import { HostedLinkService } from '../plaid/hosted-link.service';
import { IngestService } from '../plaid/ingest.service';
import { JobsService } from '../jobs/jobs.service';
import { AuditService } from '../audit/audit.service';
import { readIdempotencyKey } from '../idempotency/idempotency-key';
import type { AuthedRequest, ApiKeyPrincipal } from '../auth/api-key.decorator';

/**
 * UnderwriteController — POST /v1/underwrite (Mode A, sync; Req 1/2).
 *
 * Guarded by the global ApiKeyGuard (APP_GUARD, Plan 08, ordered before the
 * throttler) — NOT @Public(). The guard attaches the principal (req.account,
 * req.apiKeyId, req.outputTier); the DTO is validated by the global ValidationPipe
 * (malformed input → 422, never a 500). The JSON body-size limit (set in main.ts)
 * returns 413 for an oversize body — that 256KB cap is now the T-09-21 DoS backstop
 * (the old `@ArrayMaxSize` positions cap was removed 2026-06-17).
 *
 * SYNC/ASYNC SPLIT (2026-06-17): a portfolio of 1..SYNC_POSITION_LIMIT positions is
 * underwritten SYNCHRONOUSLY here (inline tiered report, 200). A portfolio OVER the
 * limit is TRANSPARENTLY ENQUEUED onto the same async bulk lane as
 * POST /v1/underwrite/bulk (pg-boss, Plan 10) and a 202 async handle
 * ({ mode:'async_bulk', status:'queued', jobId, poll }) is returned; the caller polls
 * GET /v1/jobs/:id. The response is therefore POLYMORPHIC: inline report OR async
 * handle — a frontend branches on the `mode:'async_bulk'` discriminator + jobId.
 */

/**
 * The 202 async-handle schema (the overflow branch). Distinguishable from the inline
 * tiered report by the `mode:'async_bulk'` discriminator + the presence of `jobId`
 * (the report has report_id/decision_status and no mode/jobId).
 */
const ASYNC_BULK_HANDLE_SCHEMA = {
  type: 'object',
  properties: {
    mode: { type: 'string', enum: ['async_bulk'], example: 'async_bulk' },
    status: { type: 'string', enum: ['queued'], example: 'queued' },
    jobId: { type: 'string', example: 'job_3fa85f64', description: 'Opaque bulk job id.' },
    poll: {
      type: 'object',
      properties: {
        method: { type: 'string', example: 'GET' },
        url: { type: 'string', example: '/v1/jobs/job_3fa85f64' },
      },
    },
  },
};

/** Example 202 async handle (overflow → enqueued to the bulk lane). */
const ASYNC_BULK_HANDLE_EXAMPLE = {
  mode: 'async_bulk',
  status: 'queued',
  jobId: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
  poll: { method: 'GET', url: '/v1/jobs/3fa85f64-5717-4562-b3fc-2c963f66afa6' },
};

/**
 * The tiered underwrite response: a `oneOf` over the three FIELD_TIERS-generated
 * tier schemas injected into the OpenAPI document (Plan 04 buildAllTierSchemas →
 * Plan 11 openapi.bootstrap). getSchemaPath('UnderwriteReport_<tier>') resolves to
 * `#/components/schemas/UnderwriteReport_<tier>` — the injected keys. The presenting
 * key's output tier selects which shape is returned at runtime.
 */
/** The oneOf over the three FIELD_TIERS-generated tier schemas — the "Schema" (types) view. */
const TIERED_REPORT_SCHEMA = {
  oneOf: [
    { $ref: getSchemaPath('UnderwriteReport_base') },
    { $ref: getSchemaPath('UnderwriteReport_standard') },
    { $ref: getSchemaPath('UnderwriteReport_full') },
  ],
};

/** Example: an APPROVED full-tier report (self-reported provenance → unconnected_30pct).
 *  Includes the Phase-9 Bucket-A analytics (portfolio_value=base; var+concentration=full). */
export const REPORT_EXAMPLE_APPROVED = {
  report_id: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
  subject_ref: 'demo-subject-001',
  env: 'sandbox',
  schema_version: '1.0.0',
  credit_limit: 17302,
  decision_status: 'approved',
  apr_tier: 'unconnected_30pct',
  portfolio_value: 66000,
  ltv: 0.3,
  apr_bps: 3000,
  computedAt: '2026-06-04T12:00:00.000Z',
  reason_codes: [],
  inputs: { totalValue: 66000, positionCount: 2 },
  // VaR/CVaR ($ 1-day losses) across the three engine methods + ES99 (full tier).
  var: {
    parametric: { v90: 612, v95: 792, v99: 1124, v995: 1287, v999: 1618, es99: 1304, v99_pct: 0.017, port_vol_ann: 0.213 },
    monte_carlo: { v90: 598, v95: 781, v99: 1109, v995: 1271, v999: 1655, es99: 1298 },
    historical: { v90: 574, v95: 760, v99: 1183, v995: 1402, v999: 1791, es99: 1377 },
  },
  // Concentration risk (full tier). Effective N is the diversification proxy.
  concentration: {
    hhi: 0.516,
    effective_n: 1.94,
    max_weight: 0.59,
    max_ticker: 'AAPL',
    max_component_var: { ticker: 'AAPL', value: 712, pct_of_var: 63.4 },
  },
};

/** Example: a DENIED full-tier report (naked short call → hard reject; limit/ltv zeroed).
 *  No engine ran, so the analytics blob is null → var/concentration are null;
 *  portfolio_value falls back to the submitted inputs.totalValue (toFullReportRow). */
export const REPORT_EXAMPLE_DENIED = {
  report_id: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
  subject_ref: 'demo-denial-001',
  env: 'sandbox',
  schema_version: '1.0.0',
  credit_limit: 0,
  decision_status: 'denied',
  apr_tier: 'unconnected_30pct',
  portfolio_value: -650,
  ltv: 0,
  apr_bps: 3000,
  computedAt: '2026-06-04T12:00:00.000Z',
  reason_codes: ['naked_short_call'],
  inputs: { totalValue: -650, positionCount: 1 },
  var: null,
  concentration: null,
};

/** Example: an APPROVED report from a Plaid-CONNECTED pull (provenance → connected_12pct). */
export const REPORT_EXAMPLE_APPROVED_CONNECTED = {
  ...REPORT_EXAMPLE_APPROVED,
  subject_ref: 'demo-subject-002',
  apr_tier: 'connected_12pct',
  apr_bps: 1200,
};

/**
 * Build an @ApiOkResponse body that documents BOTH the tiered schema (the Swagger
 * "Schema" tab = the oneOf types) AND a set of named example responses (the
 * "Example Value" dropdown — e.g. approved vs denied), mirroring the request-body
 * examples. Callers pass the named examples appropriate to the endpoint's provenance.
 */
export function tieredReportResponse(
  examples?: Record<string, { summary?: string; value: unknown }>,
) {
  return {
    content: {
      'application/json': {
        schema: TIERED_REPORT_SCHEMA,
        ...(examples ? { examples } : {}),
      },
    },
  };
}

/** Back-compat: schema-only tiered response (no named examples). */
export const TIERED_REPORT_RESPONSE = tieredReportResponse();

@ApiTags('underwrite')
@ApiSecurity(API_KEY_SECURITY_SCHEME)
@Controller('v1/underwrite')
export class UnderwriteController {
  constructor(
    private readonly underwrite: UnderwriteService,
    private readonly hostedLink: HostedLinkService,
    private readonly ingest: IngestService,
    // forwardRef: JobsModule ↔ UnderwriteModule is a deliberate cycle (the worker
    // reuses UnderwriteService; this controller enqueues overflow via JobsService).
    @Inject(forwardRef(() => JobsService)) private readonly jobs: JobsService,
    private readonly audit: AuditService,
  ) {}

  @ApiOperation({
    summary: 'Underwrite from raw holdings (Mode A, sync with async overflow)',
    description:
      'Underwrite from self-reported raw holdings (provenance: unconnected_30pct). A ' +
      `portfolio of 1..${SYNC_POSITION_LIMIT} positions is underwritten SYNCHRONOUSLY ` +
      '(returns the tier-minimized report, 200). A portfolio OVER the limit is ' +
      'transparently ENQUEUED onto the async bulk lane and a 202 async handle ' +
      '({ mode:"async_bulk", status, jobId, poll }) is returned — poll GET /v1/jobs/:id ' +
      'for the result. The response is polymorphic: inline report (200) OR async handle ' +
      '(202); branch on the mode:"async_bulk" discriminator.',
  })
  @ApiBody({
    type: ModeARequestDto,
    examples: {
      approved: {
        summary: 'Approved portfolio (two equities)',
        value: {
          subject_ref: 'demo-subject-001',
          cash_value: 5000,
          positions: [
            { ticker: 'AAPL', quantity: 200, value: 36000, cost_basis: 24000, type: 'equity' },
            { ticker: 'VTI', quantity: 100, value: 25000, cost_basis: 20000, type: 'equity' },
          ],
        },
      },
      denied: {
        summary: 'Naked short call → hard reject',
        value: {
          subject_ref: 'demo-denial-001',
          positions: [
            {
              ticker: null,
              quantity: -100,
              value: -650,
              type: 'derivative',
              option_contract: {
                contract_type: 'call',
                expiration_date: '2026-12-18',
                strike_price: 220,
                underlying_security_ticker: 'AAPL',
              },
            },
          ],
        },
      },
    },
  })
  @ApiOkResponse({
    description:
      `Synchronous tiered report (1..${SYNC_POSITION_LIMIT} positions). Returned inline.`,
    ...tieredReportResponse({
      approved: { summary: 'Approved portfolio', value: REPORT_EXAMPLE_APPROVED },
      denied: { summary: 'Denied — naked short call', value: REPORT_EXAMPLE_DENIED },
    }),
  })
  @ApiResponse({
    status: 202,
    description:
      `Async overflow handle. A portfolio over ${SYNC_POSITION_LIMIT} positions is ` +
      'enqueued onto the bulk lane; poll the returned handle via GET /v1/jobs/:id.',
    content: {
      'application/json': {
        schema: ASYNC_BULK_HANDLE_SCHEMA,
        examples: {
          queued: { summary: 'Enqueued to the bulk lane', value: ASYNC_BULK_HANDLE_EXAMPLE },
        },
      },
    },
  })
  @Post()
  async underwriteModeA(
    @Body() dto: ModeARequestDto,
    @Req() req: AuthedRequest & { ip?: string; headers?: Record<string, string | string[]> },
    @Res({ passthrough: true }) res: Response,
  ) {
    const principal = this.principalFrom(req);

    // ≤ SYNC_POSITION_LIMIT → unchanged: inline synchronous tiered report (200).
    if (dto.positions.length <= SYNC_POSITION_LIMIT) {
      return this.underwrite.underwriteModeA(dto, principal, req.ip ?? 'unknown');
    }

    // > SYNC_POSITION_LIMIT → transparently enqueue onto the SAME async bulk lane as
    // POST /v1/underwrite/bulk (identical payload shape so the worker + the
    // GET /v1/jobs/:id poll behave identically). Returns a 202 self-describing handle.
    const idempotencyKey = this.headerKey(req);
    const payload = {
      request: dto,
      __principal: {
        apiKeyId: principal.apiKeyId,
        outputTier: principal.outputTier,
        rateTier: principal.rateTier,
      },
    };

    const enqueued = await this.jobs.enqueue({
      accountId: principal.accountId,
      env: principal.env,
      payload,
      idempotencyKey,
    });

    await this.audit.record({
      apiKeyId: principal.apiKeyId,
      endpoint: 'POST /v1/underwrite',
      subjectRef: dto.subject_ref,
      outcome: 'enqueued_overflow',
      sourceIP: req.ip ?? 'unknown',
    });

    res.status(HttpStatus.ACCEPTED);
    return {
      mode: 'async_bulk' as const,
      status: 'queued' as const,
      jobId: enqueued.jobId,
      poll: { method: 'GET' as const, url: `/v1/jobs/${enqueued.jobId}` },
    };
  }

  /**
   * Mode B (Plaid Hosted Link, D-19). Mints a Hosted Link for the subject and
   * returns the hosted URL — the caller redirects the consumer. The report is
   * produced ASYNCHRONOUSLY by the verified SESSION_FINISHED webhook
   * (POST /v1/plaid/webhook) and retrievable by report id / subject_ref. The mint
   * encodes the tenant context (accountId/env/subjectRef) and the minting key (its
   * id and tiers, never its secret) into the opaque client_user_id, so the webhook
   * persists the report under the right account+env and meters it under this key.
   */
  @ApiOperation({
    summary: 'Mint a Plaid Hosted Link (Mode B, async)',
    description:
      'Mints a Plaid Hosted Link for the subject and returns the hosted URL. The ' +
      'report is produced asynchronously by the verified SESSION_FINISHED webhook and ' +
      'retrieved via GET /v1/reports/:id (provenance: connected_12pct).',
  })
  @ApiBody({
    type: ModeBRequestDto,
    examples: {
      default: {
        summary: 'Mint a hosted link for a subject',
        value: { subject_ref: 'demo-subject-003' },
      },
    },
  })
  @Post('plaid-link')
  async underwriteModeB(@Body() dto: ModeBRequestDto, @Req() req: AuthedRequest) {
    return this.hostedLink.create(this.principalFrom(req), dto.subject_ref);
  }

  /**
   * Mode C (delegated Plaid access token, D-19). Pulls holdings server-side with
   * the caller-supplied access token, runs the SAME compute path with Plaid-verified
   * provenance (connected_12pct, D-18), and returns the tiered report INLINE (sync).
   * The access token is never echoed/logged/persisted (T-09-35).
   */
  @ApiOperation({
    summary: 'Underwrite from a delegated Plaid access token (Mode C, sync)',
    description:
      'Pulls holdings server-side with the caller-supplied Plaid access token, runs ' +
      'the shared compute path with Plaid-verified provenance (connected_12pct), and ' +
      'returns the tier-minimized report inline. The access token is never echoed/logged.',
  })
  @ApiBody({
    type: ModeCRequestDto,
    examples: {
      default: {
        summary: 'Delegated Plaid sandbox access token',
        value: { subject_ref: 'demo-subject-002', accessToken: 'access-sandbox-REPLACE-ME' },
      },
    },
  })
  @ApiOkResponse(
    tieredReportResponse({
      approved: { summary: 'Approved — Plaid-connected', value: REPORT_EXAMPLE_APPROVED_CONNECTED },
      denied: { summary: 'Denied — naked short call', value: REPORT_EXAMPLE_DENIED },
    }),
  )
  @Post('delegated')
  async underwriteModeC(@Body() dto: ModeCRequestDto, @Req() req: AuthedRequest & { ip?: string }) {
    const principal = this.principalFrom(req);
    const portfolio = await this.ingest.fromAccessToken(dto.accessToken);
    const modeDto = {
      subject_ref: dto.subject_ref,
      positions: portfolio.positions.map((p) => ({
        ticker: p.ticker,
        quantity: p.quantity,
        value: p.value,
        cost_basis: p.cost_basis,
        type: p.type,
        subtype: p.subtype,
        option_contract: p.option_contract as never,
        fixed_income: p.fixed_income as never,
        market_identifier_code: p.market_identifier_code,
        cfi_code: p.cfi_code,
        is_cash_equivalent: p.is_cash_equivalent,
      })),
      cash_value: portfolio.cash_value,
    } as ModeARequestDto;
    return this.underwrite.underwriteFromPortfolio(
      modeDto,
      principal,
      'connected_12pct',
      req.ip ?? 'unknown',
    );
  }

  /** Resolve the guard-attached principal; missing → 403 (guard normally guarantees it). */
  private principalFrom(req: AuthedRequest): ApiKeyPrincipal {
    if (!req.account || !req.apiKeyId || !req.outputTier || !req.rateTier) {
      throw new ForbiddenException();
    }
    return {
      accountId: req.account.id,
      env: req.account.env,
      outputTier: req.outputTier,
      rateTier: req.rateTier,
      apiKeyId: req.apiKeyId,
    };
  }

  /**
   * Read the optional Idempotency-Key header (Stripe-style; case-insensitive) so the
   * overflow-enqueue forwards it as the bulk lane's singletonKey (one job/key, D-20).
   * Mirrors JobsController.headerKey so the sync-overflow path and the explicit bulk
   * endpoint dedupe identically.
   */
  private headerKey(req: { headers?: Record<string, string | string[]> }): string | undefined {
    return readIdempotencyKey(req);
  }
}
