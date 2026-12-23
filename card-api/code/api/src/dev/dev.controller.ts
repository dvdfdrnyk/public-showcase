// REMOVE WITH /dev/seed-user when real auth lands (Phase 3).
// Both endpoints are NODE_ENV-gated and exist only to seed test state
// from outside the application (CLI scripts, fixtures).

import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PlaidApi, Products } from 'plaid';
import { PrismaService } from '../prisma/prisma.service';
import { Public } from '../auth/roles.decorator';
import { EligibilityService } from '../eligibility/eligibility.service';
import { SESSION_STORE } from '../risk-engine/sim/session-store.provider';
import type { InMemorySessionStore } from '../risk-engine/sessionstore/memory';
import { PortfolioService } from '../portfolio/portfolio.service';
import { RiskEngineService } from '../risk-engine/risk-engine.service';
import { MarketDataService } from '../market-data/market-data.service';
import { PLAID_CLIENT } from '../portfolio/plaid/plaid-client.provider';
import { PlaidSecretsService } from '../portfolio/secrets/plaid-secrets.service';
import {
  ROSTER,
  type RosterEntry,
  type RosterHolding,
} from './seed-roster';
import {
  SANDBOX_INSTITUTION_ID,
  buildSandboxCustomUserConfig,
  buildCustomUserConfig,
  type CustomHolding,
  type PlaidCustomUserConfig,
} from './sandbox-custom-user';
import { LIVE_ROSTER } from './roster-live';
import { LiveSimService } from '../risk-engine/live-sim/live-sim.service';
import { DevRouteGuard } from './dev-route.guard';
import {
  DevAttachDto,
  DevSpeedDto,
  DevUserDto,
  SeedPortfolioDto,
  SeedUserDto,
} from './dto/dev.dto';

interface SeedHolding {
  ticker: string;
  quantity: number;
  institutionValue: number;
  costBasis?: number;
  closePrice?: number;
}

/** GET /dev/roster row — the monitor's portfolio-overview enumeration (08-11). */
interface RosterStatusRow {
  userId: string;
  role: 'cardholder' | 'devops';
  state: string;
  label: string;
  connectionStatus: 'connected' | 'unconnected';
}

// NODE_ENV-gated seeding controller (DevModule is only imported outside
// production). @Public() at the class level exempts every route from the
// global BearerAuthGuard — CLI scripts / fixtures hit these without a token.
// That is a local-demo choice, held in place by four gates: DevModule is not
// loaded under NODE_ENV=production, requireDev() needs DEV_ENDPOINTS_ENABLED
// (or the test runner), the compose file publishes the API on 127.0.0.1 only,
// and DevRouteGuard refuses cross-site browser requests and non-local Host
// names (DNS rebinding). See the Security model in card-api/PROJECT-DETAILS.md.
@Public()
@UseGuards(DevRouteGuard)
@Controller('dev')
export class DevController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eligibility: EligibilityService,
    @Inject(SESSION_STORE) private readonly sessionStore: InMemorySessionStore,
    private readonly portfolio: PortfolioService,
    private readonly riskEngine: RiskEngineService,
    private readonly marketData: MarketDataService,
    @Inject(PLAID_CLIENT) private readonly plaid: PlaidApi,
    private readonly liveSim: LiveSimService,
    private readonly secrets: PlaidSecretsService,
  ) {}

  // Freshness probe for the launcher's stale-reseed gate. Displayed holding
  // prices are frozen at seed time (institution_price / close_price), and the
  // launcher's old seed-if-EMPTY check never re-ran on a persisted volume — so a
  // demo could show prices many days stale. Returns the most-recent holding
  // price_as_of + how stale it is so start-risk-engine.mjs can re-seed when the
  // stored prices have gone stale, not only when the DB is empty.
  @Get('data-freshness')
  async dataFreshness() {
    this.requireDev();
    const agg = await this.prisma.portfolioHolding.aggregate({
      _max: { priceAsOf: true },
    });
    const freshest = agg._max.priceAsOf ?? null;
    const stalenessHours = freshest
      ? (Date.now() - freshest.getTime()) / 3_600_000
      : null;
    return {
      freshestPriceAsOf: freshest ? freshest.toISOString() : null,
      stalenessHours,
    };
  }

  @Post('seed-user')
  async seedUser(@Body() body: SeedUserDto = {}) {
    this.requireDev();
    const email = body.email ?? `local-${Date.now()}@local.test`;
    const user = await this.prisma.user.create({ data: { email } });
    return { id: user.id, email: user.email };
  }

  // Seeds a synthetic plaid_item + securities + portfolio_holdings for the
  // given user. No Plaid Link round-trip — bypasses link/exchange entirely
  // so engine tests can run with deterministic, hand-picked holdings.
  // Used by test-engine-live.mjs and parallel test fixtures.
  @Post('seed-portfolio')
  async seedPortfolio(
    @Body() body: SeedPortfolioDto,
  ) {
    this.requireDev();
    if (!body?.userId) throw new BadRequestException('userId required');
    if (!Array.isArray(body?.holdings) || body.holdings.length === 0) {
      throw new BadRequestException('holdings required');
    }
    return this.materializeAccount(body.userId, `synthetic-${Date.now()}`, 'Synthetic Brokerage (test)', body.holdings);
  }

  // Phase 08 resume: POST /dev/seed-plaid-sandbox — seed a REAL Plaid Sandbox
  // connection (not synthetic) for the given user using the custom-user override
  // so investments come back as the real mock portfolio (priceable tickers).
  // Mints a public token server-side then runs the SAME exchange + reassess path
  // a live Link connect uses — so accountsSnapshot, holdings, securities, ACATS,
  // and the connected verdict all land exactly as a real connect would, minus the
  // Link UI. The real Link flow remains intact for live "connect" moments.
  @Post('seed-plaid-sandbox')
  async seedPlaidSandbox(@Body() body: DevUserDto = {}) {
    this.requireDev();
    if (!body?.userId) throw new BadRequestException('userId required');
    const user = await this.prisma.user.findUnique({ where: { id: body.userId } });
    if (!user) {
      throw new BadRequestException(
        `user ${body.userId} not found — seed the user (e.g. POST /dev/seed-roster) first`,
      );
    }

    // Clean re-seed: drop existing connections so a re-run lands a single item
    // (each sandbox create mints a fresh, unique Plaid item_id — without this the
    // user would accumulate duplicate connected brokerages).
    await this.clearUserConnections(body.userId);

    const config = buildSandboxCustomUserConfig();
    const pub = await this.plaid.sandboxPublicTokenCreate({
      institution_id: SANDBOX_INSTITUTION_ID,
      initial_products: [Products.Investments],
      options: {
        override_username: 'user_custom',
        override_password: JSON.stringify(config),
      },
    });

    // Reuse the real exchange path: ingests holdings + securities + accountsSnapshot
    // transactionally, exactly like POST /portfolio/exchange-token.
    const result = await this.portfolio.exchangePublicToken(
      body.userId,
      pub.data.public_token,
    );

    // Mirror PortfolioController.exchangeToken: recompute + persist the verdict so
    // the connected verdict fires (best-effort — a reassess failure must not fail
    // the already-committed seed).
    try {
      const summary = await this.portfolio.getSummary(body.userId);
      await this.riskEngine.assess(body.userId, summary);
    } catch {
      // best-effort; eligibility/verdict refine on the next /portfolio/refresh.
    }

    return {
      userId: body.userId,
      itemId: result.itemId,
      institutionName: result.institutionName,
      positionsSeeded: config.override_accounts[0].holdings.length,
    };
  }

  // ── 08-10 W2: the curated 4-state roster ──────────────────────────────────
  //
  // POST /dev/seed-roster — materializes the full seed-roster.ts (users + Plaid
  // items + securities + holdings) for the 4 demo states. Idempotent on the user
  // (looked up by `${userId}@roster.local`); re-seeding replaces the user's items
  // + holdings so a re-run lands a clean roster. The unconnected user gets a User
  // row but NO plaidItem (so its connectionStatus is 'unconnected').
  @Post('seed-roster')
  async seedRoster() {
    this.requireDev();
    const results: Array<{
      userId: string;
      dbUserId: string;
      state: string;
      itemIds: string[];
      holdingsSeeded: number;
    }> = [];

    for (const entry of ROSTER) {
      const user = await this.upsertRosterUser(entry);
      // Clear any prior connections for a clean re-seed (idempotent).
      await this.clearUserConnections(user.id);

      const itemIds: string[] = [];
      let holdingsSeeded = 0;
      for (const acct of entry.accounts) {
        const res = await this.materializeAccount(
          user.id,
          `${acct.itemLabel}-${Date.now()}`,
          acct.institutionName,
          acct.holdings,
        );
        itemIds.push(res.itemId);
        holdingsSeeded += res.holdingIds.length;
        // Portfolio copy: with the local Plaid stand-in, give each seeded
        // account a stand-in access token, so Refresh and the daily refresh
        // job work on it like on a linked account.
        if (process.env.PLAID_MODE === 'standin') {
          await this.secrets.putAccessToken(
            user.id,
            res.itemId,
            `access-standin-roster-${acct.itemLabel}`,
          );
        }
      }

      // Phase 5.1 D-04: evaluate eligibility on the just-seeded holdings so the
      // eligibility_evaluations row EXISTS for the verdict gate. Without it,
      // /portfolio/summary finds no row → falls through to the engine →
      // demo-ineligible surfaces a placeholder "eligible" verdict instead of the
      // naked_short_call hard_reject (the classifier is structural — it rejects
      // even though the option leg carries no market-data ticker). Connected
      // users only; the unconnected path correctly handles a null outcome.
      // Best-effort: a classifier failure must not break seeding (D-04).
      if (entry.accounts.length > 0) {
        try {
          await this.eligibility.evaluate(user.id, 'scheduled');
          // If the gate hard-rejected, persist a denial snapshot so the verdict
          // READ path (GET /risk/:userId — read by BOTH the dev/ops monitor and
          // the cardholder) reflects it. assess() is never called on a
          // hard_reject (it's gated upstream), so without a persisted denial the
          // monitor reads a stale/placeholder verdict and mislabels the account
          // "eligible". reasonCodes carry 'eligibility_hard_reject' so the
          // monitor's verdictTier renders "denied" and the cardholder read
          // derives denied=true (CR-03). Mirrors the synthetic shape that
          // /portfolio/summary already returns for hard_reject.
          const outcome = await this.eligibility.getLatest(user.id);
          if (
            outcome &&
            (outcome.outcome === 'hard_reject' ||
              outcome.outcome === 'classifier_error')
          ) {
            await this.prisma.riskAssessment.create({
              data: {
                userId: user.id,
                aprTier: 'unconnected_30pct',
                aprBps: 3000,
                creditLimitRecommendation: 0,
                ltv: null,
                reasonCodes: [
                  'eligibility_hard_reject',
                  ...outcome.reasonCodes.map((r) => r.code),
                ],
                inputs: {
                  totalPortfolioValue: 0,
                  activeItemCount: itemIds.length,
                  lastPortfolioRefresh: null,
                },
              },
            });
          }
        } catch {
          // best-effort — the gate degrades to engine fall-through on failure.
        }
      }

      results.push({
        userId: entry.userId,
        dbUserId: user.id,
        state: entry.state,
        itemIds,
        holdingsSeeded,
      });
    }

    return { seeded: results.length, roster: results };
  }

  // Phase 08 resume: POST /dev/seed-roster-live — seed the CONNECTED roster states
  // as GENUINE Plaid connections (real-ticker portfolios from roster-live.ts, sized
  // with real closes), so the demo runs Plaid → engine → app/dev-panel end-to-end
  // instead of synthetic values. Unconnected prospects are intentionally skipped
  // (they pull a config on live connect). Each account uses the same exchange +
  // reassess path a real connect uses; multi-account exchanges twice under one user.
  @Post('seed-roster-live')
  async seedRosterLive() {
    this.requireDev();
    const priceAsOf = new Date().toISOString().slice(0, 10);
    const results: Array<{
      userId: string;
      state: string;
      itemIds: string[];
      accounts: number;
    }> = [];

    for (const live of LIVE_ROSTER) {
      const entry = ROSTER.find((e) => e.userId === live.userId);
      if (!entry) continue;
      const user = await this.upsertRosterUser(entry);
      await this.clearUserConnections(user.id);

      const itemIds: string[] = [];

      // Equity accounts — fetch real closes, size quantities to the target MV.
      for (const acct of live.equityAccounts ?? []) {
        const holdings: CustomHolding[] = [];
        for (const pos of acct.positions) {
          const payload = await this.marketData.getTicker(pos.ticker, '1y');
          const lastClose = payload.lastClose;
          const quantity = Math.max(1, Math.round((acct.targetMV * pos.weight) / lastClose));
          // Cost basis ≈ the earliest (≈1y-ago) close × shares, so per-position PnL
          // reflects the REAL trailing-1y return instead of 0 (Plaid sandbox carries
          // no entry/acquisition data for custom holdings).
          const entry =
            payload.adjClose.find((c) => c != null && Number.isFinite(c)) ?? lastClose;
          holdings.push({
            ticker: pos.ticker,
            quantity,
            price: lastClose,
            costBasis: quantity * entry,
          });
        }
        const config = buildCustomUserConfig({
          accountName: acct.accountName,
          accountMask: acct.mask,
          priceAsOf,
          holdings,
        });
        itemIds.push(await this.exchangeCustomUserItem(user.id, acct.institutionId, config));
      }

      // Option account — the ineligible naked-short-call leg (fixed price, no fetch).
      if (live.optionAccount) {
        const o = live.optionAccount;
        const config = buildCustomUserConfig({
          accountName: o.accountName,
          accountMask: o.mask,
          priceAsOf,
          holdings: [
            {
              ticker: o.optionTicker,
              name: `${o.underlying} ${o.contractType} ${o.strikePrice}`,
              quantity: o.contracts,
              price: o.pricePerContract,
              securityType: 'derivative',
              optionContract: {
                contract_type: o.contractType,
                expiration_date: o.expirationDate,
                strike_price: o.strikePrice,
                underlying_security_ticker: o.underlying,
              },
            },
          ],
        });
        itemIds.push(await this.exchangeCustomUserItem(user.id, o.institutionId, config));
      }

      await this.persistLiveVerdict(user.id, itemIds.length);

      results.push({
        userId: live.userId,
        state: entry.state,
        itemIds,
        accounts: (live.equityAccounts?.length ?? 0) + (live.optionAccount ? 1 : 0),
      });
    }

    return { seeded: results.length, roster: results };
  }

  // Mint a Plaid custom-user public token for an institution and run the real
  // exchange (ingests holdings + securities + accountsSnapshot). Returns the itemId.
  private async exchangeCustomUserItem(
    userId: string,
    institutionId: string,
    config: PlaidCustomUserConfig,
  ): Promise<string> {
    const pub = await this.plaid.sandboxPublicTokenCreate({
      institution_id: institutionId,
      initial_products: [Products.Investments],
      options: {
        override_username: 'user_custom',
        override_password: JSON.stringify(config),
      },
    });
    const res = await this.portfolio.exchangePublicToken(userId, pub.data.public_token);
    return res.itemId;
  }

  // After all of a user's items are connected: run the Phase 5.1 eligibility gate,
  // then EITHER persist the generic-denial snapshot (hard_reject — mirrors the
  // seed-roster path so the verdict READ reflects the denial) OR recompute + persist
  // the engine verdict (eligible). Best-effort; the read path degrades gracefully.
  private async persistLiveVerdict(userId: string, itemCount: number): Promise<void> {
    try {
      await this.eligibility.evaluate(userId, 'scheduled');
      const outcome = await this.eligibility.getLatest(userId);
      if (
        outcome &&
        (outcome.outcome === 'hard_reject' || outcome.outcome === 'classifier_error')
      ) {
        await this.prisma.riskAssessment.create({
          data: {
            userId,
            aprTier: 'unconnected_30pct',
            aprBps: 3000,
            creditLimitRecommendation: 0,
            ltv: null,
            reasonCodes: [
              'eligibility_hard_reject',
              ...outcome.reasonCodes.map((r) => r.code),
            ],
            inputs: {
              totalPortfolioValue: 0,
              activeItemCount: itemCount,
              lastPortfolioRefresh: null,
            },
          },
        });
        return;
      }
      const summary = await this.portfolio.getSummary(userId);
      await this.riskEngine.assess(userId, summary);
    } catch {
      // best-effort — verdict refines on the next /portfolio/refresh.
    }
  }

  // GET /dev/roster — the monitor's (08-11 PortfolioOverview) enumeration source.
  // Returns each seeded user with role + connection status, where connectionStatus
  // is derived from whether the user currently has >=1 plaidItem. NODE_ENV-gated
  // and public like the rest of DevModule (the monitor sends its devops bearer,
  // but the route does not check it); it lists only the demo roster's labels.
  @Get('roster')
  async getRoster(): Promise<RosterStatusRow[]> {
    this.requireDev();
    const rows: RosterStatusRow[] = [];
    for (const entry of ROSTER) {
      const dbUser = await this.prisma.user.findUnique({
        where: { email: this.rosterEmail(entry) },
        include: { plaidItems: { where: { status: 'active' } } },
      });
      const connectionStatus: 'connected' | 'unconnected' =
        dbUser && dbUser.plaidItems.length > 0 ? 'connected' : 'unconnected';
      rows.push({
        userId: entry.userId,
        role: entry.role,
        state: entry.state,
        label: entry.label,
        connectionStatus,
      });
    }
    return rows;
  }

  // ── Chart Stage 2 (S2-1): drive a live sim from a real account ─────────────
  //
  // POST /dev/sim-live/start { userId, speed? } — seed a forward sim from the
  // user's REAL holdings (symbols/shares from the verdict input adapter,
  // drift/vol/lastClose from market-data) and start it ticking at `speed`
  // (1|2|5|10|20|50|100, default 10). Returns the sessionId + the seeded
  // positions + starting MV. Single-active scope (PRNG caveat) — starting one
  // preempts any other live sim. Dev-gated; the devops-scoped monitor lifecycle
  // endpoint lands in S2-4/S2-6.
  @Post('sim-live/start')
  async simLiveStart(@Body() body: DevSpeedDto = {}) {
    this.requireDev();
    if (!body?.userId) throw new BadRequestException('userId required');
    return this.liveSim.startForUser(body.userId, body.speed);
  }

  // POST /dev/sim-live/stop { userId } — halt + forget the user's live sim.
  @Post('sim-live/stop')
  async simLiveStop(@Body() body: DevUserDto = {}) {
    this.requireDev();
    if (!body?.userId) throw new BadRequestException('userId required');
    const stopped = this.liveSim.stopForUser(body.userId);
    return { userId: body.userId, stopped };
  }

  // S2-4: POST /dev/sim-live/speed { userId, speed } — mid-run speed change
  // (the monitor's Speed dropdown; reschedules the driver, no restart).
  @Post('sim-live/speed')
  async simLiveSpeed(@Body() body: DevSpeedDto = {}) {
    this.requireDev();
    if (!body?.userId) throw new BadRequestException('userId required');
    if (body.speed == null) throw new BadRequestException('speed required');
    const res = this.liveSim.setSpeed(body.userId, body.speed);
    return { userId: body.userId, ...res };
  }

  // ── Stage 3 (S3-1): attach/detach a rich /api/sim session to a cardholder ──
  //
  // The monitor's RUN starts a session via /api/sim/*; attach BINDS it to the
  // selected account so its per-day verdicts stream to that cardholder. detach
  // unbinds the broadcast (the rich panel still owns the session lifecycle).
  @Post('sim-live/attach')
  async simLiveAttach(@Body() body: DevAttachDto = {}) {
    this.requireDev();
    if (!body?.userId) throw new BadRequestException('userId required');
    if (!body?.sessionId) throw new BadRequestException('sessionId required');
    return this.liveSim.attachSession(body.userId, body.sessionId);
  }

  @Post('sim-live/detach')
  simLiveDetach(@Body() body: DevUserDto = {}) {
    this.requireDev();
    if (!body?.userId) throw new BadRequestException('userId required');
    const detached = this.liveSim.detachSession(body.userId);
    return { userId: body.userId, detached };
  }

  // S2-4: GET /dev/sim-live — enumerate every account currently in simulated
  // mode (the monitor's overview source; single-active so 0 or 1 today).
  @Get('sim-live')
  simLiveList() {
    this.requireDev();
    return this.liveSim.listActive();
  }

  // GET /dev/sim-live/:userId — trimmed snapshot of the user's live sim
  // (running/day/tick/speed + mv/equityMV/LTV + current prices), or null.
  @Get('sim-live/:userId')
  simLiveSnapshot(@Param('userId') userId: string) {
    this.requireDev();
    return this.liveSim.snapshotFor(userId);
  }

  // S3-2: GET /dev/sim-live/:userId/portfolio — the account's REAL portfolio in
  // the rich-panel position shape, for one-click import into the monitor's setup
  // form (no sim start). 400 if the account is denied / has no priceable holdings.
  @Get('sim-live/:userId/portfolio')
  async simLivePortfolio(@Param('userId') userId: string) {
    this.requireDev();
    return this.liveSim.accountPortfolio(userId);
  }

  // POST /dev/reset — dev-gated reset (D-18). Re-seeds users, clears every Plaid
  // connection (items + holdings) for the roster users, drops their risk
  // assessments, and resets the in-memory sim engine/SessionStore state.
  //
  // DEFAULT operation is NOT this: by default accounts PERSIST and verdicts EVOLVE
  // over simulated days (D-18). Reset is the explicit, manual demo-rewind path.
  @Post('reset')
  async reset() {
    this.requireDev();
    let usersReseeded = 0;
    for (const entry of ROSTER) {
      const user = await this.upsertRosterUser(entry);
      await this.clearUserConnections(user.id);
      await this.prisma.riskAssessment.deleteMany({ where: { userId: user.id } });
      usersReseeded += 1;
    }
    // Re-materialize the roster's connections after the clear.
    const seed = await this.seedRoster();
    // Reset the in-memory sim engine/session state (08-05 SessionStore).
    this.sessionStore._clearAll();
    return {
      reset: true,
      usersReseeded,
      connectionsCleared: true,
      engineStateReset: true,
      reseeded: seed.seeded,
    };
  }

  // ── helpers ────────────────────────────────────────────────────────────────

  private rosterEmail(entry: RosterEntry): string {
    return `${entry.userId}@roster.local`;
  }

  private async upsertRosterUser(entry: RosterEntry) {
    const email = this.rosterEmail(entry);
    // The roster user's DB `id` MUST equal the logical `entry.userId`: the demo
    // bearer tokens (DEMO_BEARER_TOKENS, 08-03) resolve to this same userId, and
    // the whole authenticated request path keys off it — assess() persists
    // riskAssessment.userId = req.userId, GET /risk/:userId + /portfolio/summary
    // look up by it. Letting Prisma generate a UUID id (the prior `create: {email}`)
    // left seeded holdings unreachable via the token and FK-violated
    // riskAssessment.create with a 500 (Phase-8 sweep finding 2026-05-29).
    return this.prisma.user.upsert({
      where: { id: entry.userId },
      create: { id: entry.userId, email },
      update: { email },
    });
  }

  /** Delete a user's Plaid items + holdings (connection clear). Cascade handles holdings. */
  private async clearUserConnections(dbUserId: string) {
    await this.prisma.portfolioHolding.deleteMany({ where: { userId: dbUserId } });
    await this.prisma.plaidItem.deleteMany({ where: { userId: dbUserId } });
    // Also clear stale eligibility evaluations so a re-seed starts clean. Without
    // this, an eligibility row left over from a prior live connect+refresh (the
    // gate runs on on_demand/scheduled refresh) survives the reset and makes
    // /portfolio/summary take a stale synthetic branch (no persisted snapshot →
    // GET /risk/:userId 404s). seedRoster re-evaluates fresh after this clear.
    await this.prisma.eligibilityEvaluation.deleteMany({ where: { userId: dbUserId } });
  }

  /**
   * Materialize one synthetic plaid_item + its securities + holdings for a user.
   * Shared by seed-portfolio + seed-roster. Honors optionContract on a holding so
   * the ineligible roster's naked-short-call leg classifies as a derivative.
   */
  private async materializeAccount(
    dbUserId: string,
    itemId: string,
    institutionName: string,
    holdings: Array<SeedHolding | RosterHolding>,
  ) {
    const accountId = `synthetic-account-${itemId}`;
    const now = new Date();
    // One investment account per seeded item, so GET /portfolio/accounts shows
    // it (the same snapshot shape PortfolioService writes on a real exchange).
    const balance = holdings.reduce((sum, h) => sum + h.institutionValue, 0);
    const accountsSnapshot = [
      {
        accountId,
        name: `${institutionName} Brokerage`,
        officialName: null,
        mask: '0000',
        type: 'investment',
        subtype: 'brokerage',
        currentBalance: balance,
        availableBalance: null,
        isoCurrencyCode: 'USD',
      },
    ];

    const item = await this.prisma.plaidItem.create({
      data: {
        userId: dbUserId,
        itemId,
        institutionId: 'synthetic',
        institutionName,
        status: 'active',
        lastRefreshedAt: now,
        accountsSnapshot,
      },
    });

    const holdingIds: string[] = [];
    for (const h of holdings) {
      const ticker = h.ticker.trim().toUpperCase();
      const optionContract = (h as RosterHolding).optionContract;
      // plaidSecurityId is unique — namespace per-user AND per-item so multiple
      // test users (and multiple items per user) can hold the same ticker.
      const plaidSecurityId = `synthetic_${dbUserId}_${itemId}_${ticker}`;
      const security = await this.prisma.security.upsert({
        where: { plaidSecurityId },
        create: {
          plaidSecurityId,
          tickerSymbol: optionContract ? null : ticker,
          name: ticker,
          type: optionContract ? 'derivative' : 'equity',
          ...(optionContract ? { subtype: 'option' } : {}),
          isoCurrencyCode: 'USD',
          ...(optionContract ? { optionContract } : {}),
          ...(h.closePrice != null ? { closePrice: h.closePrice } : {}),
        },
        update: {},
      });

      const holding = await this.prisma.portfolioHolding.create({
        data: {
          userId: dbUserId,
          plaidItemId: item.id,
          plaidAccountId: accountId,
          securityId: security.id,
          quantity: h.quantity,
          institutionValue: h.institutionValue,
          isoCurrencyCode: 'USD',
          ...(h.costBasis != null ? { costBasis: h.costBasis } : {}),
          ...(h.closePrice != null ? { institutionPrice: h.closePrice } : {}),
          priceAsOf: now,
        },
      });
      holdingIds.push(holding.id);
    }

    return { itemId, plaidItemRowId: item.id, holdingIds };
  }

  // WR-04 (08 REVIEW): `NODE_ENV !== 'production'` is too coarse a gate for
  // these unauthenticated, DESTRUCTIVE routes (`/dev/reset` + `/dev/seed-roster`
  // deleteMany across plaid_items / holdings / risk_assessments and clear the
  // sim store). Staging / Railway-PR / preview deployments routinely run with
  // NODE_ENV=development or unset — i.e. NOT production — yet are
  // internet-reachable, so the old gate left an unauthenticated data-wipe
  // primitive exposed to anyone who could reach the deploy.
  //
  // The routes now require an EXPLICIT opt-in: they are enabled only under
  // automated tests (NODE_ENV=test, where fixtures hit them without a bearer) or
  // when `DEV_ENDPOINTS_ENABLED=true` is deliberately set (local dev / a
  // sandbox). A plain non-production deploy no longer exposes them by default.
  //
  // RESIDUAL (flagged for human follow-up — 08-REVIEW-FIX WR-04): the routes are
  // still `@Public()` (no bearer) so the existing CLI/e2e seed seam keeps
  // working. The review's full recommendation also requires `@Roles('devops')`;
  // adding that needs the seed scripts + e2e fixtures to start sending a devops
  // bearer (a coordinated change across tools/*.mjs + test/*.e2e-spec.ts), which
  // is a product/test-harness decision left for the developer.
  private requireDev() {
    const enabled =
      process.env.NODE_ENV === 'test' ||
      process.env.DEV_ENDPOINTS_ENABLED === 'true';
    if (process.env.NODE_ENV === 'production' || !enabled) {
      throw new BadRequestException(
        'dev endpoints disabled — set DEV_ENDPOINTS_ENABLED=true to enable in non-production',
      );
    }
  }
}
