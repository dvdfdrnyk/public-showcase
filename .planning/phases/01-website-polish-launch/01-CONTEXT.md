# Phase 1: Website Polish & Launch — Context

**Gathered:** 2026-03-23
**Status:** Ready for planning

<domain>
## Phase Boundary

Deliver a polished, production-deployed marketing site at example.com. TheFinal preset becomes the canonical production build. Waitlist capture (name + email + session analytics) goes live. No backend features beyond the waitlist endpoint.

**Three future purposes of example.com (informs all decisions below):**

1. **v1 — Informational/marketing:** Explain The Standard Card, who it's for, how it works.
2. **v1 — Waitlist capture:** Visitors submit name + email to join the waitlist.
3. **Production — Account creation:** Full onboarding flow (KYC, Persona, Cognito auth). Not in this phase — but all decisions account for this evolution.

</domain>

<decisions>
## Implementation Decisions

### Waitlist Storage

- **D-01:** Waitlist backend → custom endpoint (minimal AWS Lambda or serverless function → Postgres). Stores directly in DB from day one — no migration required when account creation (purpose 3) goes live. Waitlist users are future customers; keeping them in the same DB avoids a CSV import step at launch.
- **D-01-F:** Fallback if custom endpoint exceeds timeline → third-party email capture service (Beehiiv preferred). Export CSV and bulk-import into user DB when account creation launches. This is a one-time migration lift and is standard for early-stage products.

**Why not Airtable:** Adds a dependency with no long-term role — not as fast as a proper email tool, not as clean as own DB.

### Waitlist Form Placement

- **D-02:** Primary form → inline in Hero section (`standard/Hero.tsx`). Highest-conversion placement, above the fold, visitors see it immediately.
- **D-03:** Secondary form → dedicated closing section above Footer. Catches users who scroll through the full value proposition (Features → Philosophy → Protocol → Pricing). These are "thorough evaluators" — a distinct and valuable converter profile.
- **D-04:** Navbar "Request Access" button → scrolls to Hero form (no modal, no separate page).
- **D-05:** Submit success state → inline confirmation message ("You're on the list.") replacing the form in place. No redirect. Clean, no navigation disruption.

### Session Analytics (bundled on submit)

- **D-06:** Session behavioral data bundled into every waitlist submission. Collected in-memory during the session, flushed to DB only on form submit. Never stored or sent unless the user converts.
- **D-07:** `session_data` JSON column on the waitlist record stores: sections scrolled into view, time on page before submit, `cta_source` (which button triggered submission — Navbar, Hero, closing section), UTM params, referrer, device/viewport type.
- **D-08:** `cta_source` field differentiates Hero submitters ("early believers") from closing-section submitters ("thorough evaluators") — actionable for re-engagement sequencing when account creation launches.
- **D-09:** No third-party analytics tool required for v1. First-party, owned, GDPR-friendly (data only persists on explicit opt-in via form submit).

### Deployment Strategy

- **D-10:** Three-phase deployment strategy:

  | Phase       | Host                           | Trigger                                   | Rationale                                                                        |
  | ----------- | ------------------------------ | ----------------------------------------- | -------------------------------------------------------------------------------- |
  | v1 now      | GoDaddy cPanel (D0)            | MVP content focus                         | Minimize complexity, existing security addons, zero new setup                    |
  | v1 post-MVP | Vercel (D1)                    | Content/layout/CTA experimentation        | Automated deploys from GitHub, rapid iteration as analytics data informs changes |
  | Production  | AWS S3 + CloudFront + WAF (D2) | Site finalized, ready for consumer launch | AWS-first consistency with Phase 2+ backend infrastructure                       |

- **D-11:** GoDaddy stays as domain registrar throughout all phases — only DNS records change at each migration, never the domain itself.
- **D-12:** Migration from GoDaddy → Vercel is ~20 minutes (connect GitHub repo, add domain, update one DNS record). Migration from Vercel → AWS is ~45–60 minutes (S3 bucket, CloudFront distribution, ACM cert, DNS update). Zero code changes required at either migration — same `dist/` build output.

### Agent's Discretion

- **Waitlist form fields:** Name + email is the baseline (per WEB-02). Additional fields (role, broker, income range) at the agent's discretion — keep friction low for conversion, can be added as a secondary optional step post-submit.
- **Closing section copy and design:** Style and layout of the dedicated bottom waitlist section — the agent has flexibility to match TheFinal's brand language.
- **Debug border fix approach:** `portfolio/Navbar.tsx:9` has `border: "2px solid red"`. Note: TheFinal uses `vault/Navbar`, not `portfolio/Navbar` — verify whether this bug is actually visible in the production build before treating it as a blocker.

</decisions>

<canonical_refs>

## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Brand & Design

- `<brand docs>/brand-voice.md` — Brand voice and tone for copy decisions
- `<brand docs>/visual-identity.md` — Color palette, typography, visual rules (monochromatic warm palette constraint)
- `<brand docs>/cmo-core.md` — CMO guidelines for marketing positioning

### Existing Website Code

- `marketing-website/code/src/presets/TheFinal.tsx` — The canonical preset being finalized (imports from vault/Navbar, standard/Hero, brief/Philosophy, standard/Protocol, standard/Pricing, portfolio/Footer)
- `marketing-website/code/src/presets/portfolio/Navbar.tsx` — Contains debug red border at line 9 — verify visibility in TheFinal build
- `marketing-website/code/src/presets/portfolio/Footer.tsx` — Footer used in TheFinal (already has issuing-bank disclaimer copy)
- `marketing-website/code/tailwind.config.js` — Color tokens (midnight, ivory, stone, ash, charcoal) and font stack

### Phase Specs & Requirements

- `.planning/REQUIREMENTS.md` — WEB-01 through WEB-07 are the acceptance criteria for this phase
- `.planning/ROADMAP.md` §Phase 1 — Goal, success criteria, and UI hint

### Tech Stack

- `.planning/codebase/STACK.md` — React 19 + Vite + Tailwind + GSAP (no framework migration in scope)

</canonical_refs>

<code_context>

## Existing Code Insights

### Reusable Assets

- `TheFinal.tsx` is already assembled from the best sections across presets — it is the starting point, not a blank canvas
- `portfolio/Footer.tsx` already contains issuing-bank legal disclaimer copy (production-ready text)
- `vault/Navbar.tsx` is used in TheFinal — the debug border issue in `portfolio/Navbar.tsx` may not affect the production build at all (verify first)
- Tailwind tokens (`bg-midnight`, `text-ivory`, `text-stone`, `font-scheherazade`, `font-inter`, `font-playfair`) are already defined and used consistently across all sections

### Established Patterns

- All sections use Tailwind utility classes + custom token system — no CSS modules, no styled-components
- GSAP is used for scroll animations in the website (registered in `App.tsx`)
- No existing form component in `standard-website` — waitlist form will be a new addition

### Integration Points

- Waitlist form submits to a new serverless endpoint (Lambda or similar) — not to the future NestJS API (Phase 2 not built yet)
- `session_data` JSON must be assembled client-side before the POST request — pure frontend logic, no additional dependencies needed
- CORS on the Lambda endpoint must allow `example.com` (and `localhost:5173` for dev)

</code_context>

<specifics>
## Specific Ideas

- The Navbar CTA ("Request Access") and Footer link both currently dead — both should scroll to the Hero form, not open a modal or redirect
- "You're on the list." as the inline success message — matches the brand's minimal, confident tone
- The two waitlist form placements create a natural A/B signal via `cta_source`: Hero submitters vs closing-section submitters can be segmented in the DB for different re-engagement sequences at account creation launch
- Analytics are first-party and conversion-gated — no cookie banner required, privacy-friendly for a financial product where trust is critical

</specifics>

<deferred>
## Deferred Ideas

- **Image replacement (TODO):** See STATE.md Pending Todos — decision on C1/C2/C3/C4/C5 asset strategy deferred. Options range from AI-generated (C1) to owned photography (C3) to typographic/abstract (C4). Recommended: C4 or C5 for seed raise; C3 post-funding.
- **Cloudflare overlay on GoDaddy:** Adding Cloudflare Free in front of GoDaddy (for CDN + DDoS) is a valid enhancement but not required for v1. Can be added at any time without touching the site code.
- **`/thanks` redirect page:** Deferred — inline confirmation is sufficient for v1. If a future analytics layer (PostHog, Plausible) needs a distinct conversion URL, add a `/thanks` route then.
- **Waitlist additional fields (role, broker, income range):** Out of scope for v1 form. Could be added as a post-submit optional step (progressive profiling) in a later iteration.
- **GoDaddy security addon cancellation:** Once migrated to Vercel + Cloudflare or AWS + WAF, GoDaddy security addons (Sucuri-based) can be cancelled to reduce monthly cost. Not relevant until migration happens.

</deferred>

---

## Deployment Reference

_Full context from decision discussion — for planning and future migration reference._

### Cost Profile

| Option                      | Hosting        | Security layer                   | Est. monthly                          |
| --------------------------- | -------------- | -------------------------------- | ------------------------------------- |
| GoDaddy (current)           | GoDaddy shared | Sucuri/GoDaddy addons            | ~$30–60 (already paying)              |
| GoDaddy + Cloudflare Free   | GoDaddy        | Cloudflare Free                  | ~$30–60 (or less if addons cancelled) |
| Vercel Pro + Cloudflare Pro | Vercel         | Cloudflare Pro WAF               | ~$40/month                            |
| AWS S3 + CloudFront + WAF   | AWS            | AWS WAF + Shield Standard (free) | ~$15–20/month                         |

### Migration Comparison

| Step           | GoDaddy → Vercel                              | GoDaddy → AWS                                                           |
| -------------- | --------------------------------------------- | ----------------------------------------------------------------------- |
| Estimated time | ~20 minutes                                   | ~45–60 minutes                                                          |
| Steps          | Connect GitHub repo → add domain → update DNS | Create S3 bucket → configure CloudFront → request ACM cert → update DNS |
| Code changes   | None                                          | None                                                                    |
| Risk           | Near zero                                     | Near zero                                                               |
| Rollback       | Update DNS back, done                         | Update DNS back, done                                                   |

### Benefits & Drawbacks Summary

**GoDaddy cPanel (D0)**

- ✓ Already set up and paid for
- ✓ Existing security addons (Sucuri WAF, DDoS, bot protection)
- ✓ Zero new complexity for Phase 1
- ✗ Manual deploys — build locally, upload via cPanel every change
- ✗ No preview URLs for collaboration
- ✗ No global CDN (negligible for US-focused marketing site)

**Vercel (D1)**

- ✓ Push to GitHub → live in 60 seconds
- ✓ Preview URL per branch — share with collaborators
- ✓ Global CDN included
- ✓ ~20-minute migration from GoDaddy
- ✗ WAF and bot protection require Cloudflare in front (~$20/month extra for Pro)
- ✗ Separate platform from AWS backend — CORS config required (standard, not a blocker)

**AWS S3 + CloudFront + WAF (D2)**

- ✓ AWS-first — one account, one bill with Phase 2+ backend
- ✓ AWS WAF covers injection, XSS, bot rules
- ✓ Shield Standard (free) covers volumetric DDoS
- ✓ ~$15–20/month — likely cheaper than current GoDaddy bundle
- ✓ Tight integration with future EKS/Lambda/Aurora infrastructure
- ✗ More setup steps than Vercel (~45–60 min vs ~20 min)
- ✗ No automatic GitHub deploy (requires CI/CD pipeline — available via GitHub Actions)

### Key Insight

Backend connectivity is NOT a hosting concern. A React SPA on any host (GoDaddy, Vercel, AWS) can call a NestJS API on AWS. CORS is configured on the API side. The frontend host is irrelevant to that architecture.

---

_Phase: 01-website-polish-launch_
_Context gathered: 2026-03-23_
