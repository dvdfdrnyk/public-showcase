import { HttpStatus, ValidationPipe } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Offer-comparison e2e (Plan 10-14, Task 2 — req 12; the fifth selling state).
 *
 * Runs against the live SUS DB on :5434 (explicit ephemeral SUS_DATABASE_URL —
 * project memory: NEVER unset / :5432 / :5433). Proves end-to-end:
 *   - GET /deals/:id/offers returns all logged offers for a deal, org-scoped
 *   - the three multi_offer fixture offers (45000/1.32/8/daily, 50000/1.28/10/weekly,
 *     40000/1.35/6/daily) appear side by side with the four fields
 *   - the comparison identifies the best offer DETERMINISTICALLY (lowest factor rate; ties ->
 *     lower total payback = amount * factorRate -> shorter term -> smaller id)
 *   - bestOfferId is STABLE across repeated calls
 *   - a declined response is EXCLUDED from the comparison (only offers compared)
 *   - a cross-org offers read -> 403
 *
 * BEST-OFFER RULE (owner-CONFIRMED v1, review closed 2026-06-12): LOWEST FACTOR RATE wins —
 * the headline MCA cost-per-dollar.
 *   1.32 (Fallowmere) | 1.28 (Basalt Cove) | 1.35 (Beacon)  -> the 50000/1.28 offer
 *   (Basalt Cove) wins. The response also carries bestOfferCriterion = 'lowest_factor_rate'
 *   (drives the screen-9 highlight label). Per-org customizable weighting -> Phase 11.
 * This matches the Python multi_offer fixture's `best_offer_lender: "Basalt Cove Funding"`.
 *
 * CLEANUP: every row this suite seeds (offers, deals, lenders, audit) for the two seed orgs is
 * deleted in afterAll so the shared :5434 DB leaks ZERO rows.
 */
const SEED_ORG_IDS = ['org_aaaa1111', 'org_bbbb2222'];

interface OfferView {
  id: string;
  lenderId: string;
  lenderName: string;
  amount: number;
  factorRate: number;
  termMonths: number;
  cadence: string;
  stipulations: string[];
}

describe('offer comparison — multi-offer side by side (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let seed: {
    orgA: { orgId: string; dealId: string; rep: { email: string; password: string }; admin: { email: string; password: string } };
    orgB: { orgId: string; dealId: string; rep: { email: string; password: string }; admin: { email: string; password: string } };
  };

  async function login(email: string, password: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    return res.body.token as string;
  }

  async function createLender(adminToken: string, name: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/lenders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name })
      .expect(201);
    return res.body.id as string;
  }

  async function logOffer(
    token: string,
    dealId: string,
    lenderId: string,
    o: { amount: number; factorRate: number; termMonths: number; paymentCadence: string },
  ): Promise<void> {
    await request(app.getHttpServer())
      .post(`/deals/${dealId}/responses`)
      .set('Authorization', `Bearer ${token}`)
      .send({ lenderId, responseType: 'offer', ...o })
      .expect(201);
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
    prisma = app.get(PrismaService);

    const res = await request(app.getHttpServer()).post('/dev/seed-two-orgs').expect(201);
    seed = res.body;
  });

  afterAll(async () => {
    await prisma.offer.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.auditEvent.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.lender.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await prisma.deal.deleteMany({ where: { orgId: { in: SEED_ORG_IDS } } });
    await app?.close();
  });

  it('GET /deals/:id/offers renders the three fixture offers side by side with amount/factor/term/cadence', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    const fallowmere = await createLender(adminA, 'Fallowmere Capital Partners');
    const basalt = await createLender(adminA, 'Basalt Cove Funding');
    const beacon = await createLender(adminA, 'Beacon Mercantile Group');

    await logOffer(repA, seed.orgA.dealId, fallowmere, { amount: 45000, factorRate: 1.32, termMonths: 8, paymentCadence: 'daily' });
    await logOffer(repA, seed.orgA.dealId, basalt, { amount: 50000, factorRate: 1.28, termMonths: 10, paymentCadence: 'weekly' });
    await logOffer(repA, seed.orgA.dealId, beacon, { amount: 40000, factorRate: 1.35, termMonths: 6, paymentCadence: 'daily' });

    const res = await request(app.getHttpServer())
      .get(`/deals/${seed.orgA.dealId}/offers`)
      .set('Authorization', `Bearer ${repA}`)
      .expect(200);

    const body = res.body as {
      dealId: string;
      offers: OfferView[];
      timeline: { event: string; at: string }[];
      bestOfferId: string;
      bestOfferCriterion: string;
    };
    expect(body.dealId).toBe(seed.orgA.dealId);
    expect(Array.isArray(body.timeline)).toBe(true);
    expect(body.offers).toHaveLength(3);
    // every offer carries the four comparison columns + the resolved lender name (FE Offer shape).
    for (const offer of body.offers) {
      expect(typeof offer.id).toBe('string');
      expect(typeof offer.lenderId).toBe('string');
      expect(offer.lenderId.length).toBeGreaterThan(0);
      expect(typeof offer.lenderName).toBe('string');
      expect(typeof Number(offer.amount)).toBe('number');
      expect(typeof Number(offer.factorRate)).toBe('number');
      expect(typeof offer.termMonths).toBe('number');
      expect(['daily', 'weekly']).toContain(offer.cadence);
      // The lender's stipulations (required package contents) ride on each offer (empty when the
      // lender has none on file), so Submissions can show them per lender and Closing collects them.
      expect(Array.isArray(offer.stipulations)).toBe(true);
    }
    // the three fixture amounts are all present side by side.
    const amounts = body.offers.map((o) => Number(o.amount)).sort((a, b) => a - b);
    expect(amounts).toEqual([40000, 45000, 50000]);

    // the best offer is the LOWEST factor rate (owner v1 rule): 1.28 (Basalt Cove) beats
    // 1.32 (Fallowmere) and 1.35 (Beacon).
    const basaltOffer = body.offers.find((o) => o.lenderName === 'Basalt Cove Funding')!;
    expect(body.bestOfferId).toBe(basaltOffer.id);
    // the highlight carries its machine-readable criterion (drives the screen-9 label).
    expect(body.bestOfferCriterion).toBe('lowest_factor_rate');
  });

  it('bestOfferId is deterministic + consistent across two calls', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const first = await request(app.getHttpServer())
      .get(`/deals/${seed.orgA.dealId}/offers`)
      .set('Authorization', `Bearer ${repA}`)
      .expect(200);
    const second = await request(app.getHttpServer())
      .get(`/deals/${seed.orgA.dealId}/offers`)
      .set('Authorization', `Bearer ${repA}`)
      .expect(200);
    expect(first.body.bestOfferId).toBe(second.body.bestOfferId);
    expect(first.body.bestOfferId).toBeTruthy();
  });

  it('a declined response is excluded from the offer comparison (only offers compared)', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    const adminA = await login(seed.orgA.admin.email, seed.orgA.admin.password);
    // fresh deal to isolate this assertion.
    const dealRes = await request(app.getHttpServer())
      .post('/deals')
      .set('Authorization', `Bearer ${repA}`)
      .send({
        merchantName: 'Compare Owner',
        legalName: `Compare Co ${Date.now()}-${Math.random()}`,
        ein: '44-5556666',
        naics: '722511',
        state: 'NY',
        timeInBusinessMonths: 24,
        entityType: 'LLC',
      })
      .expect(201);
    const dealId = dealRes.body.id as string;
    const offerLender = await createLender(adminA, 'Compare Offer LLC');
    const declineLender = await createLender(adminA, 'Compare Decline LLC');

    await logOffer(repA, dealId, offerLender, { amount: 30000, factorRate: 1.4, termMonths: 6, paymentCadence: 'daily' });
    // a declined response on the same deal — must NOT appear in the comparison.
    await request(app.getHttpServer())
      .post(`/deals/${dealId}/responses`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ lenderId: declineLender, responseType: 'declined', declineReason: 'Not a fit' })
      .expect(201);
    // an approved-without-offer response — also excluded (no offer terms to compare).
    await request(app.getHttpServer())
      .post(`/deals/${dealId}/responses`)
      .set('Authorization', `Bearer ${repA}`)
      .send({ lenderId: declineLender, responseType: 'approved' })
      .expect(201);

    const res = await request(app.getHttpServer())
      .get(`/deals/${dealId}/offers`)
      .set('Authorization', `Bearer ${repA}`)
      .expect(200);
    const body = res.body as { offers: OfferView[]; bestOfferId: string | null };
    expect(body.offers).toHaveLength(1);
    expect(body.offers[0].lenderName).toBe('Compare Offer LLC');
    expect(body.bestOfferId).toBe(body.offers[0].id);
  });

  it('a cross-org offers read -> 403', async () => {
    const repA = await login(seed.orgA.rep.email, seed.orgA.rep.password);
    await request(app.getHttpServer())
      .get(`/deals/${seed.orgB.dealId}/offers`)
      .set('Authorization', `Bearer ${repA}`)
      .expect(403);
  });
});
