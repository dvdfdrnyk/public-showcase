// swagger-theme.ts — 23 STREET theme for the embedded Swagger UI served at /docs.
//
// Swagger UI ships a LIGHT default with hue-coded method badges (blue GET, green
// POST, orange PUT, teal PATCH, red DELETE) and green action buttons — all off the
// 23 STREET palette. This `customCss` (passed to SwaggerModule.setup) repaints the
// embed onto the app surface: dark-only, the seven-color warm-grayscale ramp, no
// hue except the two sanctioned states (Positive #5FB682, Error #F87171), 4px
// geometry, square Ivory-border buttons, Playfair titles + Inter UI labels.
//
// Method badges are de-hued to a neutral institutional chip (Smoke fill, Ivory
// Inter label) — DELETE alone keeps Error red to signal destructiveness — mirroring
// the api-harness method chips. The CSS only overrides `.swagger-ui` presentation;
// it does not touch the OpenAPI document or any behaviour.
//
// Fonts are self-hosted: main.ts serves the @fontsource files at /docs-fonts/, so
// the docs page makes no third-party requests.

/** The self-hosted faces: [family, package folder, weights]. */
const DOCS_FONTS: Array<[string, string, number[]]> = [
  ['Inter', 'inter', [400, 500, 600]],
  ['Playfair Display', 'playfair-display', [400, 500, 600]],
];

const FONT_FACES = DOCS_FONTS.flatMap(([family, pkg, weights]) =>
  weights.map(
    (w) =>
      `@font-face { font-family: '${family}'; font-style: normal; font-weight: ${w}; font-display: swap; ` +
      `src: url(/docs-fonts/${pkg}/${pkg}-latin-${w}-normal.woff2) format('woff2'); }`,
  ),
).join('\n');

export const SWAGGER_CUSTOM_CSS = `
${FONT_FACES}

:root {
  --s-midnight:#121212; --s-charcoal:#232323; --s-ash:#2E2E2E; --s-smoke:#383838;
  --s-ivory:#EFECE7; --s-silver:#DEDEDE; --s-stone:#A39C8F;
  --s-error:#F87171; --s-positive:#5FB682;
}

/* Canvas */
body { background: var(--s-midnight) !important; }
.swagger-ui { color: var(--s-ivory); font-family: 'Inter', system-ui, sans-serif; }
.swagger-ui .wrapper { max-width: 1100px; }

/* Hide Swagger's own topbar chrome (off-brand green logo + SMARTBEAR mark). */
.swagger-ui .topbar { display: none; }

/* Info / title */
.swagger-ui .info { margin: 32px 0; }
.swagger-ui .info .title { color: var(--s-ivory); font-family: 'Playfair Display', Georgia, serif; font-weight: 400; }
.swagger-ui .info .title small,
.swagger-ui .info .title small.version-stamp { background: var(--s-charcoal) !important; border: 1px solid var(--s-ash); }
.swagger-ui .info .title small pre { color: var(--s-stone) !important; background: transparent !important; }
.swagger-ui .info p,
.swagger-ui .info li,
.swagger-ui .info table,
.swagger-ui .renderedMarkdown p { color: var(--s-silver); }
.swagger-ui .info a { color: var(--s-ivory); }
.swagger-ui .info code,
.swagger-ui .renderedMarkdown code { background: var(--s-charcoal); color: var(--s-stone); border: 1px solid var(--s-ash); border-radius: 2px; }

/* Scheme / auth bar */
.swagger-ui .scheme-container { background: var(--s-charcoal); box-shadow: none; border-top: 1px solid var(--s-smoke); border-bottom: 1px solid var(--s-smoke); }

/* Tag (section) headers — Playfair, Smoke hairline */
.swagger-ui .opblock-tag { color: var(--s-ivory); font-family: 'Playfair Display', Georgia, serif; font-weight: 400; border-bottom: 1px solid var(--s-smoke); }
.swagger-ui .opblock-tag:hover { background: rgba(35,35,35,0.4); }
.swagger-ui .opblock-tag small { color: var(--s-stone); }

/* Operation blocks — Charcoal/Ash, 4px, no shadow */
.swagger-ui .opblock { background: var(--s-charcoal); border: 1px solid var(--s-ash); box-shadow: none; border-radius: 4px; }
.swagger-ui .opblock .opblock-summary { border-color: var(--s-ash); }
.swagger-ui .opblock .opblock-summary-path,
.swagger-ui .opblock .opblock-summary-path__deprecated { color: var(--s-ivory); }
.swagger-ui .opblock .opblock-summary-path a { color: var(--s-ivory); }
.swagger-ui .opblock .opblock-summary-description { color: var(--s-stone); }

/* Method chips — de-hue to neutral institutional; DELETE keeps Error */
.swagger-ui .opblock .opblock-summary-method {
  background: var(--s-smoke); color: var(--s-ivory); text-shadow: none;
  border-radius: 2px; font-family: 'Inter', sans-serif; font-weight: 500; letter-spacing: 0.04em; min-width: 70px;
}
.swagger-ui .opblock.opblock-get,
.swagger-ui .opblock.opblock-post,
.swagger-ui .opblock.opblock-put,
.swagger-ui .opblock.opblock-patch,
.swagger-ui .opblock.opblock-head,
.swagger-ui .opblock.opblock-options { background: var(--s-charcoal); border-color: var(--s-ash); }
.swagger-ui .opblock.opblock-get .opblock-summary,
.swagger-ui .opblock.opblock-post .opblock-summary,
.swagger-ui .opblock.opblock-put .opblock-summary,
.swagger-ui .opblock.opblock-patch .opblock-summary { border-color: var(--s-ash); }
.swagger-ui .opblock.opblock-delete { background: rgba(248,113,113,0.06); border-color: rgba(248,113,113,0.4); }
.swagger-ui .opblock.opblock-delete .opblock-summary { border-color: rgba(248,113,113,0.4); }
.swagger-ui .opblock.opblock-delete .opblock-summary-method { background: var(--s-error); color: var(--s-midnight); }

/* Lock icons (auth) */
.swagger-ui .authorization__btn svg,
.swagger-ui svg.locked,
.swagger-ui svg.unlocked { fill: var(--s-stone); }

/* Buttons — square, transparent, Ivory border; invert on hover */
.swagger-ui .btn {
  background: transparent; color: var(--s-ivory); border: 1px solid var(--s-ash); border-radius: 0; box-shadow: none;
  font-family: 'Inter', sans-serif; text-transform: uppercase; letter-spacing: 0.1em;
}
.swagger-ui .btn:hover { background: rgba(239,236,231,0.06); }
.swagger-ui .btn.authorize,
.swagger-ui .btn.execute { border-color: var(--s-ivory); color: var(--s-ivory); }
.swagger-ui .btn.authorize svg { fill: var(--s-ivory); }
.swagger-ui .btn.authorize:hover,
.swagger-ui .btn.execute:hover { background: var(--s-ivory); color: var(--s-midnight); }
.swagger-ui .btn.authorize:hover svg { fill: var(--s-midnight); }
.swagger-ui .btn.cancel { border-color: rgba(248,113,113,0.45); color: var(--s-error); }

/* Inputs / selects */
.swagger-ui input[type=text],
.swagger-ui input[type=password],
.swagger-ui input[type=email],
.swagger-ui input[type=search],
.swagger-ui textarea,
.swagger-ui select {
  background: var(--s-charcoal); color: var(--s-ivory); border: 1px solid var(--s-ash); border-radius: 4px;
}
.swagger-ui .parameter__name,
.swagger-ui .parameter__type,
.swagger-ui .tab li,
.swagger-ui label { color: var(--s-silver); }
.swagger-ui .parameter__name.required::after { color: var(--s-error); }

/* Tables — Inter uppercase Stone heads */
.swagger-ui table thead tr td,
.swagger-ui table thead tr th {
  color: var(--s-stone); border-color: var(--s-ash);
  font-family: 'Inter', sans-serif; text-transform: uppercase; letter-spacing: 0.08em; font-size: 11px; font-weight: 500;
}
.swagger-ui table tbody tr td { color: var(--s-silver); border-color: var(--s-ash); }
.swagger-ui .parameters-col_description { color: var(--s-stone); }

/* Responses + code/JSON */
.swagger-ui .responses-inner h4,
.swagger-ui .responses-inner h5,
.swagger-ui .opblock-section-header h4,
.swagger-ui .opblock-section-header > label { color: var(--s-ivory); }
.swagger-ui .opblock-section-header { background: var(--s-charcoal); box-shadow: none; }
.swagger-ui .response-col_status { color: var(--s-ivory); }
.swagger-ui .highlight-code,
.swagger-ui .microlight { background: var(--s-midnight) !important; border: 1px solid var(--s-ash); border-radius: 4px; }
.swagger-ui .highlight-code *,
.swagger-ui .microlight * { color: var(--s-silver) !important; }

/* Models / schemas */
.swagger-ui section.models { background: var(--s-charcoal); border: 1px solid var(--s-ash); }
.swagger-ui section.models.is-open h4 { border-bottom: 1px solid var(--s-ash); color: var(--s-ivory); }
.swagger-ui section.models .model-container { background: var(--s-charcoal); }
.swagger-ui .model-box { background: var(--s-charcoal); }
.swagger-ui .model,
.swagger-ui .model-title { color: var(--s-ivory); }
.swagger-ui .prop-type { color: var(--s-stone); }
.swagger-ui .prop-format { color: var(--s-silver); }

/* Misc text + links */
.swagger-ui .opblock-description-wrapper p,
.swagger-ui .opblock-external-docs-wrapper p,
.swagger-ui .opblock-title_normal p { color: var(--s-silver); }
.swagger-ui a.nostyle,
.swagger-ui a { color: var(--s-ivory); }
.swagger-ui .markdown code { background: var(--s-charcoal); color: var(--s-stone); }
`;
