// GET /risk/:userId — latest risk snapshot REST read (SPEC Req 4 + Req 11).
//
// The push-then-read counterpart to the SSE stream: a consumer that receives a
// `risk_updated` SSE event reads the full snapshot here. The returned snapshot
// is `findLatest()` UNMODIFIED — it INCLUDES `ltv` (08-02 W3, the field the app
// (08-08) + dev/ops monitor (08-11) both render). Do NOT strip ltv.
//
// SCOPE (T-08-15 / T-08-06 / D-24, Req 11): the global BearerAuthGuard (08-03)
// attaches req.userId + req.userRole; `assertOwnScope(req, userId)` 403s a
// cardholder reading another user's verdict and lets devops read any user.

import { Controller, Get, NotFoundException, Param, Req } from '@nestjs/common';
import {
  assertOwnScope,
  type AuthedRequest,
} from '../auth/roles.decorator';
import { RiskEngineService, type RiskAssessment } from './risk-engine.service';

// Req 12 / D-14: reason codes are monitor/devops-only — they must never reach a
// cardholder, not even on their own snapshot. The cardholder-facing view is the
// full snapshot MINUS reasonCodes (ltv stays — W3), PLUS an explicit `denied`
// boolean (08 REVIEW CR-03) so the app can render the ONE generic denial without
// reading reason detail and without the dead-code `limit===0 && tier===...`
// sentinel that no writer ever produces. `denied` is derived server-side from
// the persisted reason codes BEFORE they are stripped.
export type CardholderRiskView = Omit<RiskAssessment, 'reasonCodes'> & {
  denied: boolean;
};

// 08 REVIEW CR-03: the reason codes that mark a persisted snapshot as a hard
// denial. Deriving `denied` from these (server-side) replaces the unreachable
// client-side `creditLimitRecommendation === 0 && aprTier === 'unconnected_30pct'`
// sentinel — that magic combination is never persisted by any writer, so the
// cardholder denial UI was dead code on the live read path.
const DENIAL_REASON_CODES = new Set(['eligibility_hard_reject', 'eligibility_classifier_error']);

function isDeniedSnapshot(snapshot: RiskAssessment): boolean {
  return snapshot.reasonCodes.some((code) => DENIAL_REASON_CODES.has(code));
}

@Controller('risk')
export class RiskReadController {
  constructor(private readonly riskEngine: RiskEngineService) {}

  @Get(':userId')
  async read(
    @Req() req: AuthedRequest,
    @Param('userId') userId: string,
  ): Promise<RiskAssessment | CardholderRiskView> {
    // T-08-06: cardholder may only read its own snapshot; devops all-scope.
    assertOwnScope(req, userId);
    const snapshot = await this.riskEngine.findLatest(userId);
    if (!snapshot) {
      throw new NotFoundException(`no risk snapshot for user ${userId}`);
    }
    // ltv stays in the payload (W3). Strip reasonCodes for cardholders so the
    // API contract — not just the client — honors Req 12 / D-14; devops keeps
    // them for the monitor's reason-code surface. CR-03: derive the explicit
    // `denied` boolean from the reason codes BEFORE stripping them, so the
    // cardholder app surfaces the generic denial without reading any reason
    // detail (and without the dead-code limit-0 sentinel).
    if (req.userRole === 'cardholder') {
      const { reasonCodes: _reasonCodes, ...rest } = snapshot;
      const cardholderView: CardholderRiskView = {
        ...rest,
        denied: isDeniedSnapshot(snapshot),
      };
      return cardholderView;
    }
    return snapshot;
  }
}
