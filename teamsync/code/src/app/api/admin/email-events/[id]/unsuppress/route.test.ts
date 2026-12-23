import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

let mockUser: { role: string; _id?: { toString: () => string } } = {
  role: 'host',
  _id: { toString: () => 'actor1' },
};

vi.mock('@/lib/auth', () => ({
  withAuth: (handler: (req: NextRequest, ctx: unknown, user: unknown) => Promise<Response>) => {
    return async (req: NextRequest, ctx: unknown) => handler(req, ctx, mockUser);
  },
}));

vi.mock('@/lib/db', () => ({ connectDB: vi.fn().mockResolvedValue(undefined) }));

const accountFindByIdSpy = vi.fn();
const accountFindOneSpy = vi.fn();
vi.mock('@/models/Account', () => ({
  default: {
    findById: (...args: unknown[]) => accountFindByIdSpy(...args),
    findOne: (...args: unknown[]) => accountFindOneSpy(...args),
  },
}));

const auditCreateSpy = vi.fn().mockResolvedValue({ _id: 'audit1' });
vi.mock('@/models/AuditLog', () => ({
  default: {
    create: (...args: unknown[]) => auditCreateSpy(...args),
  },
}));

import { POST } from './route';

function makeReq(id: string) {
  return new NextRequest(`http://localhost:3000/api/admin/email-events/${id}/unsuppress`, {
    method: 'POST',
  });
}

function makeAccount(overrides: Record<string, unknown> = {}) {
  const account: Record<string, unknown> = {
    _id: { toString: () => 'account1' },
    email: 'user@example.com',
    email_suppressed: true,
    save: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  return account;
}

describe('POST /api/admin/email-events/[id]/unsuppress', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { role: 'host', _id: { toString: () => 'actor1' } };
  });

  it("returns 403 when user.role !== 'host'", async () => {
    mockUser = { role: 'member' };
    const res = await POST(makeReq('user@example.com'), {
      params: Promise.resolve({ id: 'user@example.com' }),
    });
    expect(res.status).toBe(403);
  });

  it('returns 404 when account does not exist', async () => {
    accountFindOneSpy.mockResolvedValue(null);
    const res = await POST(makeReq('nobody@example.com'), {
      params: Promise.resolve({ id: 'nobody@example.com' }),
    });
    expect(res.status).toBe(404);
  });

  it('returns 409 when account is not currently suppressed', async () => {
    accountFindOneSpy.mockResolvedValue(makeAccount({ email_suppressed: false }));
    const res = await POST(makeReq('user@example.com'), {
      params: Promise.resolve({ id: 'user@example.com' }),
    });
    expect(res.status).toBe(409);
  });

  it('returns 200 + writes AuditLog action=email_unsuppressed on success', async () => {
    const account = makeAccount();
    accountFindOneSpy.mockResolvedValue(account);

    const res = await POST(makeReq('user@example.com'), {
      params: Promise.resolve({ id: 'user@example.com' }),
    });

    expect(res.status).toBe(200);
    expect(account.email_suppressed).toBe(false);
    // Only the changed flag is validated: older fields never block the save.
    expect(account.save).toHaveBeenCalledWith({ validateModifiedOnly: true });
    expect(auditCreateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'email_unsuppressed',
        account_id: account._id,
        actor_account_id: expect.anything(),
        success: true,
      }),
    );
  });

  it('looks up by email when id is not a valid ObjectId', async () => {
    accountFindOneSpy.mockResolvedValue(makeAccount());
    await POST(makeReq('user@example.com'), {
      params: Promise.resolve({ id: 'user@example.com' }),
    });
    expect(accountFindByIdSpy).not.toHaveBeenCalled();
    expect(accountFindOneSpy).toHaveBeenCalledWith({ email: 'user@example.com' });
  });

  it('looks up by findById when id is a valid ObjectId', async () => {
    accountFindByIdSpy.mockResolvedValue(makeAccount());
    const validOid = '507f1f77bcf86cd799439011';
    await POST(makeReq(validOid), { params: Promise.resolve({ id: validOid }) });
    expect(accountFindByIdSpy).toHaveBeenCalledWith(validOid);
  });
  it('answers 404 without a lookup for an id that is neither a 24-hex id nor an address of at most 254 characters', async () => {
    const long = `${'a'.repeat(255 - '@example.com'.length)}@example.com`;
    for (const id of ['abc', 'aaaaaaaaaaaa', 'not an email', 'two@@example.com', long, '507f1f77bcf86cd79943901']) {
      const res = await POST(makeReq(encodeURIComponent(id)), { params: Promise.resolve({ id }) });
      expect(res.status, id).toBe(404);
      expect(await res.json()).toEqual({ error: 'Account not found' });
    }
    expect(accountFindByIdSpy).not.toHaveBeenCalled();
    expect(accountFindOneSpy).not.toHaveBeenCalled();
  });

  it('looks up an address of exactly 254 characters', async () => {
    // 254 in all, with the longest local part an address may have (64, RFC 5321).
    const atLimit = `${'a'.repeat(64)}@${'x'.repeat(62)}.${'y'.repeat(62)}.${'z'.repeat(59)}.com`;
    expect(atLimit).toHaveLength(254);
    accountFindOneSpy.mockResolvedValue(null);
    await POST(makeReq(encodeURIComponent(atLimit)), { params: Promise.resolve({ id: atLimit }) });
    expect(accountFindOneSpy).toHaveBeenCalledWith({ email: atLimit });
  });
});
