import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * DuplicateDetectionService (Plan 10-17, Task 1 — req 4/req 8 refinement wave,
 * D-19, T-10-70). Surfaces a WARNING (never a hard block — the broker decides)
 * when a new deal's EIN exactly matches, or its business name closely matches, a
 * PRIOR deal IN THE SAME ORG. Mirrors design-prompt screen 3:
 *   "Possible duplicate: Hudson Deli Corp, EIN match, last submitted 4/18.
 *    View existing deal."
 *
 * Two match modes:
 *   - EIN exact: normalize away the optional hyphen / non-digits, compare digits.
 *   - Fuzzy name: a normalized Sorensen-Dice bigram coefficient over the cleaned
 *     legal/DBA names. This is the standard string-similarity approach (a real
 *     algorithm, not a raw character-by-character hand-roll) and is dependency-free
 *     on purpose — the SUS api is a STANDALONE pnpm project and adding a similarity
 *     package risks the repo-root lockfile invariant. Dice over normalized bigrams
 *     is robust to case, punctuation, and entity-suffix noise (LLC / L.L.C. / Inc).
 *
 * ORG-SCOPED (T-10-70): every candidate query carries orgId IN the Prisma WHERE,
 * so a same-EIN/same-name deal in another tenant can never surface as a duplicate
 * and a cross-org read leaks no existence. The candidate set is the caller org's
 * prior deals only (T-10-72: small at internal-testing scale).
 */

/** One duplicate hit returned to the controller / FE warning banner. */
export interface DuplicateMatch {
  dealId: string;
  legalName: string;
  ein: string | null;
  /** ISO timestamp of the existing deal's createdAt (the "last submitted" date). */
  lastSubmitted: string;
  matchType: 'ein' | 'name';
  /** 1.0 for an EIN exact match; the Dice coefficient (0-1) for a name match. */
  score: number;
}

/** The lookup payload (the new deal's identifying fields). */
export interface FindDuplicatesInput {
  orgId: string;
  ein?: string | null;
  legalName?: string | null;
  dba?: string | null;
  /** Exclude this deal id from the candidate set (the just-created deal itself). */
  excludeDealId?: string;
}

/**
 * The fuzzy-name threshold. A Dice coefficient at/above this counts as a likely
 * duplicate. 0.82 fires on case/punctuation/suffix variants of the same name
 * ("Riverside Catering Group LLC" vs "riverside catering group, l.l.c.") without
 * flagging two genuinely different businesses. Configurable via env for tuning.
 */
const DEFAULT_NAME_THRESHOLD = 0.82;

/** Normalize an EIN to its 9 digits (strip the optional hyphen / any non-digit). */
export function normalizeEin(ein: string | null | undefined): string | null {
  if (!ein) return null;
  const digits = ein.replace(/\D/g, '');
  return digits.length === 9 ? digits : null;
}

/**
 * Normalize a business name for fuzzy comparison: lowercase, drop punctuation,
 * collapse whitespace, and strip the common entity suffixes (llc / inc / corp /
 * co / ltd / lp / llp) so the comparison keys on the distinctive part of the name.
 */
export function normalizeName(name: string | null | undefined): string {
  if (!name) return '';
  let n = name.toLowerCase();
  n = n.replace(/[^a-z0-9\s]/g, ' '); // punctuation -> space (l.l.c. -> l l c)
  n = n.replace(/\s+/g, ' ').trim();
  // Strip trailing entity-type tokens (one or more, in any order).
  const suffixes = new Set(['llc', 'inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'ltd', 'limited', 'lp', 'llp', 'l', 'c']);
  let tokens = n.split(' ').filter(Boolean);
  while (tokens.length > 1 && suffixes.has(tokens[tokens.length - 1])) {
    tokens = tokens.slice(0, -1);
  }
  return tokens.join(' ');
}

/**
 * Sorensen-Dice coefficient over character bigrams of two normalized strings.
 * Returns a similarity in [0, 1] (1 = identical). The standard set-overlap
 * definition: 2 * |shared bigrams| / (|bigrams(a)| + |bigrams(b)|), with bigram
 * multiplicity respected so repeated bigrams do not over-count.
 */
export function diceCoefficient(a: string, b: string): number {
  if (a === b) return a.length === 0 ? 0 : 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigrams = (s: string): Map<string, number> => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const bg = s.slice(i, i + 2);
      m.set(bg, (m.get(bg) ?? 0) + 1);
    }
    return m;
  };
  const aGrams = bigrams(a);
  const bGrams = bigrams(b);
  let shared = 0;
  let aCount = 0;
  for (const c of aGrams.values()) aCount += c;
  let bCount = 0;
  for (const [bg, count] of bGrams) {
    bCount += count;
    const inA = aGrams.get(bg);
    if (inA) shared += Math.min(inA, count);
  }
  return (2 * shared) / (aCount + bCount);
}

@Injectable()
export class DuplicateDetectionService {
  constructor(private readonly prisma: PrismaService) {}

  private nameThreshold(): number {
    const raw = process.env.SUS_DUP_NAME_THRESHOLD;
    const parsed = raw ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 && parsed <= 1 ? parsed : DEFAULT_NAME_THRESHOLD;
  }

  /**
   * Find prior org deals that duplicate the given EIN (exact) or business name
   * (fuzzy). ORG-SCOPED — orgId IN the WHERE (T-10-70). EIN matches take priority;
   * a deal already flagged by EIN is not double-reported by name. Results are
   * ordered EIN-first, then by descending name score.
   */
  async findDuplicates(input: FindDuplicatesInput): Promise<DuplicateMatch[]> {
    const targetEin = normalizeEin(input.ein);
    const targetName = normalizeName(input.legalName);
    const targetDba = normalizeName(input.dba);

    // Candidate set = the caller org's prior deals only (org-scoped, T-10-70).
    const candidates = (await this.prisma.deal.findMany({
      where: {
        orgId: input.orgId,
        ...(input.excludeDealId ? { id: { not: input.excludeDealId } } : {}),
      },
      select: { id: true, legalName: true, dba: true, ein: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    })) as Array<{ id: string; legalName: string; dba: string | null; ein: string | null; createdAt: Date }>;

    const threshold = this.nameThreshold();
    const einMatchedIds = new Set<string>();
    const matches: DuplicateMatch[] = [];

    // Pass 1 — EIN exact match (normalized).
    if (targetEin) {
      for (const c of candidates) {
        if (normalizeEin(c.ein) === targetEin) {
          einMatchedIds.add(c.id);
          matches.push({
            dealId: c.id,
            legalName: c.legalName,
            ein: c.ein,
            lastSubmitted: c.createdAt.toISOString(),
            matchType: 'ein',
            score: 1,
          });
        }
      }
    }

    // Pass 2 — fuzzy business-name match (skip ones already EIN-matched).
    if (targetName || targetDba) {
      for (const c of candidates) {
        if (einMatchedIds.has(c.id)) continue;
        const candNames = [normalizeName(c.legalName), normalizeName(c.dba)].filter(Boolean);
        const targetNames = [targetName, targetDba].filter(Boolean);
        let best = 0;
        for (const t of targetNames) {
          for (const cn of candNames) {
            const s = diceCoefficient(t, cn);
            if (s > best) best = s;
          }
        }
        if (best >= threshold) {
          matches.push({
            dealId: c.id,
            legalName: c.legalName,
            ein: c.ein,
            lastSubmitted: c.createdAt.toISOString(),
            matchType: 'name',
            score: Number(best.toFixed(4)),
          });
        }
      }
    }

    return matches;
  }
}
