// LiveSimService — Chart Stage 2 (S2-1): seed + run a forward sim from a user's
// REAL portfolio.
//
// The sim engine (SimService, lifted in 08-04) is source-agnostic about its
// `positions` array (Req 10 array-source seam): synthetic/seeded by default, or
// a real-Plaid-derived array. This service builds that array from a cardholder's
// actual holdings —
//   • symbol + shares  ← RiskInputAdapter.buildInput (the same Plaid-fed input the
//                         verdict path consumes; non-USD / no-ticker / excluded
//                         holdings drop out exactly as they do for the verdict)
//   • entryPrice/drift/vol + daily log-returns ← MarketDataService.getTicker(sym,'2y')
//   • cash             ← PortfolioService.getSummary
// — then drives the standard lifecycle: createSession → withSession(positions +
// params) → start → startDriver(speed). The session is keyed to the userId so the
// monitor (S2-6) and the cardholder stream (S2-3) can find "the" live sim for an
// account.
//
// Single-active scope (state.ts PRNG caveat): the seedable PRNG is module-global,
// so only ONE actively-ticking session is deterministically safe. startForUser
// therefore preempts (stops) every other live session before starting a new one.
// The per-user map still models "which account is currently being simulated",
// which is the demo gesture (operator flips one account to simulated-time).

import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { SimService } from '../sim/sim.service';
import { ticksPerDay } from '../sim/engine';
import { RiskInputAdapter } from '../risk-input.adapter';
import { RiskEngineService, clampCreditLimit } from '../risk-engine.service';
import { MarketDataService } from '../../market-data/market-data.service';
import { PortfolioService } from '../../portfolio/portfolio.service';
import { buildSimVerdict, type SimVerdictFrame } from './sim-verdict';

export type SimSpeed = 1 | 2 | 5 | 10 | 20 | 50 | 100;
const ALLOWED_SPEEDS: readonly SimSpeed[] = [1, 2, 5, 10, 20, 50, 100];
const DEFAULT_SPEED: SimSpeed = 10;
const MS_PER_DAY = 86_400_000;
// S3-5b: intraday granularity for the cardholder 1D view — the (chart-time)
// spacing between pushed points; each sim-day spans 24 chart-hours. ⇩ CHANGE
// THIS ONE LINE ⇩ to '30min' | '1h' | '4h' | '12h' to tune how dense the 1D
// curve is (denser = smoother + more SSE traffic).
const INTRADAY_GRANULARITY: '30min' | '1h' | '4h' | '12h' = '30min';
// Derived: points per sim-day = 24 chart-hours ÷ spacing → drives the emit stride.
const INTRADAY_POINTS_PER_DAY = { '30min': 48, '1h': 24, '4h': 6, '12h': 2 }[INTRADAY_GRANULARITY];
// Rolling buffer cap for late-subscriber replay (comfortably ≥ a 24h window).
const INTRADAY_BUFFER_CAP = 100;

// Canonical denial reason codes — mirrors risk-read.controller.ts
// DENIAL_REASON_CODES (the cardholder read's `denied=true` marker). A denied
// account (e.g. the naked-short-call hard_reject state) has no simulatable
// portfolio: the live forward sim models "flip an ELIGIBLE account to
// simulated-time", so we refuse to start one on a denial rather than run GBM on
// the very position the eligibility gate rejected.
const DENIAL_REASON_CODES = new Set([
  'eligibility_hard_reject',
  'eligibility_classifier_error',
]);

/** A sim position as the engine consumes it (lifecycle/prices/engine field set). */
export interface LiveSimPosition {
  _id: number;
  ticker: string;
  symbol: string;
  name: string;
  shares: number;
  entryPrice: number;
  drift: number;
  vol: number;
}

export interface LiveSimStartResult {
  userId: string;
  sessionId: string;
  speed: SimSpeed;
  positions: Array<{
    ticker: string;
    shares: number;
    entryPrice: number;
    drift: number;
    vol: number;
  }>;
  startEquityMV: number;
  cash: number;
  startTotalMV: number;
  seed: number;
}

export interface LiveSimSnapshot {
  userId: string;
  sessionId: string;
  running: boolean;
  day: number;
  tick: number;
  speed: number | null;
  mv: number | null;
  equityMV: number | null;
  adjustedLTV: number | null;
  blendedLTV: number | null;
  prices: number[];
  /** S2-2: number of forward verdict frames accumulated so far. */
  forwardCount: number;
  /** S2-2: most recent per-day verdict frame, or null. */
  latestVerdict: SimVerdictFrame | null;
}

/**
 * S3-5b: a throttled intraday point for the cardholder's 1D view. The daily
 * verdict frames give one point per sim-day (good for 1W+); these give
 * ~INTRADAY_POINTS_PER_DAY sub-day points per sim-day so the 1D ("most recent
 * 24h") view renders a real curve instead of a single degenerate point.
 */
export interface SimIntradayFrame {
  kind: 'intraday';
  day: number;
  /** Sub-day ISO timestamp: startedAt + (day-1)d + (tickInDay/ticksPerDay)d. */
  ts: string;
  mv: number;
  equityMV: number;
  creditLimit: number;
  ltv: number | null;
}

/** S2-3: the cardholder-scoped sim state (own-scope; no userId param). */
export interface CardholderSimState {
  active: boolean;
  sessionId: string | null;
  speed: number | null;
  day: number | null;
  latestVerdict: SimVerdictFrame | null;
  /** The full accumulated forward segment so a late reader can render it all. */
  forward: SimVerdictFrame[];
  /** S3-5b: rolling intraday points (current ~24h window) for the 1D view. */
  intraday: SimIntradayFrame[];
}

@Injectable()
export class LiveSimService {
  private readonly logger = new Logger(LiveSimService.name);

  /** userId → sessionId for the account currently in simulated-time. */
  private readonly sessionsByUser = new Map<string, string>();

  // S2-2: per-user accumulated forward verdict frames (one per sim day-boundary),
  // the day_boundary subscription teardown, and the sim's wall-clock start (for
  // projecting simDate). forwardByUser is the late-subscriber catch-up source the
  // S2-3 cardholder REST snapshot replays.
  private readonly forwardByUser = new Map<string, SimVerdictFrame[]>();
  private readonly verdictUnsubByUser = new Map<string, () => void>();
  private readonly startedAtByUser = new Map<string, Date>();

  // S3-5b: per-user rolling intraday points (sub-day, throttled) for the 1D view,
  // plus the per-user tick counter that drives the emit throttle.
  private readonly intradayByUser = new Map<string, SimIntradayFrame[]>();
  private readonly intradayCounterByUser = new Map<string, number>();

  constructor(
    private readonly sim: SimService,
    private readonly inputAdapter: RiskInputAdapter,
    private readonly riskEngine: RiskEngineService,
    private readonly marketData: MarketDataService,
    private readonly portfolio: PortfolioService,
  ) {}

  /** The userId currently driving a live sim, if any (single-active scope). */
  activeUser(): string | null {
    const first = this.sessionsByUser.keys().next();
    return first.done ? null : first.value;
  }

  /** The live sessionId for a user, or null if that user has no active sim. */
  sessionIdFor(userId: string): string | null {
    return this.sessionsByUser.get(userId) ?? null;
  }

  /**
   * Seed a sim from `userId`'s real holdings and start it ticking at `speed`.
   * Throws if the account has no priceable holdings (unconnected, or fully
   * excluded — e.g. the naked-short-call ineligible state).
   */
  async startForUser(
    userId: string,
    speedInput: number = DEFAULT_SPEED,
  ): Promise<LiveSimStartResult> {
    const speed = this.normalizeSpeed(speedInput);

    // Seed positions/cash/log-returns from the account's REAL holdings. The
    // denial + no-priceable-holdings gates live in buildSeed, shared with the
    // S3-2 import endpoint (accountPortfolio).
    const { positions, cash, logReturnsByTicker, startEquityMV } =
      await this.buildSeed(userId);

    // Single-active scope: stop any other live session (incl. this user's prior
    // one) before starting fresh, so the module-global PRNG drives one sim.
    this.stopAll();

    // createSession (seeds the default shape + attaches listeners) → populate
    // positions/params → start (activates the seeded PRNG + builds corrMatrix
    // from the real log-returns) → drive the per-tick loop at the chosen speed.
    const sessionId = this.sim.createSession();
    this.sim.sessionStore.withSession(sessionId, (draft: any) => {
      draft.positions = positions;
      draft.params.cash = cash;
      draft.params.speed = speed;
    });

    const started = await this.sim.start(sessionId, {
      getLogReturns: (ticker: string) => logReturnsByTicker.get(ticker) ?? null,
    });
    if (!started.ok) {
      throw new BadRequestException(
        `sim start failed: ${started.error} — ${started.message}`,
      );
    }
    this.sim.startDriver(sessionId, speed);
    this.sessionsByUser.set(userId, sessionId);

    // S2-2/S3-5b: broadcast per-day verdict frames (day_boundary) + throttled
    // intraday points (tick) to the cardholder. day_boundary fires after the
    // immer commit, so the fresh snapshot reflects the advanced day + credit.
    const startedAt = new Date();
    this.wireBroadcast(userId, sessionId, startedAt);

    this.logger.log(
      `live sim started user=${userId} session=${sessionId} speed=${speed}x ` +
        `positions=${positions.length} startMV=${(startEquityMV + cash).toFixed(0)}`,
    );

    return {
      userId,
      sessionId,
      speed,
      positions: positions.map(({ ticker, shares, entryPrice, drift, vol }) => ({
        ticker,
        shares,
        entryPrice,
        drift,
        vol,
      })),
      startEquityMV,
      cash,
      startTotalMV: startEquityMV + cash,
      seed: started.seed,
    };
  }

  /**
   * S2-4: mid-run speed change (the monitor's Speed dropdown). Reschedules the
   * driver cadence WITHOUT restarting the sim — the forward series + verdict
   * stream continue uninterrupted. No-op (changed:false) if the user has no live
   * sim. Invalid speeds normalize to the default.
   */
  setSpeed(userId: string, speedInput: number): { changed: boolean; speed: SimSpeed } {
    const speed = this.normalizeSpeed(speedInput);
    const sessionId = this.sessionsByUser.get(userId);
    if (!sessionId) return { changed: false, speed };
    const changed = this.sim.rescheduleDriver(sessionId, speed);
    this.sim.sessionStore.withSession(sessionId, (draft: any) => {
      draft.params.speed = speed;
    });
    this.logger.log(`live sim speed user=${userId} session=${sessionId} -> ${speed}x`);
    return { changed, speed };
  }

  /** Whether the account is currently in simulated-time mode. */
  isSimulated(userId: string): boolean {
    return this.sessionsByUser.has(userId);
  }

  /**
   * S2-4: enumerate every account currently in simulated mode (the monitor's
   * cross-portfolio overview source). Single-active scope means this is 0 or 1
   * today, but the shape is a list so the monitor doesn't assume.
   */
  listActive(): Array<{
    userId: string;
    sessionId: string;
    speed: number | null;
    day: number | null;
    forwardCount: number;
  }> {
    const out: Array<{
      userId: string;
      sessionId: string;
      speed: number | null;
      day: number | null;
      forwardCount: number;
    }> = [];
    for (const [userId, sessionId] of this.sessionsByUser) {
      let speed: number | null = null;
      let day: number | null = null;
      try {
        const snap: any = this.sim.getSession(sessionId);
        speed = snap?.params?.speed ?? null;
        day = snap?.sim?.day ?? null;
      } catch {
        /* evicted — still report the id */
      }
      out.push({
        userId,
        sessionId,
        speed,
        day,
        forwardCount: this.forwardByUser.get(userId)?.length ?? 0,
      });
    }
    return out;
  }

  /** Stop + forget the user's live sim. Returns whether one existed. */
  stopForUser(userId: string): boolean {
    const sessionId = this.sessionsByUser.get(userId);
    if (!sessionId) return false;
    this.sim.stopDriver(sessionId);
    this.sim.stop(sessionId);
    this.sessionsByUser.delete(userId);
    this.clearVerdictState(userId);
    this.logger.log(`live sim stopped user=${userId} session=${sessionId}`);
    return true;
  }

  // ── Stage 3 (S3-1): adopt + attach ─────────────────────────────────────────
  //
  // The monitor's rich panel owns a sim session via the /api/sim/* control
  // surface (createSession → setParams → start → driver). attachSession BINDS
  // that already-running session to a cardholder userId so its per-day verdicts
  // broadcast to the cardholder stream — WITHOUT this service owning the session
  // lifecycle. The operator drives run/pause/reset/params/orders through the rich
  // controls; the cardholder app reflects every change. detachSession unbinds the
  // broadcast (the rich panel still owns stop/reset).

  /**
   * Bind an existing (rich-UI-owned) session to `userId` for cardholder
   * broadcast. Reuses the denial gate + single-active broadcast scope. Does NOT
   * create or start the session — the caller (the monitor's RUN) already did.
   */
  async attachSession(
    userId: string,
    sessionId: string,
  ): Promise<{ userId: string; sessionId: string; day: number; attached: true }> {
    let snap: any;
    try {
      snap = this.sim.getSession(sessionId);
    } catch {
      snap = null;
    }
    if (!snap) throw new BadRequestException(`session ${sessionId} not found`);

    // Same gate as startForUser: only broadcast an eligible account's sim.
    const latest = await this.riskEngine.findLatest(userId);
    const denialCodes =
      latest?.reasonCodes.filter((c) => DENIAL_REASON_CODES.has(c)) ?? [];
    if (denialCodes.length > 0) {
      throw new BadRequestException(
        `account ${userId} is denied (${denialCodes.join(', ')}) — a live sim runs only on an eligible portfolio`,
      );
    }

    // Single-active broadcast scope: drop every existing binding (broadcast only
    // — never stop the rich-owned session).
    this.detachAll();

    // Anchor the projected calendar so the CURRENT sim day maps to ~today and
    // future days project forward from now (robust to attaching mid-run).
    const day: number = snap.sim?.day ?? 1;
    const startedAt = new Date(Date.now() - Math.max(0, day - 1) * MS_PER_DAY);
    this.sessionsByUser.set(userId, sessionId);
    this.wireBroadcast(userId, sessionId, startedAt);

    // Seed an immediate frame so the cardholder reflects the current state at
    // once (no-op until the credit pipeline has produced a number).
    this.emitVerdict(userId, sessionId, startedAt);

    this.logger.log(
      `live sim ATTACHED user=${userId} session=${sessionId} day=${day}`,
    );
    return { userId, sessionId, day, attached: true };
  }

  /**
   * Unbind a user's cardholder broadcast. Does NOT stop the underlying session
   * (the rich panel owns its lifecycle) — only tears down the verdict relay +
   * accumulated forward series, so the cardholder poll flips inactive.
   */
  detachSession(userId: string): boolean {
    if (!this.sessionsByUser.has(userId)) return false;
    this.sessionsByUser.delete(userId);
    this.clearVerdictState(userId);
    this.logger.log(
      `live sim DETACHED user=${userId} (session left running; rich panel owns it)`,
    );
    return true;
  }

  /** Detach every cardholder broadcast binding (sessions untouched). */
  private detachAll(): void {
    for (const userId of [...this.sessionsByUser.keys()]) {
      this.sessionsByUser.delete(userId);
      this.clearVerdictState(userId);
    }
  }

  /** The accumulated forward verdict series for a user (empty if no live sim). */
  getForward(userId: string): SimVerdictFrame[] {
    return this.forwardByUser.get(userId) ?? [];
  }

  /** The most recent verdict frame for a user, or null. */
  latestVerdict(userId: string): SimVerdictFrame | null {
    const series = this.forwardByUser.get(userId);
    return series && series.length > 0 ? series[series.length - 1] : null;
  }

  /**
   * S2-3: own-scope sim state for a cardholder. `active` is false (with an empty
   * forward series) when the user has no live sim — the cardholder app polls this
   * to decide whether to open the stream + show the projected region.
   */
  cardholderState(userId: string): CardholderSimState {
    const sessionId = this.sessionsByUser.get(userId) ?? null;
    let speed: number | null = null;
    let day: number | null = null;
    if (sessionId) {
      try {
        const snap: any = this.sim.getSession(sessionId);
        speed = snap?.params?.speed ?? null;
        day = snap?.sim?.day ?? null;
      } catch {
        /* session evicted mid-read — report inactive-ish below */
      }
    }
    return {
      active: sessionId != null,
      sessionId,
      speed,
      day,
      latestVerdict: this.latestVerdict(userId),
      forward: this.getForward(userId),
      intraday: this.getIntraday(userId),
    };
  }

  /**
   * S2-3: subscribe to a session event (e.g. 'verdict', 'lifecycle') for the
   * cardholder stream relay. Thin pass-through to the session emitter; throws
   * SessionNotFoundError if the session is gone (caller guards).
   */
  onSessionEvent(sessionId: string, event: string, fn: (data: any) => void): () => void {
    return this.sim.sessionStore.on(sessionId, event, fn);
  }

  /**
   * S3-5b: wire the cardholder broadcast for a (started) session — per-day
   * verdict frames (day_boundary) + throttled intraday points (tick). Stores a
   * combined teardown so detach/stop unsubscribes both. Does NOT register
   * sessionsByUser (the caller does; startForUser vs attachSession differ on the
   * session lifecycle they own).
   */
  private wireBroadcast(userId: string, sessionId: string, startedAt: Date): void {
    this.startedAtByUser.set(userId, startedAt);
    this.forwardByUser.set(userId, []);
    this.intradayByUser.set(userId, []);
    this.intradayCounterByUser.set(userId, 0);
    const unsubVerdict = this.sim.sessionStore.on(sessionId, 'day_boundary', () =>
      this.emitVerdict(userId, sessionId, startedAt),
    );
    const unsubTick = this.sim.sessionStore.on(sessionId, 'tick', (frame: any) =>
      this.emitIntraday(userId, sessionId, startedAt, frame),
    );
    this.verdictUnsubByUser.set(userId, () => {
      unsubVerdict();
      unsubTick();
    });
  }

  /**
   * S3-5b: emit a throttled intraday point for the cardholder 1D view. Fires on
   * EVERY tick but emits only ~INTRADAY_POINTS_PER_DAY times per sim-day — the
   * counter/stride check is cheap and runs first; getSession only happens on an
   * emitted point. mv/equityMV come straight off the tick frame; day + credit
   * come from the snapshot (credit refreshes at the engine's varCadence, so it's
   * the latest known value between refreshes).
   */
  private emitIntraday(userId: string, sessionId: string, startedAt: Date, frame: any): void {
    const tpd = frame?.tpd ?? ticksPerDay(1);
    const stride = Math.max(1, Math.round(tpd / INTRADAY_POINTS_PER_DAY));
    const count = (this.intradayCounterByUser.get(userId) ?? 0) + 1;
    this.intradayCounterByUser.set(userId, count);
    if (count % stride !== 0) return;

    let snap: any;
    try {
      snap = this.sim.getSession(sessionId);
    } catch {
      return; // session evicted mid-run
    }
    if (!snap?.sim || !snap?.cache) return;
    const mv: number | null = frame?.mv ?? snap.cache.mv ?? null;
    if (mv == null) return;
    const equityMV: number = frame?.equityMV ?? snap.cache.equityMV ?? mv;
    const day: number = snap.sim.day ?? 1;
    const tickInDay: number = snap.sim.tick ?? 0;
    const rawCredit: number | null = snap.sim._lastCreditRaw ?? null;
    const fracOfDay = Math.min(1, Math.max(0, tickInDay / tpd));
    const tsMs =
      startedAt.getTime() + Math.max(0, day - 1) * MS_PER_DAY + fracOfDay * MS_PER_DAY;

    const point: SimIntradayFrame = {
      kind: 'intraday',
      day,
      ts: new Date(tsMs).toISOString(),
      mv,
      equityMV,
      creditLimit: rawCredit != null ? clampCreditLimit(rawCredit) : 0,
      ltv: snap.cache.adjustedLTV ?? null,
    };
    const buf = this.intradayByUser.get(userId);
    if (buf) {
      buf.push(point);
      if (buf.length > INTRADAY_BUFFER_CAP) buf.splice(0, buf.length - INTRADAY_BUFFER_CAP);
    }
    this.sim.sessionStore.emit(sessionId, 'sim-intraday', point);
  }

  /** S3-5b: the rolling intraday buffer for a user (empty if no live sim). */
  getIntraday(userId: string): SimIntradayFrame[] {
    return this.intradayByUser.get(userId) ?? [];
  }

  /** Build + accumulate + emit a verdict frame for the user's current sim day. */
  private emitVerdict(userId: string, sessionId: string, startedAt: Date): void {
    let snap: any;
    try {
      snap = this.sim.getSession(sessionId);
    } catch {
      return; // session evicted mid-run — nothing to emit
    }
    const frame = buildSimVerdict(snap, startedAt);
    if (!frame) return;
    this.forwardByUser.get(userId)?.push(frame);
    // Direct emit (not ring-buffered): the S2-3 cardholder stream relays this
    // live, and late subscribers catch up via the accumulated forward series.
    this.sim.sessionStore.emit(sessionId, 'verdict', frame);
  }

  /** Tear down the verdict + intraday subscriptions + per-user accumulation. */
  private clearVerdictState(userId: string): void {
    this.verdictUnsubByUser.get(userId)?.();
    this.verdictUnsubByUser.delete(userId);
    this.forwardByUser.delete(userId);
    this.startedAtByUser.delete(userId);
    this.intradayByUser.delete(userId);
    this.intradayCounterByUser.delete(userId);
  }

  /** Trimmed snapshot of a user's live sim (engine state + key cache fields). */
  snapshotFor(userId: string): LiveSimSnapshot | null {
    const sessionId = this.sessionsByUser.get(userId);
    if (!sessionId) return null;
    const snap: any = this.sim.getSession(sessionId);
    if (!snap) return null;
    return {
      userId,
      sessionId,
      running: snap.sim?.running ?? false,
      day: snap.sim?.day ?? 0,
      tick: snap.sim?.tick ?? 0,
      speed: snap.params?.speed ?? null,
      mv: snap.cache?.mv ?? null,
      equityMV: snap.cache?.equityMV ?? null,
      adjustedLTV: snap.cache?.adjustedLTV ?? null,
      blendedLTV: snap.cache?.blendedLTV ?? null,
      prices: snap.sim?.prices ?? [],
      forwardCount: this.forwardByUser.get(userId)?.length ?? 0,
      latestVerdict: this.latestVerdict(userId),
    };
  }

  /**
   * Build the sim seed from a user's REAL holdings: positions (ticker/shares +
   * real entryPrice/drift/vol from market-data), cash, and per-ticker daily
   * log-returns (for the correlation matrix). Carries the denial +
   * no-priceable-holdings gates. Shared by startForUser (the legacy auto-start)
   * and accountPortfolio (the S3-2 one-click import).
   */
  private async buildSeed(userId: string): Promise<{
    positions: LiveSimPosition[];
    cash: number;
    logReturnsByTicker: Map<string, number[]>;
    startEquityMV: number;
  }> {
    // Refuse a denied account: a forward sim runs only on an eligible portfolio.
    const latest = await this.riskEngine.findLatest(userId);
    const denialCodes =
      latest?.reasonCodes.filter((c) => DENIAL_REASON_CODES.has(c)) ?? [];
    if (denialCodes.length > 0) {
      throw new BadRequestException(
        `account ${userId} is denied (${denialCodes.join(', ')}) — a live sim runs only on an eligible portfolio`,
      );
    }

    // Real holdings + cash via the same read path the verdict uses.
    const summary = await this.portfolio.getSummary(userId);
    const { input } = await this.inputAdapter.buildInput(userId, {
      cashValue: summary.cashValue,
      asOf: new Date(),
    });
    if (input.holdings.length === 0) {
      throw new BadRequestException(
        `no priceable holdings to simulate for user ${userId} ` +
          `(unconnected, or every holding excluded — e.g. the naked-short-call ineligible state)`,
      );
    }

    // Per holding: real drift/vol/lastClose + daily log-returns (the latter feed
    // the correlation matrix via getLogReturns keyed by ticker).
    const tickers = await Promise.all(
      input.holdings.map((h) => this.marketData.getTicker(h.symbol, '2y')),
    );
    const logReturnsByTicker = new Map<string, number[]>();
    const positions: LiveSimPosition[] = input.holdings.map((h, i) => {
      const t = tickers[i];
      logReturnsByTicker.set(h.symbol, t.logReturns);
      return {
        _id: i + 1,
        ticker: h.symbol,
        symbol: h.symbol,
        name: h.symbol,
        shares: h.quantity,
        entryPrice: t.lastClose,
        drift: t.drift,
        vol: t.vol,
      };
    });

    const cash = Number.isFinite(summary.cashValue) ? summary.cashValue : 0;
    const startEquityMV = positions.reduce(
      (sum, p) => sum + p.entryPrice * p.shares,
      0,
    );
    return { positions, cash, logReturnsByTicker, startEquityMV };
  }

  /**
   * S3-2: the account's REAL portfolio in the rich-panel position shape, for
   * one-click import into the monitor's setup form (no sim start). Carries the
   * same denial / no-holdings gates as a live start (400 on either).
   */
  async accountPortfolio(userId: string): Promise<{
    userId: string;
    cash: number;
    startEquityMV: number;
    positions: Array<{
      ticker: string;
      shares: number;
      entryPrice: number;
      drift: number;
      vol: number;
    }>;
  }> {
    const { positions, cash, startEquityMV } = await this.buildSeed(userId);
    return {
      userId,
      cash,
      startEquityMV,
      positions: positions.map(({ ticker, shares, entryPrice, drift, vol }) => ({
        ticker,
        shares,
        entryPrice,
        drift,
        vol,
      })),
    };
  }

  /** Preempt every live session (single-active PRNG scope). */
  private stopAll(): void {
    for (const [userId, sessionId] of this.sessionsByUser) {
      this.sim.stopDriver(sessionId);
      this.sim.stop(sessionId);
      this.clearVerdictState(userId);
      this.logger.log(
        `live sim preempted user=${userId} session=${sessionId} (single-active)`,
      );
    }
    this.sessionsByUser.clear();
  }

  private normalizeSpeed(speed: number): SimSpeed {
    return (ALLOWED_SPEEDS as readonly number[]).includes(speed)
      ? (speed as SimSpeed)
      : DEFAULT_SPEED;
  }
}
