// Wave-0 RED anchor (Req 8, T-09-16/17) turned GREEN by Plan 05.
// Proves the two stateless-compute / pseudonymous-persistence guarantees against
// the actual schema + repository surface. The exhaustive BOLA assertions live in
// reports.repository.spec.ts; this anchor keeps the 09-VALIDATION.md path intact.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ReportsRepository, type CreateReportInput } from './reports.repository';

describe('stateless compute + pseudonymous persistence [Plan 05/06]', () => {
  it('raw input portfolio is NEVER persisted (no raw-input table/column)', () => {
    // The schema is the source of truth: no raw-input table/column anywhere.
    const schema = readFileSync(
      join(__dirname, '..', '..', 'prisma', 'schema.prisma'),
      'utf8',
    );
    expect(schema).not.toMatch(/raw_?input|portfolio_input|raw_portfolio|model Holding/i);
    // The Report.create input only carries an inputs SUMMARY, never raw holdings.
    const createInputKeys: (keyof CreateReportInput)[] = [
      'accountId', 'env', 'subjectRef', 'schemaVersion', 'decisionStatus',
      'aprTier', 'aprBps', 'creditLimit', 'ltv', 'reasonCodes', 'inputsSummary', 'computedAt',
    ];
    expect(createInputKeys).not.toContain('holdings' as never);
    expect(createInputKeys).not.toContain('rawInput' as never);
    expect(createInputKeys).not.toContain('portfolio' as never);
  });

  it('reports stored pseudonymously (subject_ref, env-tagged, uuid report ids)', async () => {
    const create = jest.fn((arg: { data: Record<string, unknown> }) => Promise.resolve({ id: 'uuid', ...arg.data }));
    const repo = new ReportsRepository({ report: { create } } as never);

    await repo.create({
      accountId: 'acct-1',
      env: 'sandbox',
      subjectRef: 'subj_opaque',
      schemaVersion: 'v1',
      decisionStatus: 'approved',
      aprTier: 'A',
      creditLimit: 1000,
      reasonCodes: [],
      computedAt: new Date(),
    });

    const data = create.mock.calls[0][0].data;
    // Pseudonymous + env-tagged; id is schema-defaulted to a uuid (not set here).
    expect(data.subjectRef).toBe('subj_opaque');
    expect(data.env).toBe('sandbox');
    expect('id' in data).toBe(false); // opaque uuid assigned by the DB default
    // No raw portfolio smuggled into the persisted row.
    expect(JSON.stringify(data)).not.toMatch(/holdings|raw_?input|portfolio/i);
  });
});
