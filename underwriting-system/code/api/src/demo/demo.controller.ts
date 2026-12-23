// demo.controller.ts — the NODE_ENV/flag-gated "rich demo book" surface (Workstream B).
//
// Three authenticated, org-scoped endpoints a FE Settings button calls to populate /
// reset / inspect a realistic MCA-broker underwriting book for the CALLER's org. The
// book is produced through the REAL pipeline + REAL services (DemoService) — statements
// are parsed by the running Python worker; matches/offers/sends go through the existing
// services. No row is hand-crafted beyond config (lenders/criteria) + the final deal.status.
//
// GATING (mirrors DevModule exactly):
//   - The controller is registered in the AppModule graph ONLY outside production AND when a
//     dev/demo flag is set (app.module conditional).
//   - requireDemo() is the runtime belt-and-suspenders.
//   - The routes are NOT @Public — a valid JWT is required and every action is org-scoped to
//     the verified principal's orgId (never a body/URL-supplied org).

import { BadRequestException, Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentUser, type AuthPrincipal } from '../auth/current-user.decorator';
import { Roles } from '../auth/roles.decorator';
import { DemoService } from './demo.service';

@Controller('demo')
export class DemoController {
  constructor(private readonly demo: DemoService) {}

  /**
   * POST /demo/populate — build the rich book for the caller's org. Idempotent: clears the
   * org's existing demo data first, then rebuilds via the real pipeline. Returns the summary
   * counts + status breakdown + parse-wait behavior. Admin-only (it rebuilds the org's whole book;
   * the Settings screen shows the control to admins only).
   */
  @Post('populate')
  @Roles('admin')
  async populate(@CurrentUser() user: AuthPrincipal) {
    this.requireDemo();
    return this.demo.populate(user);
  }

  /** POST /demo/reset: delete ALL of the caller-org's demo data; return the org to EMPTY. Admin-only. */
  @Post('reset')
  @Roles('admin')
  async reset(@CurrentUser() user: AuthPrincipal) {
    this.requireDemo();
    return this.demo.reset(user);
  }

  /** GET /demo/status — whether demo data exists for the caller's org + the current counts. */
  @Get('status')
  async status(@CurrentUser() user: AuthPrincipal) {
    this.requireDemo();
    return this.demo.status(user);
  }

  /**
   * POST /demo/deals/:id/simulate-offers — DEMO-ONLY: patch the no-real-lenders hole in the full
   * demo flow. Records the send (if the deal is not already sent) and logs a spread of real lender
   * offers so the deal flows into Submissions + Closing on a single deal. Idempotent (no-op once the
   * deal has offers). Org-scoped to the verified principal.
   */
  @Post('deals/:id/simulate-offers')
  async simulateOffers(
    @CurrentUser() user: AuthPrincipal,
    @Param('id') id: string,
  ) {
    this.requireDemo();
    return this.demo.simulateOffers(user, id);
  }

  /**
   * Runtime gate (belt-and-suspenders to the app.module conditional). These authenticated but
   * DESTRUCTIVE/heavyweight demo routes are enabled ONLY outside production AND when an explicit
   * dev/demo opt-in flag is set (SUS_DEV_ENDPOINTS or SUS_DEMO_ENDPOINTS), and NEVER in production.
   */
  private requireDemo(): void {
    const enabled =
      process.env.NODE_ENV === 'test' ||
      process.env.SUS_DEV_ENDPOINTS === 'true' ||
      process.env.SUS_DEMO_ENDPOINTS === 'true';
    if (process.env.NODE_ENV === 'production' || !enabled) {
      throw new BadRequestException(
        'demo endpoints disabled — set SUS_DEMO_ENDPOINTS=true (or SUS_DEV_ENDPOINTS=true) to enable in non-production',
      );
    }
  }
}
