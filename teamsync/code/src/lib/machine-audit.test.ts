import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { NextRequest, NextResponse } from 'next/server';

let mongod: MongoMemoryServer;
let Account: any;
let RequestLog: any;
let ownerId: string;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();

  const { connectDB } = await import('@/lib/db');
  await connectDB();

  Account = (await import('@/models/Account')).default;
  RequestLog = (await import('@/models/RequestLog')).default;

  const owner = await Account.create({
    name: 'Owner',
    email: 'machine-audit-owner@example.com',
    status: 'active',
    tag_color: '#3B82F6',
  });
  ownerId = owner._id.toString();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
  delete process.env.MONGODB_URI;
});

describe('logMachineCall', () => {
  it('never stores a route longer than TEXT.logRoute', async () => {
    const { logMachineCall } = await import('@/lib/machine-audit');
    const { TEXT } = await import('@/lib/limits');
    const req = new NextRequest(`http://localhost/api/machine/projects/${'x'.repeat(16_000)}`, { method: 'GET' });
    await logMachineCall({
      req,
      credential: { _id: 'cred-long-route' },
      caller: { _id: ownerId },
      response: NextResponse.json({ error: 'Not found' }, { status: 404 }),
      startedAt: Date.now(),
    });
    const row = await RequestLog.findOne({ acting_credential_id: 'cred-long-route' }).lean();
    expect(row.route).toHaveLength(TEXT.logRoute);
    expect(row.route.startsWith('/api/machine/projects/xxx')).toBe(true);
    expect(row.source_ip).toBeUndefined();
  });

  it('writes a machine RequestLog row with the machine-fidelity fields (§5.4 #8, SR-12)', async () => {
    const { logMachineCall } = await import('@/lib/machine-audit');
    const req = new NextRequest('http://localhost/api/machine/accounts', {
      method: 'GET',
      headers: { 'x-forwarded-for': '203.0.113.7, 10.0.0.1' },
    });
    const response = NextResponse.json({ ok: true }, { status: 200 });

    await logMachineCall({
      req,
      credential: { _id: 'cred-fidelity-test' },
      caller: { _id: ownerId },
      response,
      startedAt: Date.now() - 42,
    });

    const rows = await RequestLog.find({ acting_credential_id: 'cred-fidelity-test' }).lean();
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.auth_method).toBe('machine');
    expect(row.acting_credential_id).toBe('cred-fidelity-test');
    expect(String(row.on_behalf_of)).toBe(ownerId);
    expect(row.source_ip).toBe('203.0.113.7');
    expect(row.route).toBe('/api/machine/accounts');
    expect(row.method).toBe('GET');
  });

  it('a human-style row (auth_method absent) is distinguishable from a machine row by query', async () => {
    await RequestLog.create({
      account_id: ownerId,
      route: '/api/accounts',
      method: 'GET',
      timestamp: new Date(),
      duration_ms: 5,
    });

    const humanRows = await RequestLog.find({ auth_method: { $exists: false } }).lean();
    expect(humanRows.length).toBeGreaterThan(0);
    for (const row of humanRows) {
      expect(row.auth_method).toBeUndefined();
    }

    const machineRows = await RequestLog.find({ auth_method: 'machine' }).lean();
    expect(machineRows.length).toBeGreaterThan(0);
    for (const row of machineRows) {
      expect(row.auth_method).toBe('machine');
    }
  });

  it('surfaces a structured dual_write_failed record and does NOT throw when the write fails (SR-12 no-silent-discard)', async () => {
    const { logMachineCall } = await import('@/lib/machine-audit');
    const RequestLogModel = (await import('@/models/RequestLog')).default;
    const createSpy = vi
      .spyOn(RequestLogModel, 'create')
      .mockRejectedValueOnce(new Error('induced write failure'));
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    const req = new NextRequest('http://localhost/api/machine/accounts', { method: 'GET' });
    const response = NextResponse.json({ ok: true }, { status: 200 });

    await expect(
      logMachineCall({
        req,
        credential: { _id: 'cred-induced-failure' },
        caller: { _id: ownerId },
        response,
        startedAt: Date.now(),
      }),
    ).resolves.toBeUndefined();

    expect(logSpy).toHaveBeenCalled();
    const loggedLine = logSpy.mock.calls
      .map((args) => args[0])
      .find((arg) => typeof arg === 'string' && arg.includes('dual_write_failed'));
    expect(loggedLine).toBeDefined();
    const parsed = JSON.parse(loggedLine as string);
    expect(parsed.dual_write_failed).toBe(true);
    expect(parsed.acting_credential_id).toBe('cred-induced-failure');

    createSpy.mockRestore();
    logSpy.mockRestore();
  });
});

describe('clientIpFromRequest', () => {
  it('returns the first hop of x-forwarded-for', async () => {
    const { clientIpFromRequest } = await import('@/lib/machine-audit');
    const req = new NextRequest('http://localhost/api/machine/accounts', {
      method: 'GET',
      headers: { 'x-forwarded-for': '198.51.100.5, 10.0.0.2, 10.0.0.3' },
    });
    expect(clientIpFromRequest(req)).toBe('198.51.100.5');
  });

  it('returns undefined when the header is absent', async () => {
    const { clientIpFromRequest } = await import('@/lib/machine-audit');
    const req = new NextRequest('http://localhost/api/machine/accounts', { method: 'GET' });
    expect(clientIpFromRequest(req)).toBeUndefined();
  });

  it('keeps only a real address, at most 45 characters: anything else in the header is never stored', async () => {
    const { clientIpFromRequest } = await import('@/lib/machine-audit');
    const ip = (xff: string) =>
      clientIpFromRequest(new NextRequest('http://localhost/api/machine/accounts', { headers: { 'x-forwarded-for': xff } }));
    expect(ip('203.0.113.9:51234, 10.0.0.1')).toBe('203.0.113.9');
    expect(ip('[2001:db8::1]:443')).toBe('2001:db8::1');
    const longest = 'ffff:ffff:ffff:ffff:ffff:ffff:255.255.255.255';
    expect(longest).toHaveLength(45);
    expect(ip(longest)).toBe(longest);
    for (const junk of ['not-an-ip', `${'9'.repeat(5_000)}`, '<script>', '203.0.113.300', ' , ']) {
      expect(ip(junk), junk.slice(0, 20)).toBeUndefined();
    }
  });

  it('behind TRUST_PROXY trusted proxies, takes the entry the nearest one added, which the caller cannot choose', async () => {
    const { clientIpFromRequest } = await import('@/lib/machine-audit');
    process.env.TRUST_PROXY = '1';
    try {
      const req = new NextRequest('http://localhost/api/machine/accounts', {
        headers: { 'x-forwarded-for': '198.51.100.66, 192.0.2.44' },
      });
      expect(clientIpFromRequest(req)).toBe('192.0.2.44');
    } finally {
      delete process.env.TRUST_PROXY;
    }
  });
});
