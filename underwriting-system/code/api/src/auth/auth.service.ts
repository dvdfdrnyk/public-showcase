import { HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { LoginThrottle } from './login-throttle';
import type { AuthPrincipal } from './current-user.decorator';
import type { Role } from './roles.decorator';

/**
 * A bcrypt hash of a random throwaway value, compared against when the email is unknown so a miss
 * costs the same bcrypt work as a wrong password (no timing oracle for which emails exist).
 */
let dummyHash: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  dummyHash ??= bcrypt.hash(randomBytes(16).toString('hex'), 10);
  return dummyHash;
}

/**
 * AuthService — email+password -> JWT (Plan 10-04, req 2). Reimplemented
 * standalone from the b2b-api auth patterns (D-04 — no import).
 *
 * SECURITY:
 *   - Passwords are bcrypt-hashed at rest (app_user.password_hash); validateUser
 *     compares with bcrypt.compare in constant time and returns null on miss
 *     (the controller maps null -> 401; a wrong email and a wrong password are
 *     indistinguishable to the caller — no user-enumeration).
 *   - The JWT is signed with SUS_JWT_SECRET (HMAC-secret-from-env discipline).
 *     In production a missing secret throws at module load; outside production a
 *     per-process random fallback keeps the dev/test loop working but tokens do
 *     not survive a restart. MFA/SSO are explicitly Phase 11 (D-20).
 *   - login() writes ONE append-only audit row (action 'login') so an
 *     authentication event is always recorded (req 3, T-10-16).
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    private readonly throttle: LoginThrottle,
  ) {}

  /**
   * Look up the user by email and verify the password against the stored bcrypt
   * hash. Returns the user record on success, null on any miss (unknown email,
   * wrong password, OR a DEACTIVATED user — same null so they are indistinguishable
   * to the caller).
   *
   * DEACTIVATION (10-18, T-10-75): a user with a non-null deactivatedAt is rejected
   * BEFORE the password check returns success — a deactivated user can no longer
   * authenticate even with the correct password. The row is never deleted (the
   * audit trail stays intact); the flag is the access gate.
   */
  async validateUser(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) {
      // Spend the same bcrypt work as a real comparison so response time does not reveal
      // whether the email exists.
      await bcrypt.compare(password, await getDummyHash());
      return null;
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return null;
    if (user.deactivatedAt) return null;
    return user;
  }

  /**
   * Validate then sign. Throws UnauthorizedException (401) on a bad credential and 429 once the
   * caller has too many recent failures (LoginThrottle). On success signs a JWT carrying
   * { sub: userId, orgId, role } and records the append-only login audit row.
   */
  async login(
    email: string,
    password: string,
    clientIp = 'unknown',
  ): Promise<{ token: string }> {
    if (this.throttle.isBlocked(clientIp, email)) {
      throw new HttpException('too many failed sign-in attempts', HttpStatus.TOO_MANY_REQUESTS);
    }
    const user = await this.validateUser(email, password);
    if (!user) {
      this.throttle.recordFailure(clientIp, email);
      throw new UnauthorizedException('invalid credentials');
    }
    this.throttle.recordSuccess(clientIp, email);
    const token = await this.jwt.signAsync({
      sub: user.id,
      orgId: user.orgId,
      role: user.role as Role,
    });
    await this.audit.record({
      actorId: user.id,
      action: 'login',
      targetType: 'user',
      targetId: user.id,
      orgId: user.orgId,
    });
    return { token };
  }

  /**
   * Verify a presented JWT and return the SUS principal, or null when the token
   * is missing/invalid/expired. Used by JwtAuthGuard.
   */
  async verify(token: string): Promise<AuthPrincipal | null> {
    try {
      const payload = await this.jwt.verifyAsync<{
        sub: string;
        orgId: string;
        role: Role;
      }>(token);
      if (!payload?.sub || !payload?.orgId || !payload?.role) return null;
      return { userId: payload.sub, orgId: payload.orgId, role: payload.role };
    } catch {
      return null;
    }
  }

  /**
   * Re-check a verified token's account against the database on every request. Returns the
   * principal with the CURRENT role, or null when the user no longer exists, has moved org, or
   * has been deactivated. This is what makes deactivation and a role change take effect at once,
   * instead of when the 12-hour token expires.
   */
  async resolveActive(principal: AuthPrincipal): Promise<AuthPrincipal | null> {
    const user = await this.prisma.user.findFirst({
      where: { id: principal.userId, orgId: principal.orgId },
      select: { id: true, orgId: true, role: true, deactivatedAt: true },
    });
    if (!user || user.deactivatedAt) return null;
    return { userId: user.id, orgId: user.orgId, role: user.role as Role };
  }

  /**
   * Dev/seed helper: hash a plaintext password with bcrypt for app_user rows.
   * Used only by the NODE_ENV-gated dev seed surface (synthetic test data, D-23).
   */
  static hashPassword(plain: string): Promise<string> {
    return bcrypt.hash(plain, 10);
  }
}
