// Thin @Injectable wrapper over the pure engine in @23-street/risk-core.
//
// D-24 extraction (Phase 09 Plan 02): the full single-shot pipeline body was
// moved verbatim into `runRiskCompute()` in @23-street/risk-core (compute/run.ts)
// so apps/api and the B2B backend consume ONE source of engine truth. This
// class keeps the IDENTICAL name + `compute()` signature so existing DI
// consumers (RiskEngineService) are untouched; the types are re-exported from
// @23-street/risk-core for any apps/api file that imported them from this module.

import { Injectable } from '@nestjs/common';
import {
  runRiskCompute,
  type RiskComputeInput,
  type RiskComputeResult,
} from '@23-street/risk-core';

export type {
  RiskComputeInput,
  RiskComputeResult,
  RiskComputeHolding,
} from '@23-street/risk-core';

@Injectable()
export class RiskComputeService {
  compute(input: RiskComputeInput): RiskComputeResult {
    return runRiskCompute(input);
  }
}
