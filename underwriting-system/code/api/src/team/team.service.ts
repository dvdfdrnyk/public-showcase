import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { notFoundOrForbidden } from '../common/owned.repository';
import { AuthService } from '../auth/auth.service';
import { AuditService } from '../audit/audit.service';
import type { Role } from '../auth/roles.decorator';

/**
 * TeamService — the org-scoped team / identity admin (Plan 10-18, Task 2, req 2/3;
 * feature-list section 11; T-10-73/74/75/77). Invitations, role assignment, and
 * deactivation, plus the settings (sending-identity + plan/usage display and the
 * retention-policy CONFIGURATION store).
 *
 * INVARIANTS:
 *   - ORG-SCOPED (D-19, T-10-74): every read/write puts orgId IN the WHERE. A
 *     mutation on another org's user updates NOTHING (count 0) and is mapped to 403
 *     (notFoundOrForbidden) — no existence leak, no cross-tenant touch. (The
 *     ADMIN-ONLY boundary itself is enforced at the controller via @Roles('admin'),
 *     T-10-73; this service is the org-scoped data layer.)
 *   - DEACTIVATION (T-10-75): sets deactivatedAt; the row is NEVER deleted (the audit
 *     trail stays intact). AuthService.validateUser rejects a user with a non-null
 *     deactivatedAt, so login fails after deactivation.
 *   - INVITES (T-10-77): an invite STORES a bcrypt-hashed credential so the user can
 *     authenticate; it transmits NOTHING (email-send is Phase 11).
 *   - AUDIT (req 3): every mutation writes ONE append-only audit row.
 *   - RETENTION (T-10-76): the configuration is STORED only; NOTHING in Phase 10
 *     reads it to delete data (the enforcement JOB is Phase 11).
 */

/** A team-member projection — NEVER exposes the password hash. */
export interface TeamMember {
  id: string;
  orgId: string;
  email: string;
  role: string;
  deactivatedAt: Date | null;
  createdAt: Date;
}

/**
 * The settings surface in the FE SettingsView shape (frontend/src/seed/seedData.ts): the team
 * roster, the sending identity (displayName + replyTo), the plan/usage display (tier + dealsUsed +
 * dealsLimit), and the gated auto-send config. The retention-policy config is no longer surfaced
 * here (the FE never reads it; PUT /settings/retention still stores it).
 */
export interface SettingsView {
  team: { name: string; role: 'Rep' | 'Admin'; email: string }[];
  sendingIdentity: { displayName: string; replyTo: string };
  plan: { tier: string; dealsUsed: number; dealsLimit: number };
  autoSend: { gatedTier: string; enabled: boolean };
}

/** The display-only plan limit for this wave (Stripe billing is P2; see feature-list 11). */
const DISPLAY_PLAN = { tier: 'standard', dealsLimit: 200 } as const;

/**
 * The auto-send default (P2 feature, display-only). There is no auto-send config column yet, so a
 * sensible default is returned: gated to the Desk tier, disabled. When an OrgSetting auto-send
 * column lands (Phase 11) this reads it; until then it is a stable constant the FE renders.
 */
const DEFAULT_AUTO_SEND = { gatedTier: 'Desk', enabled: false } as const;

@Injectable()
export class TeamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Project a raw User row to the safe TeamMember shape (no passwordHash). */
  private toMember(row: {
    id: string;
    orgId: string;
    email: string;
    role: string;
    deactivatedAt: Date | null;
    createdAt: Date;
  }): TeamMember {
    return {
      id: row.id,
      orgId: row.orgId,
      email: row.email,
      role: row.role,
      deactivatedAt: row.deactivatedAt,
      createdAt: row.createdAt,
    };
  }

  /** The org's team roster (org-scoped). Never includes the password hash. */
  async list(scope: { orgId: string }): Promise<TeamMember[]> {
    const rows = await this.prisma.user.findMany({
      where: { orgId: scope.orgId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => this.toMember(r));
  }

  /**
   * Invite a user into the org (admin-only at the controller). Creates a User in the
   * caller's org with a bcrypt-hashed credential + a role; the invited user can then
   * authenticate. The email-send is Phase 11 (T-10-77 — stored, not transmitted). A
   * duplicate email is a 409 (the email column is globally unique). Audited (req 3).
   */
  async invite(
    scope: { orgId: string; actorId: string },
    input: { email: string; password: string; role: Role },
  ): Promise<TeamMember> {
    const existing = await this.prisma.user.findUnique({
      where: { email: input.email },
    });
    if (existing) {
      throw new ConflictException('a user with that email already exists');
    }
    const passwordHash = await AuthService.hashPassword(input.password);
    const created = await this.prisma.user.create({
      data: {
        orgId: scope.orgId,
        email: input.email,
        passwordHash,
        role: input.role,
      },
    });
    await this.audit.record({
      actorId: scope.actorId,
      action: 'team-invite',
      targetType: 'user',
      targetId: created.id,
      orgId: scope.orgId,
    });
    return this.toMember(created);
  }

  /**
   * Reassign a user's role (admin-only at the controller). orgId IS in the WHERE
   * (updateMany) so a cross-tenant target updates nothing -> 403 (no existence leak,
   * T-10-74). Audited (req 3). Returns the updated member.
   */
  async assignRole(
    scope: { orgId: string; actorId: string },
    userId: string,
    role: Role,
  ): Promise<TeamMember> {
    const res = await this.prisma.user.updateMany({
      where: { id: userId, orgId: scope.orgId },
      data: { role },
    });
    if (res.count === 0) notFoundOrForbidden();
    await this.audit.record({
      actorId: scope.actorId,
      action: `team-role-${role}`,
      targetType: 'user',
      targetId: userId,
      orgId: scope.orgId,
    });
    // Re-read the (now org-confirmed) row for the response projection.
    const updated = await this.prisma.user.findFirst({
      where: { id: userId, orgId: scope.orgId },
    });
    return this.toMember(updated!);
  }

  /**
   * Deactivate a user (admin-only at the controller). Sets deactivatedAt (the row is
   * NEVER deleted) so AuthService rejects the user's login (T-10-75). orgId IS in the
   * WHERE so a cross-tenant target deactivates nothing -> 403 (T-10-74). Idempotent:
   * re-deactivating leaves the original timestamp. Audited (req 3).
   */
  async deactivate(
    scope: { orgId: string; actorId: string },
    userId: string,
  ): Promise<TeamMember> {
    // Only set deactivatedAt when it is currently null (idempotent — keeps the first
    // deactivation timestamp). orgId IS in the WHERE so cross-tenant -> count 0.
    const res = await this.prisma.user.updateMany({
      where: { id: userId, orgId: scope.orgId, deactivatedAt: null },
      data: { deactivatedAt: new Date() },
    });
    // count 0 is ambiguous (cross-tenant OR already-deactivated): confirm ownership
    // with an org-scoped read; a non-owned id -> 403 (no existence leak, T-10-74).
    const row = await this.prisma.user.findFirst({
      where: { id: userId, orgId: scope.orgId },
    });
    if (!row) notFoundOrForbidden();
    if (res.count > 0) {
      await this.audit.record({
        actorId: scope.actorId,
        action: 'team-deactivate',
        targetType: 'user',
        targetId: userId,
        orgId: scope.orgId,
      });
    }
    return this.toMember(row);
  }

  /**
   * The settings view in the FE SettingsView shape (frontend/src/seed/seedData.ts). The team
   * roster is derived from the org's app_user rows (name from the email local-part — there is no
   * dedicated name column yet; role title-cased to Rep | Admin). sending-identity + plan/usage are
   * DISPLAY-only for this wave (derived/static — no Stripe billing, P2). auto-send is the gated P2
   * default. dealsUsed is the org's live deal count (the metered-usage display).
   */
  async getSettings(scope: { orgId: string }): Promise<SettingsView> {
    const org = await this.prisma.org.findUnique({ where: { id: scope.orgId } });
    const dealsUsed = await this.prisma.deal.count({ where: { orgId: scope.orgId } });

    // The team roster — reuse the org-scoped member list, projected to the FE { name, role, email }.
    // Only ACTIVE members are shown (a deactivated member is excluded from the roster display).
    const members = await this.list(scope);
    const team = members
      .filter((m) => m.deactivatedAt == null)
      .map((m) => ({
        name: TeamService.displayNameFromEmail(m.email),
        role: TeamService.roleLabel(m.role),
        email: m.email,
      }));

    const orgName = org?.name ?? 'Organization';
    return {
      team,
      // DISPLAY-only sending identity (no live email transmission — Phase 10 sends
      // nothing). Derived from the org name; a configurable identity store is later scope.
      sendingIdentity: {
        displayName: `${orgName} Underwriting`,
        replyTo: 'submissions@sus.local',
      },
      plan: {
        tier: DISPLAY_PLAN.tier,
        dealsUsed,
        dealsLimit: DISPLAY_PLAN.dealsLimit,
      },
      autoSend: { ...DEFAULT_AUTO_SEND },
    };
  }

  /**
   * Derive a display name from an email local-part (there is no name column yet): the part before
   * the @ with dot/underscore/hyphen separators turned into spaced, capitalized words
   * (e.g. "a.mercer" -> "A. Mercer", "rep.a" -> "Rep. A"). A best-effort humanization for display.
   */
  private static displayNameFromEmail(email: string): string {
    const local = email.split('@')[0] ?? email;
    const parts = local.split(/[._-]+/).filter(Boolean);
    if (parts.length === 0) return email;
    return parts
      .map((p) => (p.length === 1 ? `${p.toUpperCase()}.` : p[0].toUpperCase() + p.slice(1)))
      .join(' ');
  }

  /** Title-case a stored role (rep | admin) to the FE label (Rep | Admin). */
  private static roleLabel(role: string): 'Rep' | 'Admin' {
    return role === 'admin' ? 'Admin' : 'Rep';
  }

  /**
   * Store the retention-policy CONFIGURATION (admin-only at the controller, T-10-76).
   * Upserts the org's single OrgSetting row. This ONLY stores the number of days; it
   * does NOT run a deletion job (the enforcement JOB is Phase 11). Audited (req 3).
   */
  async setRetention(
    scope: { orgId: string; actorId: string },
    retentionDays: number,
  ): Promise<{ retentionDays: number }> {
    const row = await this.prisma.orgSetting.upsert({
      where: { orgId: scope.orgId },
      create: { orgId: scope.orgId, retentionDays },
      update: { retentionDays },
    });
    await this.audit.record({
      actorId: scope.actorId,
      action: 'settings-retention',
      targetType: 'org',
      targetId: scope.orgId,
      orgId: scope.orgId,
    });
    return { retentionDays: row.retentionDays };
  }
}
