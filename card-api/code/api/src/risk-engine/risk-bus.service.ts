import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client } from 'pg';
import { Subject } from 'rxjs';
import { PrismaService } from '../prisma/prisma.service';

/**
 * DB-as-integration-bus (SPEC Req 6, CONTEXT D-09 durability) — 08-RESEARCH
 * Pattern 1.
 *
 * On each `RiskAssessment` write, `risk-engine.service.ts` calls `publish(userId)`
 * which fires a Postgres `NOTIFY risk_updated` carrying the userId as payload. A
 * DEDICATED long-lived `pg.Client` (NOT the Prisma `PrismaPg` pool — Pitfall 1;
 * pooled connections recycle and silently drop the subscription) holds the
 * `LISTEN risk_updated` and fans every notification onto the `updates$` rxjs
 * Subject. The `@Sse('risk/stream')` controller subscribes to `updates$` and
 * pushes scoped events to consumers, which then REST-read the full snapshot via
 * `GET /risk/:userId` (push-then-read).
 *
 * DEVIATION (08-RESEARCH A1, accepted): SPEC's literal `risk_updated:{userId}`
 * channel-per-user is replaced by a SINGLE `risk_updated` channel with the
 * userId in the payload, filtered at the consumer — Postgres channel names
 * cannot be parameterised in `NOTIFY` and per-user channels would need dynamic
 * LISTEN. Functionally equivalent.
 *
 * THREAT (T-08-16/T-08-18): the payload + channel are both bound params via
 * `pg_notify($1, $2)` — no string concat, no SQL injection. Raw SQL on this
 * path is limited to the constant `LISTEN risk_updated` + the parameterised
 * `pg_notify`.
 *
 * THREAT (T-08-17): a dropped LISTEN connection (Railway idle-timeout kills idle
 * connections) is recovered by reconnect-with-backoff on `error`/`end`.
 */
@Injectable()
export class RiskBusService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RiskBusService.name);
  private client: Client | null = null;
  private destroyed = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;

  /** SSE controllers subscribe to this. Emits `{userId}` per `risk_updated`. */
  readonly updates$ = new Subject<{ userId: string }>();

  private static readonly RECONNECT_BASE_MS = 500;
  private static readonly RECONNECT_MAX_MS = 10_000;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.connectAndListen();
  }

  async onModuleDestroy(): Promise<void> {
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    await this.client?.end().catch(() => undefined);
    this.client = null;
  }

  /**
   * Emit a `risk_updated` NOTIFY carrying the userId. MUST be called only AFTER
   * the `risk_assessments` row commits (persist-then-publish, 08-PATTERNS) so a
   * consumer that REST-reads on receipt sees the new snapshot.
   *
   * Channel + payload are bound params (`pg_notify(text, text)`) — no injection.
   *
   * WR-02 (08 REVIEW): the publish path MUST NOT share fate with the dedicated
   * LISTEN socket. `pg_notify` can run on ANY connection — it does not require
   * the listening client. Previously `publish()` early-returned (dropping the
   * NOTIFY) whenever `this.client` was null, which is the ENTIRE reconnect
   * backoff window (up to 10s). Any verdict committed during a Railway idle-drop
   * reconnect was therefore never pushed — the "live push <=5s" contract (Req 7)
   * silently failed even though the DB row was durably committed.
   *
   * Fix: prefer the dedicated client (its connection is already warm), but when
   * it is down, fall back to the always-available Prisma pool so the NOTIFY
   * still fires. The LISTEN subscription that receives it lives on a SEPARATE
   * connection (or reconnects), so a pool-issued NOTIFY is delivered identically.
   */
  async publish(userId: string): Promise<void> {
    if (this.client) {
      try {
        await this.client.query('SELECT pg_notify($1, $2)', ['risk_updated', userId]);
        return;
      } catch (err) {
        // Dedicated client errored mid-publish (e.g. socket died between the
        // null-check and the query). Fall through to the pooled path rather
        // than dropping the NOTIFY.
        this.logger.warn(
          `publish(${userId}) on dedicated client failed (${(err as Error)?.message ?? 'unknown'}); retrying via pool`,
        );
      }
    }
    // Dedicated LISTEN client down (mid-reconnect) or its query failed — fire the
    // NOTIFY on the Prisma pool so the push is not lost. `$executeRaw` tagged
    // template binds `userId` as a parameter (no injection).
    try {
      await this.prisma.$executeRaw`SELECT pg_notify('risk_updated', ${userId})`;
    } catch (err) {
      // Pool publish also failed — the DB row is still committed, so the verdict
      // is recoverable on the next event/manual refresh; log loudly.
      this.logger.error(
        `publish(${userId}) failed on both dedicated client and pool: ${(err as Error)?.message ?? 'unknown'}`,
      );
    }
  }

  private async connectAndListen(): Promise<void> {
    if (this.destroyed) return;
    const connectionString = this.config.get<string>('DATABASE_URL');
    if (!connectionString) {
      this.logger.error('DATABASE_URL missing — risk bus LISTEN cannot start');
      return;
    }

    const client = new Client({ connectionString });
    // Bind error/end BEFORE connect so a connect-time drop schedules a retry.
    client.on('error', (err) => {
      this.logger.warn(`risk bus LISTEN connection error: ${err.message}`);
      this.scheduleReconnect();
    });
    client.on('end', () => {
      if (!this.destroyed) this.scheduleReconnect();
    });
    client.on('notification', (msg) => {
      // THREAT (T-08-16): payload is an opaque userId string; validate presence.
      if (msg.channel === 'risk_updated' && msg.payload) {
        this.updates$.next({ userId: msg.payload });
      }
    });

    try {
      await client.connect();
      await client.query('LISTEN risk_updated');
      this.client = client;
      this.reconnectAttempts = 0;
      this.logger.log('risk bus LISTEN risk_updated active (dedicated pg.Client)');
    } catch (err) {
      this.logger.warn(
        `risk bus LISTEN connect failed: ${(err as Error)?.message ?? 'unknown'}`,
      );
      await client.end().catch(() => undefined);
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer) return;
    this.client = null;
    const backoff = Math.min(
      RiskBusService.RECONNECT_BASE_MS * 2 ** this.reconnectAttempts,
      RiskBusService.RECONNECT_MAX_MS,
    );
    this.reconnectAttempts += 1;
    this.logger.log(`risk bus reconnect in ${backoff}ms`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connectAndListen();
    }, backoff);
  }
}
