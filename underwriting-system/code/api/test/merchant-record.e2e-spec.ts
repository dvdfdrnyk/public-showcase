import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';

/**
 * Merchant-record read + edit e2e (the Merchant Profile editing feature).
 *
 * Proves GET /deals/:id/record + PATCH /deals/:id against the live SUS DB on :5434 (explicit
 * ephemeral SUS_DATABASE_URL — project memory: NEVER unset / :5432 / :5433):
 *   - GET  /deals/:id/record returns the editable record shape (business + owners); a deal with no
 *     edits yet carries the scalar identity + an empty owners array; sensitive owner fields are
 *     always present but EMPTY (never stored — Phase 11 PII).
 *   - PATCH /deals/:id updates scalar columns + the record_details JSON (business extras + owners)
 *     and round-trips on a subsequent GET.
 *   - PATCH owners carrying ssn / dateOfBirth / homeAddress -> those are STRIPPED (whitelist) and
 *     never persisted; GET returns them empty.
 *   - partial PATCH merges (business-only save does not wipe owners, and vice-versa).
 *   - a malformed email / EIN / state -> 422 (the global ValidationPipe), never 500.
 *   - both routes are org-scoped: another org's deal -> 403 (D-19).
 */
describe('merchant record read + edit (e2e)', () => {
  let app: INestApplication;
  let seed: {
    orgA: { orgId: string; dealId: string; rep: { email: string; password: string } };
    orgB: { orgId: string; dealId: string; rep: { email: string; password: string } };
  };

  async function login(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  }

  const validDeal = {
    merchantName: 'Jane Merchant',
    ownershipPct: 100,
    legalName: 'Acme Provisions LLC',
    dba: 'Acme Cafe',
    ein: '12-3456789',
    naics: '722511',
    state: 'NY',
    timeInBusinessMonths: 36,
    entityType: 'LLC',
  };

  /** Create a fresh deal as the given token's org; return its id. */
  async function createDeal(token: string, overrides: Record<string, unknown> = {}): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/deals')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...validDeal, ...overrides })
      .expect(201);
    return res.body.id as string;
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication({ bufferLogs: false });
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      }),
    );
    await app.init();

    const res = await request(app.getHttpServer())
      .post('/dev/seed-two-orgs')
      .expect(201);
    seed = res.body;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('GET /deals/:id/record returns the editable record shape (business identity + the intake primary owner back-filled)', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const id = await createDeal(token);

    const res = await request(app.getHttpServer())
      .get(`/deals/${id}/record`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body.dealId).toBe(id);
    expect(res.body.business).toEqual(
      expect.objectContaining({
        legalName: 'Acme Provisions LLC',
        dba: 'Acme Cafe',
        ein: '12-3456789',
        naics: '722511',
        state: 'NY',
        timeInBusinessMonths: 36,
        entityType: 'LLC',
        // extras have no value yet -> empty strings, never undefined
        industryName: '',
        businessStartDate: '',
        businessAddress: '',
        requestedAmount: '',
        useOfFunds: '',
      }),
    );
    // No owners saved yet -> the primary owner is back-filled from the intake merchantInfo
    // (merchantName 'Jane Merchant' + ownershipPct 100), with the sensitive fields empty.
    expect(Array.isArray(res.body.owners)).toBe(true);
    expect(res.body.owners).toHaveLength(1);
    expect(res.body.owners[0]).toEqual(
      expect.objectContaining({
        firstName: 'Jane',
        lastName: 'Merchant',
        ownershipPct: 100,
        email: '',
        phone: '',
        ssn: '',
        dateOfBirth: '',
        homeAddress: '',
      }),
    );
  });

  it('GET /deals/:id/record back-fills nothing extra once owners are explicitly saved (saved value wins, even empty)', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const id = await createDeal(token);

    // Explicitly save an empty owners set (e.g. the broker removed the back-filled owner and saved).
    await request(app.getHttpServer())
      .patch(`/deals/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ owners: [] })
      .expect(200);

    const res = await request(app.getHttpServer())
      .get(`/deals/${id}/record`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    // The saved empty array is respected — the intake owner is NOT re-injected.
    expect(res.body.owners).toHaveLength(0);
  });

  it('POST /deals persists the owners supplied at intake (no back-fill needed) (#2)', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const id = await createDeal(token, {
      owners: [
        { firstName: 'Ada', lastName: 'Vance', email: 'ada@acme.test', phone: '(212) 555-9000', ownershipPct: 75 },
        { firstName: 'Ben', lastName: 'Cole', email: 'ben@acme.test', phone: '(212) 555-9001', ownershipPct: 25 },
      ],
    });

    const res = await request(app.getHttpServer())
      .get(`/deals/${id}/record`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    // The intake owners are stored verbatim (not the merchantInfo-synthesized single owner).
    expect(res.body.owners).toEqual([
      expect.objectContaining({ firstName: 'Ada', lastName: 'Vance', email: 'ada@acme.test', ownershipPct: 75, ssn: '', dateOfBirth: '', homeAddress: '' }),
      expect.objectContaining({ firstName: 'Ben', lastName: 'Cole', email: 'ben@acme.test', ownershipPct: 25 }),
    ]);
  });

  it('POST /deals strips sensitive owner fields supplied at intake (Phase 11 PII)', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const id = await createDeal(token, {
      owners: [{ firstName: 'Ada', ownershipPct: 100, ssn: '999-99-9999', dateOfBirth: '01/01/1990', homeAddress: '9 Secret Rd' }],
    });

    const res = await request(app.getHttpServer())
      .get(`/deals/${id}/record`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body.owners[0].firstName).toBe('Ada');
    expect(res.body.owners[0].ssn).toBe('');
    expect(res.body.owners[0].dateOfBirth).toBe('');
    expect(res.body.owners[0].homeAddress).toBe('');
  });

  it('PATCH /deals/:id updates business + owners and round-trips on GET', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const id = await createDeal(token);

    const patched = await request(app.getHttpServer())
      .patch(`/deals/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        legalName: 'Acme Provisions Renamed LLC',
        dba: 'Acme Bistro',
        business: {
          industryName: 'Restaurants (Full-Service, Limited-Service)',
          businessAddress: '500 Market Street',
          requestedAmount: '$75,000.00',
          useOfFunds: 'Kitchen expansion',
        },
        owners: [
          { firstName: 'Jane', lastName: 'Doe', email: 'jane@acme.test', phone: '(212) 555-1212', ownershipPct: 60 },
          { firstName: 'John', lastName: 'Roe', email: 'john@acme.test', phone: '(212) 555-3434', ownershipPct: 40 },
        ],
      })
      .expect(200);

    // the PATCH response is the fresh record
    expect(patched.body.business.legalName).toBe('Acme Provisions Renamed LLC');
    expect(patched.body.owners).toHaveLength(2);

    const res = await request(app.getHttpServer())
      .get(`/deals/${id}/record`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body.business).toEqual(
      expect.objectContaining({
        legalName: 'Acme Provisions Renamed LLC',
        dba: 'Acme Bistro',
        industryName: 'Restaurants (Full-Service, Limited-Service)',
        businessAddress: '500 Market Street',
        requestedAmount: '$75,000.00',
        useOfFunds: 'Kitchen expansion',
      }),
    );
    expect(res.body.owners).toEqual([
      expect.objectContaining({ firstName: 'Jane', lastName: 'Doe', email: 'jane@acme.test', ownershipPct: 60 }),
      expect.objectContaining({ firstName: 'John', lastName: 'Roe', email: 'john@acme.test', ownershipPct: 40 }),
    ]);
  });

  it('PATCH strips sensitive owner fields (ssn/dob/home address) — never persisted (Phase 11 PII)', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const id = await createDeal(token);

    await request(app.getHttpServer())
      .patch(`/deals/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        owners: [
          {
            firstName: 'Jane',
            ownershipPct: 100,
            ssn: '123-45-6789',
            dateOfBirth: '01/01/1980',
            homeAddress: '1 Private Lane',
          },
        ],
      })
      .expect(200);

    const res = await request(app.getHttpServer())
      .get(`/deals/${id}/record`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const owner = res.body.owners[0];
    expect(owner.firstName).toBe('Jane');
    // the contract surfaces the keys, but they are EMPTY — the sensitive values were never stored
    expect(owner.ssn).toBe('');
    expect(owner.dateOfBirth).toBe('');
    expect(owner.homeAddress).toBe('');
  });

  it('partial PATCH merges — a business-only save does not wipe owners, and vice-versa', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const id = await createDeal(token);

    // 1) save owners
    await request(app.getHttpServer())
      .patch(`/deals/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ owners: [{ firstName: 'Solo', ownershipPct: 100 }] })
      .expect(200);

    // 2) save business extras only (no owners key)
    await request(app.getHttpServer())
      .patch(`/deals/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ business: { useOfFunds: 'Working capital' } })
      .expect(200);

    const res = await request(app.getHttpServer())
      .get(`/deals/${id}/record`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body.owners).toHaveLength(1);
    expect(res.body.owners[0].firstName).toBe('Solo');
    expect(res.body.business.useOfFunds).toBe('Working capital');
  });

  it('PATCH with a malformed owner email -> 422 (not 500)', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const id = await createDeal(token);
    await request(app.getHttpServer())
      .patch(`/deals/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ owners: [{ firstName: 'Bad', email: 'not-an-email' }] })
      .expect(422);
  });

  it('PATCH with a malformed EIN -> 422', async () => {
    const token = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const id = await createDeal(token);
    await request(app.getHttpServer())
      .patch(`/deals/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ein: 'nope' })
      .expect(422);
  });

  it('GET /deals/:id/record for another org deal -> 403 (D-19)', async () => {
    const tokenA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .get(`/deals/${seed.orgB.dealId}/record`)
      .set('Authorization', `Bearer ${tokenA}`)
      .expect(403);
  });

  it('PATCH /deals/:id for another org deal -> 403 (D-19)', async () => {
    const tokenA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .patch(`/deals/${seed.orgB.dealId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ legalName: 'Cross-tenant write attempt' })
      .expect(403);
  });
});
