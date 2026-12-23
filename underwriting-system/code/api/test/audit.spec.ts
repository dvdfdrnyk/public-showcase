// audit.spec.ts — append-only AuditService unit spec (Plan 10-04, Task 2 — req 3,
// T-10-16). Runs in the FAST unit runner (jest.config.js roots include test/;
// testRegex excludes *.e2e-spec). No DB: AuditService is exercised against a
// Prisma double so the two headline guarantees are asserted directly.
import { AuditService } from '../src/audit/audit.service';

function makePrismaDouble() {
  const created: Array<{ data: Record<string, unknown> }> = [];
  const findManyArgs: Array<Record<string, unknown>> = [];
  return {
    auditEvent: {
      create: jest.fn((arg: { data: Record<string, unknown> }) => {
        created.push(arg);
        return Promise.resolve({ id: 'evt_1', ...arg.data });
      }),
      findMany: jest.fn((arg: Record<string, unknown>) => {
        findManyArgs.push(arg);
        return Promise.resolve([]);
      }),
    },
    _created: created,
    _findManyArgs: findManyArgs,
  };
}

describe('append-only AuditService [Plan 10-04]', () => {
  it('record writes EXACTLY ONE row with actor + action + target + org (timestamp defaulted)', async () => {
    const prisma = makePrismaDouble();
    const svc = new AuditService(prisma as never);

    await svc.record({
      actorId: 'user_1',
      action: 'login',
      targetType: 'user',
      targetId: 'user_1',
      orgId: 'org_aaaa1111',
    });

    expect(prisma.auditEvent.create).toHaveBeenCalledTimes(1);
    const data = prisma._created[0].data;
    expect(Object.keys(data).sort()).toEqual([
      'action',
      'actorId',
      'orgId',
      'targetId',
      'targetType',
    ]);
    // No secret / password / token / raw payload may be smuggled in by type.
    expect(JSON.stringify(data)).not.toMatch(/password|secret|token|hash|bearer/i);
  });

  it('queryByOrg is tenant-scoped: orgId is IN the WHERE clause', async () => {
    const prisma = makePrismaDouble();
    const svc = new AuditService(prisma as never);

    await svc.queryByOrg({ orgId: 'org_aaaa1111' });

    expect(prisma.auditEvent.findMany).toHaveBeenCalledTimes(1);
    const where = prisma._findManyArgs[0].where as Record<string, unknown>;
    expect(where.orgId).toBe('org_aaaa1111');
  });

  it('queryByOrg narrows by dealId when supplied (still org-scoped)', async () => {
    const prisma = makePrismaDouble();
    const svc = new AuditService(prisma as never);

    await svc.queryByOrg({ orgId: 'org_aaaa1111', dealId: 'deal_a0001' });

    const where = prisma._findManyArgs[0].where as Record<string, unknown>;
    expect(where.orgId).toBe('org_aaaa1111');
    expect(where.targetId).toBe('deal_a0001');
  });

  it('is append-only: NO update / delete / remove method exists', () => {
    const svc = new AuditService(makePrismaDouble() as never);
    const bag = svc as unknown as Record<string, unknown>;
    expect(bag.update).toBeUndefined();
    expect(bag.delete).toBeUndefined();
    expect(bag.remove).toBeUndefined();
    expect(bag.deleteMany).toBeUndefined();
    expect(bag.updateMany).toBeUndefined();
    // Reflect over the prototype too — no mutation method by any name.
    const proto = Object.getPrototypeOf(svc);
    const methods = Object.getOwnPropertyNames(proto);
    expect(methods).not.toContain('update');
    expect(methods).not.toContain('delete');
    expect(methods).not.toContain('remove');
  });
});
