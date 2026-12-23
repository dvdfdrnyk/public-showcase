// risk-input.adapter.ts — Mode-A DTO → RiskComputeInput (the @23-street/risk-core
// engine entry shape). STATELESS, NO DB read.
//
// The B2B app writes its OWN DTO→RiskComputeHolding adapter (09-PATTERNS.md) rather
// than reusing apps/api's DB-driven RiskInputAdapter (which reads
// portfolio_holdings via Prisma). Mode-A values are SELF-REPORTED — live
// market-data sourcing (Yahoo/Massive vol) is OUT of v1 Mode-A scope. Per-position
// annualised vol is therefore taken from a provided `vol` field on the position, or
// the documented DEFAULT_VOL when absent. Modes B/C (Plan 09, Plaid-verified) layer
// real provenance + market-data sourcing on top.

import { Injectable } from '@nestjs/common';
import {
  type RiskComputeInput,
  type RiskComputeHolding,
} from '@23-street/risk-core';
import type { ModeARequestDto, PositionDto } from './dto/mode-a.dto';

/**
 * Documented default annualised vol (decimal) for a self-reported Mode-A position
 * with no provided `vol`. 0.30 is a conservative broad-equity annual sigma; it only
 * applies when the caller does not supply a position-level vol. (Modes B/C source
 * real vol from market data.)
 */
export const DEFAULT_VOL = 0.3;

/** Security types that contribute equity collateral to the compute universe. */
function isEquityLike(type: string): boolean {
  return type === 'equity';
}

@Injectable()
export class RiskInputAdapter {
  /**
   * Map the Mode-A DTO to a RiskComputeInput. Equity-like positions become
   * RiskComputeHoldings (the engine's collateral universe); cash-equivalent /
   * self-reported cash flows into cashValue. Non-equity, non-cash positions
   * (options, fixed income) are not collateral in the v1 compute and are omitted
   * from the holdings universe — eligibility has already gated them.
   */
  toComputeInput(dto: ModeARequestDto): RiskComputeInput {
    const holdings: RiskComputeHolding[] = [];
    let cashValue = dto.cash_value ?? 0;

    dto.positions.forEach((p, i) => {
      if (p.is_cash_equivalent) {
        cashValue += p.value;
        return;
      }
      if (!isEquityLike(p.type) || !p.ticker) {
        // Options / fixed income / other are not v1 collateral in the compute
        // (eligibility gates them). They do not enter the holdings universe.
        return;
      }
      holdings.push(this.toHolding(p, i));
    });

    return {
      holdings,
      cashValue,
      ...(dto.prev_day_util != null ? { prevDayUtil: dto.prev_day_util } : {}),
    };
  }

  private toHolding(p: PositionDto, index: number): RiskComputeHolding {
    return {
      id: `mode-a-${index}`,
      symbol: p.ticker as string,
      quantity: p.quantity,
      marketValue: p.value,
      vol: p.vol ?? DEFAULT_VOL,
    };
  }
}
