/**
 * Phase 5.1 D-05 + D-06: shared eligibility types.
 *
 * Sourced verbatim from 5.1-CONTEXT.md D-05 + PLAID-COLLATERAL-FILTER-MAPPING.md §3.
 */
import type { ReasonCode } from './reason-codes';

export type RefreshTrigger = 'scheduled' | 'on_demand' | 'webhook' | 'manual';

export type EligibilityReasonCode = {
  code: ReasonCode;
  tier: 'L1' | 'L2' | 'L3' | 'L4' | 'asset_class' | 'unknown';
  section: 'A' | 'B';
  severity: 'position_drop' | 'soft_demote' | 'hard_reject';
  position_ids: string[]; // refs to portfolio_holdings rows
  detected_at: string; // ISO 8601
};

export type ClassifiedPosition =
  | { kind: 'equity_long'; ticker: string; shares: number; value: number; holdingIds: string[]; accountId: string }
  | { kind: 'equity_short'; ticker: string; shares: number; value: number; holdingIds: string[]; accountId: string }
  | { kind: 'cash' | 'cash_equivalent'; value: number; accountId: string }
  | {
      kind: 'foreign';
      ticker: string | null;
      value: number;
      reason: 'iso_currency' | 'foreign_mic' | 'adr';
      holdingIds: string[];
      accountId: string;
    }
  | { kind: 'fixed_income'; ticker: string | null; value: number; holdingIds: string[]; accountId: string }
  | { kind: 'crypto'; value: number; holdingIds: string[]; accountId: string }
  | { kind: 'derivative_other'; value: number; holdingIds: string[]; accountId: string }
  | {
      kind: 'option_naked';
      underlying: string;
      side: 'long' | 'short';
      type: 'put' | 'call';
      strike: number;
      expiration: string;
      contracts: number;
      value: number;
      holdingIds: string[];
      accountId: string;
    }
  | {
      kind: 'unclassifiable';
      reason: 'null_ticker_and_option' | 'lone_leg_no_cover';
      value: number;
      holdingIds: string[];
      accountId: string;
    };

export type DetectedStrategy = {
  code: ReasonCode;
  section: 'A' | 'B';
  severity: 'position_drop' | 'soft_demote' | 'hard_reject';
  underlying: string;
  accountId: string;
  holdingIds: string[]; // legs that compose this strategy
  legs: Array<{
    kind: 'equity' | 'option';
    side: 'long' | 'short';
    contractType?: 'put' | 'call';
    strike?: number;
    expiration?: string;
    quantity: number;
  }>;
};

export type EligibilityOutcome =
  | { outcome: 'eligible'; reasonCodes: EligibilityReasonCode[]; filteredHoldingIds: Set<string>; engineInvoked: true }
  | { outcome: 'soft_demote'; reasonCodes: EligibilityReasonCode[]; fallbackLimit: 1500; engineInvoked: false }
  | { outcome: 'hard_reject'; reasonCodes: EligibilityReasonCode[]; engineInvoked: false }
  | { outcome: 'pending_classification'; reasonCodes: EligibilityReasonCode[]; engineInvoked: false }
  | { outcome: 'classifier_error'; reasonCodes: EligibilityReasonCode[]; engineInvoked: false; errorMessage: string };
