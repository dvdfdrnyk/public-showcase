// openapi.spec.ts — Req 13/4 (D-25): the versioned OpenAPI 3 document validates,
// documents every PUBLIC /v1 endpoint, and carries the three FIELD_TIERS-generated
// tier schemas (the Req-4 single-source-of-truth property extended to the docs).
//
// DB-free: the document is built from the controller route METADATA via
// SwaggerModule.createDocument — no provider is instantiated and no DB/queue is
// touched (PrismaService.onModuleInit / pg-boss start never run because the app is
// never `init()`-ed). The structural assertions below are the lightweight OpenAPI 3
// validation (`openapi` 3.x + `paths` + `components.schemas`), which is sufficient
// for the Req-13 "OpenAPI validates + documents every public endpoint" acceptance.

import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { OpenAPIObject } from '@nestjs/swagger';
import { AppModule } from '../src/app.module';
import {
  buildOpenApiDocument,
  API_KEY_SECURITY_SCHEME,
} from '../src/docs/openapi.bootstrap';
import { FIELD_TIERS, TIER_ORDER, type Tier } from '../src/underwrite/field-tiers';

describe('OpenAPI 3 spec [Plan 11 — Req 13/4, D-25]', () => {
  let app: INestApplication;
  let document: OpenAPIObject;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    // createNestApplication() WITHOUT init() — populates the module container so the
    // route scanner can read controller metadata, but never instantiates providers
    // (so PrismaService.$connect / pg-boss.start are not called). The document is a
    // pure read of the decorator metadata.
    app = moduleRef.createNestApplication();
    document = buildOpenApiDocument(app);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('is a valid OpenAPI 3 document (openapi 3.x + paths + components)', () => {
    expect(document.openapi).toMatch(/^3\./);
    expect(document.info?.title).toBe('Standard Risk Underwriting API');
    expect(document.info?.version).toBe('v1');
    expect(document.paths).toBeDefined();
    expect(typeof document.paths).toBe('object');
    expect(document.components).toBeDefined();
  });

  it('documents every public /v1 endpoint', () => {
    const paths = Object.keys(document.paths);
    // The product surface: Mode A (sync), Mode B (plaid-link), Mode C (delegated),
    // bulk enqueue, job poll, report fetch. Nest emits parameterized paths as {id}.
    const expected = [
      ['post', '/v1/underwrite'],
      ['post', '/v1/underwrite/plaid-link'],
      ['post', '/v1/underwrite/delegated'],
      ['post', '/v1/underwrite/bulk'],
      ['get', '/v1/jobs/{id}'],
      ['get', '/v1/reports/{id}'],
    ] as const;

    for (const [method, path] of expected) {
      const item = document.paths[path];
      expect(item).toBeDefined();
      expect((item as Record<string, unknown>)[method]).toBeDefined();
    }

    // Every documented path is under /v1 (versioned surface, D-25).
    for (const p of paths) {
      expect(p.startsWith('/v1/')).toBe(true);
    }
  });

  it('excludes internal/infra surface from the public spec (T-09-42)', () => {
    const paths = Object.keys(document.paths);
    // dev seed/reset, the Plaid webhook receiver, and the dashboard key-lifecycle
    // routes are excluded (@ApiExcludeController) — they are not the product surface.
    expect(paths.some((p) => p.startsWith('/dev'))).toBe(false);
    expect(paths.some((p) => p.includes('/plaid/webhook'))).toBe(false);
    expect(paths.some((p) => p.startsWith('/v1/keys'))).toBe(false);
  });

  it('documents a Bearer ApiKey security scheme (header-only, never a URL — D-25)', () => {
    const schemes = document.components?.securitySchemes ?? {};
    const scheme = schemes[API_KEY_SECURITY_SCHEME] as
      | { type?: string; scheme?: string; in?: string }
      | undefined;
    expect(scheme).toBeDefined();
    expect(scheme?.type).toBe('http');
    expect(scheme?.scheme).toBe('bearer');
    // The scheme MUST NOT advertise a query/url location for the key.
    expect(scheme?.in).not.toBe('query');
  });

  describe('FIELD_TIERS-generated tier schemas (Req 4 SoT extends to docs, T-09-44)', () => {
    const tiers: Tier[] = ['base', 'standard', 'full'];

    it('injects the three UnderwriteReport_<tier> schemas into components.schemas', () => {
      const schemas = document.components?.schemas ?? {};
      for (const tier of tiers) {
        expect(schemas[`UnderwriteReport_${tier}`]).toBeDefined();
      }
    });

    it('each tier schema carries exactly the FIELD_TIERS-derived properties for its tier', () => {
      const schemas = document.components?.schemas ?? {};
      for (const tier of tiers) {
        const schema = schemas[`UnderwriteReport_${tier}`] as {
          properties?: Record<string, unknown>;
        };
        const props = Object.keys(schema.properties ?? {});

        // The envelope is always present (never tier-gated).
        for (const env of ['report_id', 'subject_ref', 'env', 'schema_version']) {
          expect(props).toContain(env);
        }

        // The cumulative/inclusive tier ladder: a field appears iff its minTier is
        // at or below this tier — derived from the SAME map the serializer iterates.
        const allowed = TIER_ORDER.slice(0, TIER_ORDER.indexOf(tier) + 1);
        for (const [field, meta] of Object.entries(FIELD_TIERS)) {
          if (allowed.includes(meta.minTier)) {
            expect(props).toContain(field);
          } else {
            expect(props).not.toContain(field);
          }
        }
      }
    });

    it('reason_codes is gated to the full tier only (D-29 / ECOA)', () => {
      const schemas = document.components?.schemas ?? {};
      const base = schemas['UnderwriteReport_base'] as { properties?: Record<string, unknown> };
      const full = schemas['UnderwriteReport_full'] as { properties?: Record<string, unknown> };
      expect(Object.keys(base.properties ?? {})).not.toContain('reason_codes');
      expect(Object.keys(full.properties ?? {})).toContain('reason_codes');
    });
  });

  it('the underwrite Mode-A response references the generated tier schemas via oneOf', () => {
    const op = (document.paths['/v1/underwrite'] as Record<string, any>)?.post;
    const schema = op?.responses?.['200']?.content?.['application/json']?.schema;
    expect(schema?.oneOf).toBeDefined();
    const refs = (schema.oneOf as Array<{ $ref?: string }>).map((s) => s.$ref);
    expect(refs).toEqual(
      expect.arrayContaining([
        '#/components/schemas/UnderwriteReport_base',
        '#/components/schemas/UnderwriteReport_standard',
        '#/components/schemas/UnderwriteReport_full',
      ]),
    );
  });
});
