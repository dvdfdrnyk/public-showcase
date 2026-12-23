[Showcase](../README.md) › [Marketing website](README.md) › **How it's built**

[Overview](README.md) · [Code](code/) · **How it's built** · [Planning: the agentic workflow's phase docs](PLANNING.md)

# Marketing website: how it's built

How the site is built, piece by piece, and the file each piece lives in. Paths are relative to
`code/`. For what to try on the site, see [How to demo](README.md#how-to-demo).

## Pages and sections

| Route | Page | File |
|---|---|---|
| `/` | Home | `src/presets/TheFinal.tsx` |
| `/disclosures`, `/disclosures/:tab` | Disclaimers, terms and privacy policy, one tab each | `src/pages/Disclosures.tsx` |
| anything else | Not found | `src/pages/NotFound.tsx` |

Routes are set in `src/App.tsx`. Every page shares the navbar, the footer and the archived-copy
banner from `src/components/layout/AppLayout.tsx`.

The home page runs through these sections, in `src/presets/sections/` unless noted:
- **Hero** (`Hero.tsx`): the headline, the waitlist form and the 3D card.
- **Features** (`Features.tsx`): three animated cards: a shuffler, a typewriter and a rolling digit
  ticker that adds up cashback on sample purchases.
- **Philosophy** (`Philosophy.tsx`).
- **How It Works** (`Protocol.tsx`): pinned in place while you scroll through three steps (Connect,
  Calculate, Spend), each with its own animated SVG.
- **Questions** (`QA.tsx`): an accordion.
- **Closing section** (`src/presets/WaitlistClosingSection.tsx`): a second waitlist form.

## Tech stack

| Piece | Used for | Where |
|---|---|---|
| React 19, TypeScript | The UI | `src/` |
| Vite 7 | Dev server and production build, with two hand-written performance plugins, plus a build-time CSP check | `vite.config.ts` |
| three.js, React Three Fiber, drei | The 3D card | `src/components/CardScene.tsx` |
| GSAP with ScrollTrigger | Text reveals, the card fade-in, the pinned How It Works section, the scroll-driven background color, form and modal animations | `src/App.tsx`, `src/presets/` |
| Lenis | Smooth wheel scrolling, run from GSAP's ticker so both share one animation loop | `src/App.tsx` |
| Tailwind CSS, PostCSS | Styling and the color palette | `tailwind.config.js`, `src/index.css` |
| React Router 7 | Client-side routes | `src/App.tsx` |
| ESLint | Linting | `eslint.config.js` |
| Vercel | Hosting: SPA routing, the security headers (see Security model), the `noindex` header, long-term asset caching | `vercel.json` |

## The card render

`src/components/CardScene.tsx`, loaded lazily by `src/presets/sections/Hero.tsx`.

The card's outline follows the ISO ID-1 card format, and its face is the real design that went to
the card manufacturer. [`src/components/card-print-spec.md`](code/src/components/card-print-spec.md)
is the print layout prepared from the render for the manufacturer's artwork file: card size, bleed,
corner radius, chip position (flagged in it to confirm against the ISO chip location) and artwork
layers.

- **Shape:** extruded from a rounded 2D outline at the ISO ID-1 card ratio (85.6 mm by 53.98 mm,
  1.586 to 1), with a corner radius about 3.7% of the width. Extruding an outline keeps the corner
  radius independent of the card's thickness.
- **Surface:** a dark brushed-metal body, and a face carrying that design
  (`public/card/standard-card-engraved-web.webp`, 4096 by 2582 px). One baked
  normal map gives the face both its engraving and its brushed finish (see Performance work).
- **Lighting:** an ambient light, four directional lights and an environment built from seven drei
  `Lightformer` panels, so no HDR image is downloaded.
- **Motion:** the card tilts toward the cursor through one quaternion slerp, with a `tanh` soft
  clamp so it slows near its limits instead of stopping hard. After 1.5 seconds without mouse
  movement, the cursor's pull fades out over 0.9 seconds into a slow idle sway, phase-matched so the
  card doesn't jump. On touch screens it only sways.
- **Layout:** the camera distance changes at width breakpoints and scales with the viewport height,
  so browser zoom resizes the card along with the page. The card sits right of center on wide
  screens and centered on narrow ones.
- **Loading:** the hero fades the card in only when the headline animation has finished and the
  card has drawn its first frame, whichever comes last.
- **Tuning notes:** `src/components/CardScene-tweaks.md` is an earlier tuning reference; some of its
  values and line numbers predate the current file.

## Performance work

Measured under 4x CPU throttling on Fast 4G: largest contentful paint (LCP) down 14% and transfer
size down 23%. The pieces:

- **Self-hosted fonts** (`public/fonts/`, `src/index.css`, `index.html`): replaced the Google Fonts
  chain (HTML, then a stylesheet, then the font files), which removed 2.43 seconds from the critical
  path. Eight `woff2` subsets are declared with `unicode-range`, so the browser fetches only the
  subsets a page uses, and the two fonts visible in the hero are preloaded.
- **Baked normal map** (`dev-tools/_bake-engraving-normal.html`, output
  `public/card/standard-card-engraving-normal.png`): the engraving relief used to be computed in the
  browser on every page load. It is now baked offline (height field, blur, Sobel, then blended with
  the brushed-metal normal map), so the card face takes 1 texture sample instead of 5, an 80% cut.
  `dev-tools/README.md` has the steps to re-bake.
- **Two hand-written Vite performance plugins** (`vite.config.ts`, production builds only; a third
  plugin, `checkCspScriptHashes`, is the build-time CSP check added for this copy, in
  [Security model](#security-model)):
  - `preloadDynamicChunk` adds `modulepreload` links for the lazily loaded `CardScene` chunk and
    the three.js and React vendor chunks, so the 3D code starts downloading while the HTML is
    parsed, not after the entry bundle runs.
  - `inlineEntryCss` moves the entry stylesheet into a `<style>` block in the HTML and removes its
    `<link>`, taking one render-blocking request off the critical path.
- **Static hero backdrop** (`index.html`): the silk background, the LCP element, is a plain `<img>`
  with `fetchpriority="high"` in the static HTML, outside the React root, so it paints before React
  mounts. An inline script limits it to the home page, and `RouteScopeUpdater` in `src/App.tsx`
  keeps that in sync on client-side navigation.
- **Preloads** (`index.html`): the background and the three card textures start loading as the HTML
  is parsed. Each preload uses the same `crossorigin` mode as the code that later loads the file, so
  the browser doesn't fetch it twice.
- **Pre-split headline** (`src/presets/sections/Hero.tsx`): the headline words are separate spans in
  the JSX rather than split by GSAP at runtime, which avoids a forced reflow while the LCP element
  is painting.
- **Vendor chunks** (`vite.config.ts`): three.js, GSAP and React each get their own chunk, so they
  download in parallel and stay cached when app code changes.
- **Render on demand** (`src/components/CardScene.tsx`): the canvas draws frames only while the hero
  is near the viewport (an `IntersectionObserver`), and the pixel ratio is capped at 2.
- **Caching** (`vercel.json`): hashed files under `/assets/` are cached for a year as immutable.

## The waitlist

On the production site the waitlist had two steps: a short inline form (name and email) in the hero
and the closing section, then a modal with optional details (where you invest, portfolio size,
professional background) and a tab for editing contact info. Files are in
`src/presets/waitlist/` unless noted.

- **Schema-driven** (`schema.ts`): the steps and fields are defined once; the wizard, the field
  components and the validation all read from it.
- **Inline form** (`WaitlistRequestForm.tsx`): validates, then plays a spinner, a check mark, a
  collapse and a "You're on the list." fade-in before opening the modal at the details step.
- **Modal** (`WaitlistModal.tsx`, `WaitlistWizard.tsx`, `fields/`): traps focus, closes on Escape,
  returns focus to the button that opened it, and asks "Discard your progress?" when there are
  unsaved edits.
- **Remembered submit** (`src/hooks/waitlistSubmission.ts`): a `localStorage` flag holding only a
  timestamp, no name or email, so a reload shows the success state instead of the form.
- **Referral codes** (`src/hooks/referrerCode.ts`): a `?ref=` code in the landing URL is stored
  first-touch for 30 days.

**The production backend** (not in this copy). The forms posted to a serverless endpoint I built
and deployed on AWS with AWS SAM: a Node.js Lambda behind a Lambda function URL that accepted only
POST from the site's origin. It wrote each signup to a Postgres database: one row per email (unique),
the call-to-action it came from, the optional details as JSON, and a referral code, recorded only if
it matched an active code in a separate affiliates table. The database connection string lived in
SSM Parameter Store as an encrypted SecureString that the function read at cold start, so rotating
it needed no redeploy and the template held no secret. This archived copy disconnects that backend
(below).

## Changes in this archived copy

23 Street is no longer operating, so this copy differs from the production site:

- **Waitlist disconnected** (`src/presets/waitlist/WaitlistContext.tsx`): this build has no
  backend. Each would-be request waits 700 ms in the browser and resolves, so the forms and
  animations behave as they did in production, and nothing leaves the browser, the referral code
  included.
- **Notice toast** (`src/presets/waitlist/ClosedNoticeToast.tsx`): after each would-be request, a
  toast shows for 6 seconds saying the waitlist is closed and the request was not sent anywhere.
- **Banner** (`src/components/layout/AppLayout.tsx`): a bar fixed to the bottom of every page says
  this is an archived copy and that 23 Street is no longer operating.
- **Noindex:** a `robots` meta tag in `index.html` and an `X-Robots-Tag: noindex, nofollow` header
  in `vercel.json`. `public/robots.txt` allows crawling so crawlers can see the noindex; the
  original rules are kept in it, commented out.
- **Discovery tags off** (`index.html`): the canonical link, `og:url` and the four JSON-LD blocks
  are commented out.
- **Indexing files linked** (`src/presets/sections/Footer.tsx`): the footer links to `llms.txt`,
  `llms-full.txt`, `sitemap.xml` and `robots.txt` so people can read them.
- **Sample business details:** the contact email, mailing address, social links, legal entity
  name, issuing bank and arbitration provider are sample values (`hello@example.com`,
  `100 Example Avenue`, `example.com` links, `23 Street Sample Co.`), and the Disclosures page
  opens with a note that its text is a sample. The sitemap, `robots.txt`, the commented-out
  canonical and `og:url` tags and the JSON-LD point to this copy. The link-preview image and the
  structured-data logo (`public/assets/og_preview.png`, the 23 Street wordmark at 1200×660) are
  hosted here, as the original site's were.

## Security model

What this copy is, what it sends, and the choices that are deliberate.

**An archived static copy with no backend.** The site is HTML, JavaScript, images and fonts served
by Vercel. There is no server code, no database and no API key, the build needs no environment
variables or `.env` file, and nothing in the source is secret. Every request the site makes goes
to its own origin.

**Nothing leaves the browser.** The waitlist forms run their full flow, but each submit resolves in
the browser after 700 ms (`src/presets/waitlist/WaitlistContext.tsx`), and a notice says nothing
was sent. The site has no analytics, no tracking script and no cookies. The browser keeps two
`localStorage` entries on this origin: the "already submitted" flag (a timestamp, no name or
email) and a `?ref=` referral code, which is checked against a short pattern and never sent
anywhere. `src/hooks/useSessionTracker.ts` collects page-view details in memory for a waitlist
submit, but nothing calls it in this copy and it has no network code.

**Rendering.** Every page, the Disclosures page included, is JSX, so React escapes all text. There
is no `dangerouslySetInnerHTML`, no `innerHTML` and no markdown rendering in the app:
`public/home.md` and `public/disclosures.md` are served as plain text files for crawlers and are
never rendered as HTML.

**Response headers** (`vercel.json`, on every path):
- **Content Security Policy:** scripts, styles, images, fonts and fetches from the site's own
  origin only; no plugins (`object-src 'none'`), no `<base>` tag, no form submissions, and no
  framing (`frame-ancestors 'none'`). Scripts are strict: no `eval` and no inline script except
  the one-line route check in `index.html`, allowed by its SHA-256 hash. The build fails if that
  script no longer matches the hash, so a changed script can't ship and be blocked silently
  (`checkCspScriptHashes` in `vite.config.ts`). The three.js card needs nothing extra: WebGL has no
  policy directive, the textures are same-origin images, and no worker is used.
- **Inline styles are allowed** (`style-src 'unsafe-inline'`) on purpose. The `inlineEntryCss`
  plugin puts the entry stylesheet in a `<style>` block whose hash changes with every CSS edit,
  `index.html` has its own block of critical CSS, and one of the How It Works SVGs carries its
  keyframes in a `<style>` element. Styles can't run code, and scripts stay hash-only.
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`,
  `Cross-Origin-Opener-Policy: same-origin`, and a `Permissions-Policy` that turns off the camera,
  microphone, location, payment, USB and motion sensors, none of which the site uses.
- Kept from before: `X-Robots-Tag: noindex, nofollow` on every path and a one-year immutable cache
  on `/assets/`. Vercel adds HTTPS-only (HSTS) itself. Its default
  `Access-Control-Allow-Origin: *` on static files is left as it is: every file here is public.
- `npm run preview` serves the build with the same headers (read from `vercel.json`), so the
  policy can be checked locally. The dev server doesn't send them, because its hot-reload client
  needs inline scripts.

**Build plugins.** The two hand-written performance plugins in `vite.config.ts`, and the CSP check
added for this copy, run only in production builds and touch only the build's own output: file
names Rollup generated and the project's own CSS. The CSS inliner escapes any `</style` inside the stylesheet, so it can't end the `<style>` block early,
and both performance plugins insert their text with a replacer function, so a `$` in it is never read as a
replacement pattern.

**Sample data.** The business details are sample values (see Changes in this archived copy), and
the Apache `.htaccess` from the original host was taken out of `public/`, so it no longer ships
with the site.

**Dependencies.** `npm audit` reports no vulnerabilities at any level (as of 2026-12-23). The patched versions of the
packages it flagged (Vite, React Router, PostCSS and typescript-eslint among the direct ones) are
the floors in `package.json`.

## Search and AI discovery

Built for the production site and kept in the source:

- `public/llms.txt` and `public/llms-full.txt`: hand-written summaries for language models. They
  chain five phrasings of the product (portfolio-backed, investment-backed, securities-backed,
  brokerage-backed and stock-backed credit card) so a model resolves them to the right entity.
  `public/home.md` and `public/disclosures.md` are plain-text versions of the pages.
- Four JSON-LD types in `index.html`: `WebSite`, `Organization`, `CreditCard` and `FAQPage`
  (commented out on this copy).
- `public/robots.txt`: an allowlist of search and AI crawlers (commented out on this copy).
- `public/sitemap.xml`.

## Motion and scrolling

- `src/App.tsx`: Lenis smooth scrolling on GSAP's ticker, with ScrollTrigger updated on every scroll.
  Height-only resizes from mobile address bars are ignored, so triggers don't re-measure mid-scroll.
- `src/presets/TheFinal.tsx`: one ScrollTrigger sets the page background color from the scroll
  position, shading between the dark section colors.
- `src/presets/sections/Protocol.tsx`: the pinned How It Works section. Each step's SVG animation
  runs only while that step is showing, and all of them pause once the section is off screen.
- `src/utils/animationFrame.ts`: one setting for where scroll-reveal animations fire (82% down the
  viewport), with a debug mode that draws the trigger lines.

## Build tools

- `dev-tools/_bake-engraving-normal.html`: the normal-map bake described above.
- `dev-tools/_resize-image.html`: an in-browser image resizer that re-encodes to WebP and shows the
  output size before download.

Both run in the browser from the dev server and don't ship with the site (`dev-tools/README.md`).

## Kept but not in use

`src/pages/_unused/Research.tsx` (a hidden Research page), `src/presets/waitlist/WaitlistDevPanel.tsx`
(a panel for previewing form states), `src/hooks/useSessionTracker.ts` and
`src/components/SectionFade.tsx` are in the source but not rendered or called.

---

**Related:** [Cloud platform](../cloud-platform/README.md) (its website stack)

[Showcase](../README.md) › [Marketing website](README.md) › **How it's built**
