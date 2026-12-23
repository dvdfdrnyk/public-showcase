// @23-street/risk-core — single source of engine truth (D-24).
//
// PURE — zero RUNTIME deps. The only third-party import across the moved files
// is `import type … from 'plaid'` (erased at compile). No @nestjs/*, no
// @prisma/client, no runtime plaid. Consumed by apps/api (via the 3-line
// @Injectable RiskComputeService wrapper + the eligibility orchestrator) and by
// the B2B backend directly.

export { computeBlendedCredit } from './compute/credit';
export { parametricVaR, mcVaR, histVaR, haircut10dFromParametric } from './compute/var';
export { computeConcentration } from './compute/concentration';
export { runRiskCompute } from './compute/run';
export { classifyHoldings } from './eligibility/strategy-classifier';
export { evaluateEligibility } from './eligibility/eligibility-gate';
export { REASON_CODES, SEVERITY_BY_CODE } from './eligibility/reason-codes';

// `ReasonCode` lives in reason-codes.ts (types.ts only imports it), so it is
// re-exported from its true source — the rest of the eligibility type surface
// comes from types.ts.
export type { ReasonCode } from './eligibility/reason-codes';
export type {
  EligibilityOutcome,
  EligibilityReasonCode,
  ClassifiedPosition,
  DetectedStrategy,
  RefreshTrigger,
} from './eligibility/types';
export type { RiskComputeInput, RiskComputeResult, RiskComputeHolding } from './compute/run';
export type { BlendedCreditResult } from './compute/credit';
