import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Demo-grade bearer-token registry (D-08 / D-24 — NO Cognito).
 *
 * The pre-seeded bearer-token era: a `DEMO_BEARER_TOKENS` env JSON maps opaque
 * tokens to `{ userId, role }`. Cognito/JWT signature verification is DEFERRED
 * to the AWS migration (T-08-05, accepted for demo).
 *
 *   DEMO_BEARER_TOKENS={"<token>":{"userId":"u1","role":"cardholder"},
 *                       "<devtoken>":{"userId":"ops","role":"devops"}}
 *
 * THREAT (T-08-09): token VALUES are never logged. Only counts / shapes.
 * pino redaction already censors `req.headers.authorization`.
 */

export type Role = 'cardholder' | 'devops';

export interface ResolvedPrincipal {
  userId: string;
  role: Role;
}

const VALID_ROLES: ReadonlySet<string> = new Set(['cardholder', 'devops']);

@Injectable()
export class TokenRegistry {
  private readonly logger = new Logger(TokenRegistry.name);
  private readonly table: Map<string, ResolvedPrincipal>;

  constructor(private readonly config: ConfigService) {
    this.table = this.load();
  }

  /**
   * Resolve an opaque bearer token to its principal, or null if unknown /
   * malformed. Never logs the token value.
   */
  resolveToken(token: string | undefined | null): ResolvedPrincipal | null {
    if (!token || typeof token !== 'string') return null;
    return this.table.get(token) ?? null;
  }

  private load(): Map<string, ResolvedPrincipal> {
    const table = new Map<string, ResolvedPrincipal>();
    const raw = this.config.get<string>('DEMO_BEARER_TOKENS');
    if (!raw) {
      this.logger.warn(
        'DEMO_BEARER_TOKENS is unset — every bearer token will be rejected (401).',
      );
      return table;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // Never echo the raw value (may contain secrets).
      this.logger.error('DEMO_BEARER_TOKENS is not valid JSON — ignoring.');
      return table;
    }

    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      this.logger.error('DEMO_BEARER_TOKENS must be a JSON object — ignoring.');
      return table;
    }

    for (const [token, value] of Object.entries(parsed as Record<string, unknown>)) {
      const principal = this.validatePrincipal(value);
      if (!principal) {
        // Identify the bad entry by index/role hint, never by token value.
        this.logger.warn('Skipping malformed DEMO_BEARER_TOKENS entry.');
        continue;
      }
      table.set(token, principal);
    }

    this.logger.log(`Loaded ${table.size} demo bearer token(s).`);
    return table;
  }

  private validatePrincipal(value: unknown): ResolvedPrincipal | null {
    if (value === null || typeof value !== 'object') return null;
    const { userId, role } = value as { userId?: unknown; role?: unknown };
    if (typeof userId !== 'string' || userId.length === 0) return null;
    if (typeof role !== 'string' || !VALID_ROLES.has(role)) return null;
    return { userId, role: role as Role };
  }
}
