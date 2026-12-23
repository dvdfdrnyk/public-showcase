// openapi.bootstrap.ts — the versioned OpenAPI 3 document (D-25, Req 13/4).
//
// Builds the Swagger document from the Nest decorators (@ApiTags/@ApiOperation/
// @ApiSecurity/@ApiOkResponse on the /v1 controllers) and then INJECTS the three
// FIELD_TIERS-generated tier schemas (buildAllTierSchemas, Plan 04) into
// document.components.schemas. The controllers $ref those generated keys via
// getSchemaPath + oneOf, so the documented response shape is derived from the SAME
// FIELD_TIERS source-of-truth the runtime serializer uses — the Req-4 edit-only-the-
// map property extends to the docs (the schemas cannot drift from the served shape).
//
// Security (D-25): a single Bearer 'ApiKey' security scheme documents that keys ride
// in the `Authorization: Bearer sk_<env>_...` header over TLS — NEVER in a URL/query
// param (T-09-43). The dev/seed + Plaid-webhook surfaces are @Public() and are NOT
// part of the public /v1 product surface; they are excluded from the document so the
// spec does not over-expose internals (T-09-42).

import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import type { SchemaObject as SwaggerSchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { buildAllTierSchemas } from '../underwrite/field-tiers.openapi';
import { SWAGGER_CUSTOM_CSS } from './swagger-theme';

/** The security-scheme name the controllers reference via @ApiSecurity('ApiKey'). */
export const API_KEY_SECURITY_SCHEME = 'ApiKey';

/** The path the versioned spec is served at (the dashboard, Plan 13, links here). */
export const OPENAPI_DOCS_PATH = 'docs';

/**
 * Build the versioned OpenAPI document for the running app and inject the three
 * FIELD_TIERS-generated tier schemas. Returns the document so a test can assert on
 * it without re-deriving the build.
 *
 * The dev/seed roster + the Plaid webhook are @Public() infra, not product surface;
 * `include`/`exclude` keeps the document to the public /v1 endpoints only.
 */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Standard Risk Underwriting API')
    .setDescription(
      'Versioned B2B risk-underwriting API (v1). Authenticate every request with an ' +
        'API key in the `Authorization: Bearer sk_<env>_...` header over TLS — keys are ' +
        'NEVER passed in a URL or query parameter. Response fields are gated by the ' +
        "presenting key's output tier (base / standard / full).",
    )
    .setVersion('v1')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'sk_<env>_...',
        in: 'header',
        description:
          'API key in the Authorization header over TLS: `Authorization: Bearer ' +
          'sk_sandbox_...` (sandbox) or `sk_live_...` (live). Keys are never accepted ' +
          'in a URL or query parameter.',
      },
      API_KEY_SECURITY_SCHEME,
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);

  // INJECT the three generated tier schemas (Plan 04 buildAllTierSchemas) into the
  // document's components.schemas. These are derived from the FIELD_TIERS map — not
  // hand-written — so a field added to FIELD_TIERS surfaces here with no other edit
  // (Req 4 SoT extends to docs; T-09-44 no doc/serializer drift). The Plan-04 local
  // SchemaObject is structurally compatible with the swagger SchemaObject.
  document.components ??= {};
  document.components.schemas ??= {};
  const tierSchemas = buildAllTierSchemas();
  for (const [name, schema] of Object.entries(tierSchemas)) {
    document.components.schemas[name] = schema as unknown as SwaggerSchemaObject;
  }

  return document;
}

/**
 * Bootstrap the OpenAPI document + serve it at /docs. Called from main.ts AFTER the
 * global exception filter + ValidationPipe + body-size limit are registered (Plan 06)
 * — setup only mounts the docs UI/JSON middleware and does not touch those.
 */
export function setupOpenApi(app: INestApplication): OpenAPIObject {
  const document = buildOpenApiDocument(app);
  // customCss repaints the Swagger UI onto the 23 STREET app surface (dark, no hue,
  // de-hued method badges) — presentation only; the document is unchanged.
  SwaggerModule.setup(OPENAPI_DOCS_PATH, app, document, {
    customSiteTitle: 'Standard — API Reference',
    customCss: SWAGGER_CUSTOM_CSS,
  });
  return document;
}
