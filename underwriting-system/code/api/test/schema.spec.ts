import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Schema-shape guard (no DB, no app boot — reads schema.prisma as text).
 *
 * Prisma is the single source of DDL truth for SUS (D-08). This spec pins the
 * invariants the whole phase builds on: all 21 models present + @@map'd, org_id
 * on every tenant-owned table, the append-only audit table with NO actor FK, and
 * the ParseJob queue columns (RESEARCH Pattern 1). The Python worker's SQLAlchemy
 * mirror is checked against these same @@map names by backend/tests/test_schema_drift.py.
 *
 * Lives under test/ (the plan's named path) and runs in the FAST unit runner
 * (test/ is on jest.config.js roots) — it needs no SUS_DATABASE_URL.
 */
const SCHEMA = readFileSync(join(__dirname, '..', 'prisma', 'schema.prisma'), 'utf8');

const MODELS = [
  'Org',
  'User',
  'AuditEvent',
  'Deal',
  'DealFile',
  'ParseJob',
  'Statement',
  'Transaction',
  'ReconResult',
  'ScrubMetric',
  'DetectedPosition',
  'Lender',
  'LenderCriteriaVersion',
  'MatchRun',
  'MatchResult',
  'SubmissionPackage',
  'SendRecord',
  'Offer',
  'FunderSignature',
  'OrgSetting',
  'Discrepancy',
];

// Every model that holds tenant data carries org_id + @@index([orgId]). Org is the
// tenant ROOT (its own id IS the tenant id) so it is the only model without org_id.
const TENANT_OWNED = MODELS.filter((m) => m !== 'Org');

function modelBlock(name: string): string {
  const re = new RegExp(`model ${name} \\{([\\s\\S]*?)\\n\\}`, 'm');
  const match = SCHEMA.match(re);
  if (!match) throw new Error(`model ${name} not found in schema.prisma`);
  return match[1];
}

describe('schema.prisma shape', () => {
  it('declares exactly the 21 SUS models', () => {
    const declared = [...SCHEMA.matchAll(/^model (\w+) \{/gm)].map((m) => m[1]).sort();
    expect(declared).toEqual([...MODELS].sort());
    expect(declared).toHaveLength(21);
  });

  it('maps every model to a snake_case table (@@map)', () => {
    const mapCount = (SCHEMA.match(/@@map\(/g) ?? []).length;
    expect(mapCount).toBe(21);
    for (const model of MODELS) {
      expect(modelBlock(model)).toMatch(/@@map\("/);
    }
  });

  it('carries org_id, indexed by orgId, on every tenant-owned model', () => {
    for (const model of TENANT_OWNED) {
      const block = modelBlock(model);
      expect(block).toMatch(/@map\("org_id"\)/);
      // orgId must be indexed for tenant-scoped queries — either a non-unique
      // @@index([orgId]) (multi-row tenant tables) or a @unique on org_id for a
      // singleton-per-org table (OrgSetting: one settings row per tenant, where the
      // @unique IS the index). Both satisfy the tenant-isolation invariant.
      const indexedByOrg =
        /@@index\(\[orgId\]\)/.test(block) || /orgId\s+String\s+@unique/.test(block);
      expect(indexedByOrg).toBe(true);
    }
  });

  it('uses opaque uuid ids on every model', () => {
    for (const model of MODELS) {
      expect(modelBlock(model)).toMatch(/id\s+String\s+@id\s+@default\(uuid\(\)\)/);
    }
  });

  it('keeps AuditEvent append-only with NO actor FK (plain actorId column)', () => {
    const block = modelBlock('AuditEvent');
    expect(block).toMatch(/actorId\s+String\s+@map\("actor_id"\)/);
    // No relation field pointing at User (a relation would let a user delete cascade the log).
    expect(block).not.toMatch(/@relation/);
    expect(block).not.toMatch(/\bUser\b/);
    expect(block).toMatch(/timestamp\s+DateTime\s+@default\(now\(\)\)/);
  });

  it('gives ParseJob the SKIP-LOCKED queue columns (RESEARCH Pattern 1)', () => {
    const block = modelBlock('ParseJob');
    expect(block).toMatch(/status\s+String\s+@default\("queued"\)/);
    expect(block).toMatch(/visibleAt\s+DateTime\?\s+@map\("visible_at"\)/);
    expect(block).toMatch(/workerId\s+String\?\s+@map\("worker_id"\)/);
    expect(block).toMatch(/attempts\s+Int\s+@default\(0\)/);
    expect(block).toMatch(/@@index\(\[status, visibleAt\]\)/);
  });

  it('seeds FunderSignature test-only (D-15/D-23 — must not carry to Ph11)', () => {
    expect(modelBlock('FunderSignature')).toMatch(/testOnly\s+Boolean\s+@default\(true\)/);
  });

  it('shapes Transaction on OFX/STMTTRN (signed amount + explicit direction)', () => {
    const block = modelBlock('Transaction');
    expect(block).toMatch(/rawDescription\s+String\s+@map\("raw_description"\)/);
    expect(block).toMatch(/amount\s+Decimal/);
    expect(block).toMatch(/direction\s+String/);
    expect(block).toMatch(/achCompanyId\s+String\?\s+@map\("ach_company_id"\)/);
  });
});
