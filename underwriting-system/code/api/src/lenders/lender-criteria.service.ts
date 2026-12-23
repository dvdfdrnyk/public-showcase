import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { CriteriaWeightsDto, LenderCriteriaDto } from './dto/lender-criteria.dto';
import { DEFAULT_WEIGHTS } from '../matching/scoring.config';

/**
 * LenderCriteriaService — VERSIONED lender criteria (Plan 10-10, Task 2, req 9,
 * T-10-46). The versioning discipline (10-PATTERNS.md
 * "src/lenders/lender-criteria.service.ts"):
 *
 *   NEW-ROW-PER-EDIT. Saving criteria reads the current max `version` for the
 *   lender and writes a BRAND-NEW LenderCriteriaVersion row at `version = max + 1`
 *   with an `effectiveAt = now()`. Prior rows are NEVER mutated or deleted — the
 *   full change history is retained and retrievable (req 9: criteria versioning
 *   with change history + effective dates). The ACTIVE version is the latest by
 *   `effectiveAt`. A MatchRun pins the `criteriaVersionId` it scored against
 *   (10-11) so a past match decision is reproducible for a dispute (T-10-46:
 *   silently changing criteria to alter a past match is defeated — the past row is
 *   immutable and still pinned).
 *
 * Every read/write is org-scoped (orgId IN the WHERE — D-19, T-10-47). This
 * service does the data work; the controller does the admin gating (@Roles) and
 * the audit write.
 */

/**
 * The default per-lender fit weights (D-13) the questionnaire applies when a save omits
 * `weights`. SINGLE SOURCE OF TRUTH (D-14): these are imported from
 * `src/matching/scoring.config.ts` — the SAME object the matching engine's fit score reads —
 * so editing the weights in one place changes BOTH the questionnaire defaults and the score.
 * The local duplicate that used to live here is gone (test/scoring-config.spec.ts guards it).
 *
 * Exported as a function so the SoT-linkage test can assert the service's resolved defaults
 * deep-equal scoring.config's DEFAULT_WEIGHTS.
 */
export function resolveDefaultWeights(): Required<CriteriaWeightsDto> {
  return { ...DEFAULT_WEIGHTS };
}

export interface SaveCriteriaInput {
  orgId: string;
  lenderId: string;
  criteria: LenderCriteriaDto;
  weights?: CriteriaWeightsDto;
}

@Injectable()
export class LenderCriteriaService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Save criteria for a lender as a NEW version. Reads the current max version for
   * the (org, lender) pair and writes a new row at max+1 with effectiveAt=now().
   * Prior rows are left untouched (the change-history invariant). Weights default
   * to DEFAULT_WEIGHTS when omitted, merged over any partial map supplied.
   *
   * NOTE: at single-worker SUS scale (A1) the max-then-create read+write is the
   * deliberate simple path; a unique (lenderId, version) index + retry is the
   * Phase-11 concurrency hardening (kept out per D-19's "don't pull forward").
   */
  async saveCriteria(input: SaveCriteriaInput) {
    const latest = await this.prisma.lenderCriteriaVersion.findFirst({
      where: { orgId: input.orgId, lenderId: input.lenderId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    const nextVersion = (latest?.version ?? 0) + 1;

    const weights: Required<CriteriaWeightsDto> = {
      ...resolveDefaultWeights(),
      ...(input.weights ?? {}),
    };

    return this.prisma.lenderCriteriaVersion.create({
      data: {
        orgId: input.orgId,
        lenderId: input.lenderId,
        version: nextVersion,
        // effectiveAt defaults to now() in the schema; set explicitly for clarity.
        effectiveAt: new Date(),
        criteria: input.criteria as never,
        weights: weights as never,
      },
    });
  }

  /**
   * The ACTIVE criteria for a lender — the latest by effectiveAt (tie-break on
   * version so two same-instant edits still resolve deterministically to the
   * higher version). Org-scoped; returns null when the lender has no criteria yet.
   */
  async getActiveCriteria(orgId: string, lenderId: string) {
    return this.prisma.lenderCriteriaVersion.findFirst({
      where: { orgId, lenderId },
      orderBy: [{ effectiveAt: 'desc' }, { version: 'desc' }],
    });
  }

  /**
   * The LATEST criteria version for a lender by VERSION number (the highest `version`), org-scoped.
   * Returns null when the lender has no criteria yet. Used by the GET /lenders view to surface the
   * lender's current criteria-version number + when that version was written (lastUpdated). This is
   * distinct from getActiveCriteria (which orders by effectiveAt) — the FE lender table shows the
   * MONOTONIC version count, so it reads the max version.
   */
  async getLatestVersion(orgId: string, lenderId: string) {
    return this.prisma.lenderCriteriaVersion.findFirst({
      where: { orgId, lenderId },
      orderBy: { version: 'desc' },
    });
  }

  /**
   * The full criteria CHANGE HISTORY for a lender — every retained version,
   * org-scoped, ordered oldest-first by version (so the caller sees [v1, v2, ...]).
   * Proves prior versions remain retrievable (req 9).
   */
  async getCriteriaHistory(orgId: string, lenderId: string) {
    return this.prisma.lenderCriteriaVersion.findMany({
      where: { orgId, lenderId },
      orderBy: { version: 'asc' },
    });
  }
}
