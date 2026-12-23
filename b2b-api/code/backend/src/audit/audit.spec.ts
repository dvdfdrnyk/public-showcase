// Wave-0 RED anchor (Req 9, T-09-18/19) turned GREEN by Plan 05.
// The exhaustive assertions live in audit.service.spec.ts; this anchor proves
// the two headline guarantees against the implemented AuditService directly so
// the 09-VALIDATION.md test-map path stays intact.
import { AuditService } from './audit.service';

function makePrismaDouble() {
  const calls: Array<{ data: Record<string, unknown> }> = [];
  return {
    audit: { create: jest.fn((arg: { data: Record<string, unknown> }) => { calls.push(arg); return Promise.resolve({}); }) },
    _calls: calls,
  };
}

describe('append-only audit log [Plan 05]', () => {
  it('one audit row per request; six fields; no secret/PII', async () => {
    const prisma = makePrismaDouble();
    const svc = new AuditService(prisma as never);

    await svc.record({ apiKeyId: 'k1', endpoint: 'GET /v1/reports/:id', subjectRef: 'subj_x', outcome: 'fetched', sourceIP: '198.51.100.4' });

    expect(prisma.audit.create).toHaveBeenCalledTimes(1);
    const data = prisma._calls[0].data;
    expect(Object.keys(data).sort()).toEqual(['apiKeyId', 'endpoint', 'outcome', 'sourceIp', 'subjectRef']);
    expect(JSON.stringify(data)).not.toMatch(/sk_(sandbox|live)_|hash|portfolio|holdings/);
  });

  it('append-only (no update/delete path)', () => {
    const svc = new AuditService(makePrismaDouble() as never);
    expect((svc as unknown as Record<string, unknown>).update).toBeUndefined();
    expect((svc as unknown as Record<string, unknown>).delete).toBeUndefined();
  });
});
