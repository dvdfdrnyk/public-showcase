import { AuditService, type AuditEntry } from './audit.service';

// Prisma test double: only the audit.create surface is exercised. The double
// records every create() call so the spec can assert one-row-per-request and
// inspect the stored data shape (no secret / no raw portfolio).
function makePrismaDouble() {
  const calls: Array<{ data: Record<string, unknown> }> = [];
  return {
    audit: {
      create: jest.fn((arg: { data: Record<string, unknown> }) => {
        calls.push(arg);
        return Promise.resolve({ id: 'audit-' + calls.length, ...arg.data });
      }),
    },
    _calls: calls,
  };
}

const baseEntry: AuditEntry = {
  apiKeyId: 'key-123',
  endpoint: 'GET /v1/reports/:id',
  subjectRef: 'subj_opaque_abc',
  outcome: 'fetched',
  sourceIP: '203.0.113.7',
};

describe('AuditService (append-only, six fields, no secret/PII leakage) [Plan 05]', () => {
  it('record() writes exactly ONE audit row mapping the six fields', async () => {
    const prisma = makePrismaDouble();
    const svc = new AuditService(prisma as never);

    await svc.record(baseEntry);

    expect(prisma.audit.create).toHaveBeenCalledTimes(1);
    const data = prisma._calls[0].data;
    // The five caller-supplied fields map to the Prisma model fields (camelCase;
    // the snake_case @map is the DB column only). timestamp is schema-defaulted
    // (not passed by the service).
    expect(data).toMatchObject({
      apiKeyId: 'key-123',
      endpoint: 'GET /v1/reports/:id',
      subjectRef: 'subj_opaque_abc',
      outcome: 'fetched',
      sourceIp: '203.0.113.7',
    });
    // timestamp is NOT passed by the service — the schema defaults it.
    expect('timestamp' in data).toBe(false);
  });

  it('stores the apiKeyId, NEVER a raw key value or raw portfolio', async () => {
    const prisma = makePrismaDouble();
    const svc = new AuditService(prisma as never);

    await svc.record(baseEntry);
    const data = prisma._calls[0].data;
    const json = JSON.stringify(data);

    // No secret-key value field.
    expect('key' in data).toBe(false);
    expect('hash' in data).toBe(false);
    expect('secret' in data).toBe(false);
    expect(/sk_(sandbox|live)_/.test(json)).toBe(false);
    // No raw input portfolio.
    expect('portfolio' in data).toBe(false);
    expect('holdings' in data).toBe(false);
    expect('inputs' in data).toBe(false);
    expect('rawInput' in data).toBe(false);
    // Stores the apiKeyId (the identifier, not the secret).
    expect(data.apiKeyId).toBe('key-123');
  });

  it('writes one row per request (3 record() calls → 3 rows)', async () => {
    const prisma = makePrismaDouble();
    const svc = new AuditService(prisma as never);

    await svc.record({ ...baseEntry, subjectRef: 's1' });
    await svc.record({ ...baseEntry, subjectRef: 's2', outcome: 'denied' });
    await svc.record({ ...baseEntry, subjectRef: 's3' });

    expect(prisma.audit.create).toHaveBeenCalledTimes(3);
    expect(prisma._calls.map((c) => c.data.subjectRef)).toEqual(['s1', 's2', 's3']);
  });

  it('is append-only — exposes NO update/delete method', () => {
    const prisma = makePrismaDouble();
    const svc = new AuditService(prisma as never);

    // The public surface must not offer mutation/removal of audit rows.
    expect((svc as unknown as Record<string, unknown>).update).toBeUndefined();
    expect((svc as unknown as Record<string, unknown>).delete).toBeUndefined();
    expect((svc as unknown as Record<string, unknown>).remove).toBeUndefined();
  });
});
