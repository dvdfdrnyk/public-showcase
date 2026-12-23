# Phase 1: Website Polish & Launch - Research

**Researched:** 2026-03-23
**Domain:** React SPA polish, waitlist capture (serverless), static site deployment
**Confidence:** HIGH

## Summary

Phase 1 transforms an existing React 19 + Vite + Tailwind + GSAP marketing site into a polished, production-deployed landing page at example.com with waitlist capture. The site already exists as "TheFinal" preset -- a curated assembly of the best sections from four design presets. The work is primarily integration (adding waitlist forms, session analytics, fixing debug artifacts) and polish (image replacement, copy refinement, responsive audit), not greenfield construction.

The waitlist backend is a single AWS Lambda function with a Function URL (no API Gateway needed) writing to a PostgreSQL database. Session analytics are first-party, collected in-memory client-side, and flushed only on form submit. Deployment target is GoDaddy cPanel (existing hosting) via manual upload of the Vite `dist/` folder.

**Primary recommendation:** Treat this as a frontend-heavy phase with one serverless integration point. The existing code is well-structured and brand-consistent. Focus effort on the waitlist form UX, session tracking logic, and the Lambda endpoint. Do not over-engineer infrastructure -- this is a static site with one API call.

<user_constraints>

## User Constraints (from CONTEXT.md)

### Locked Decisions

- **D-01:** Waitlist backend uses a custom endpoint (AWS Lambda -> Postgres). Stores directly in DB from day one.
- **D-01-F:** Fallback if custom endpoint exceeds timeline -> Beehiiv email capture service with CSV export.
- **D-02:** Primary waitlist form is inline in Hero section (standard/Hero.tsx). Highest-conversion placement, above the fold.
- **D-03:** Secondary waitlist form in a dedicated closing section above Footer. Catches users who scroll the full value prop.
- **D-04:** Navbar "Request Access" button scrolls to Hero form (no modal, no separate page).
- **D-05:** Submit success state is inline confirmation ("You're on the list.") replacing the form in place. No redirect.
- **D-06:** Session behavioral data bundled into every waitlist submission. Collected in-memory, flushed only on submit.
- **D-07:** `session_data` JSON column stores: sections scrolled into view, time on page, `cta_source`, UTM params, referrer, device/viewport type.
- **D-08:** `cta_source` differentiates Hero vs closing-section submitters.
- **D-09:** No third-party analytics for v1. First-party, conversion-gated only.
- **D-10:** Deploy to GoDaddy cPanel (D0) for v1 MVP. Vercel (D1) post-MVP. AWS S3+CloudFront (D2) for production.
- **D-11:** GoDaddy stays as domain registrar. Only DNS records change at migration.
- **D-12:** Migration paths are documented -- zero code changes required.

### Agent's Discretion

- **Waitlist form fields:** Name + email baseline per WEB-02. Additional optional fields (role, broker, income range) at discretion -- keep friction low.
- **Closing section copy and design:** Style and layout flexibility to match TheFinal brand language.
- **Debug border fix approach:** Verify whether `portfolio/Navbar.tsx:9` red border is visible in TheFinal build before treating as blocker.

### Deferred Ideas (OUT OF SCOPE)

- Image replacement strategy (C1-C5 asset decision) -- deferred per STATE.md
- Cloudflare overlay on GoDaddy
- `/thanks` redirect page
- Waitlist additional fields (role, broker, income range) as primary form fields
- GoDaddy security addon cancellation
  </user_constraints>

<phase_requirements>

## Phase Requirements

| ID     | Description                                                          | Research Support                                                                                                                                                                             |
| ------ | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WEB-01 | Polished, content-complete landing page explaining The Standard Card | TheFinal preset already assembled -- needs copy audit, responsive polish, animation review                                                                                                   |
| WEB-02 | Waitlist form (name + email)                                         | New component: inline form in Hero + closing section, with session analytics bundled on submit                                                                                               |
| WEB-03 | Waitlist submissions stored and retrievable                          | AWS Lambda Function URL -> Postgres (or Beehiiv fallback). See Architecture Patterns for endpoint design                                                                                     |
| WEB-04 | Site deployed at example.com                                        | Vite build -> upload dist/ to GoDaddy cPanel public_html. .htaccess for SPA routing                                                                                                          |
| WEB-05 | TheFinal preset finalized as canonical production build              | Remove preset switcher, hardcode TheFinal, clean up commented-out debug borders in TheFinal.tsx                                                                                              |
| WEB-06 | Debug red border removed from portfolio/Navbar.tsx:9                 | Confirmed: line 9 has `border: "2px solid red"`. BUT TheFinal uses vault/Navbar, not portfolio/Navbar. Verify visibility -- likely not a production issue. Remove it anyway for code hygiene |
| WEB-07 | Unsplash placeholder images replaced                                 | Two Unsplash URLs in TheFinal build: standard/Hero.tsx (hero background) and brief/Philosophy.tsx (texture at 7% opacity). Decision on replacement strategy is DEFERRED per CONTEXT.md       |

</phase_requirements>

## Standard Stack

### Core (Already Installed)

| Library      | Version | Purpose                              | Why Standard                                  |
| ------------ | ------- | ------------------------------------ | --------------------------------------------- |
| React        | 19.2.0  | UI framework                         | Already in use, latest stable                 |
| Vite         | 7.3.1   | Build tool + dev server              | Already in use, produces static dist/         |
| Tailwind CSS | 3.4.17  | Utility-first styling                | Already in use with custom brand tokens       |
| GSAP         | 3.14.2  | Scroll animations + entrance effects | Already registered (ScrollTrigger, SplitText) |
| TypeScript   | 5.9.3   | Type checking                        | Already configured                            |
| Lucide React | 0.577.0 | Icons                                | Already in use (Check icon in Pricing)        |

### New for This Phase (Frontend)

| Library | Version | Purpose | When to Use                                                                                                                                                 |
| ------- | ------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| None    | -       | -       | No new frontend dependencies needed. Form state is simple enough for React useState. Session tracking uses native IntersectionObserver + performance.now(). |

### Serverless Backend

| Tool                          | Purpose               | Why                                                                     |
| ----------------------------- | --------------------- | ----------------------------------------------------------------------- |
| AWS Lambda (Node.js 20)       | Waitlist endpoint     | Single function, no framework overhead, free tier covers early volume   |
| Lambda Function URL           | HTTPS endpoint        | No API Gateway needed for a single endpoint. Free. Built-in CORS config |
| PostgreSQL (RDS or Neon)      | Waitlist data storage | Production-grade, same DB the future account system (Phase 3+) will use |
| AWS SAM or raw CloudFormation | IaC for Lambda        | Keep infra reproducible. Single template file                           |

### Fallback (D-01-F)

| Tool    | Purpose       | When                                                                                               |
| ------- | ------------- | -------------------------------------------------------------------------------------------------- |
| Beehiiv | Email capture | If Lambda+Postgres exceeds timeline. Embed form or API integration. CSV export for later DB import |

### Alternatives Considered

| Instead of          | Could Use            | Tradeoff                                                                                                            |
| ------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Lambda Function URL | API Gateway + Lambda | More features (rate limiting, API keys) but unnecessary cost and complexity for one endpoint                        |
| Raw SQL / pg client | Prisma               | Prisma is the Phase 2+ ORM but overkill for one INSERT. Use `pg` npm package directly in Lambda                     |
| Beehiiv (fallback)  | Airtable, Mailchimp  | Beehiiv preferred per CONTEXT.md. Airtable rejected (no long-term role). Mailchimp overly complex for waitlist-only |

## Architecture Patterns

### Current Project Structure (standard-website)

```
marketing-website/code/
  src/
    App.tsx               # Preset switcher (ACTIVE_PRESET = "custom")
    index.css             # Global styles, .btn-primary, .protocol-card
    main.tsx              # React root
    presets/
      TheFinal.tsx        # CANONICAL build (vault/Navbar + standard/Hero + standard/Features + brief/Philosophy + standard/Protocol + standard/Pricing + portfolio/Footer)
      vault/Navbar.tsx     # Production navbar (pill-shaped, scroll-aware)
      standard/Hero.tsx    # Hero section with GSAP entrance animations
      standard/Features.tsx # 3-card interactive feature grid
      brief/Philosophy.tsx  # Editorial "why" section with SplitText animation
      standard/Protocol.tsx # 3-step sticky scroll cards
      standard/Pricing.tsx  # Single pricing card ($895/year)
      portfolio/Footer.tsx  # Minimal footer with legal disclaimer
      portfolio/Navbar.tsx  # NOT used in TheFinal -- contains the debug red border (WEB-06)
  tailwind.config.js      # Brand tokens: midnight, charcoal, ash, smoke, ivory, silver, stone
  vite.config.ts          # Minimal config (react plugin only)
```

### Pattern 1: Waitlist Form Component

**What:** Reusable `<WaitlistForm />` component used in both Hero and closing section, with `cta_source` prop to differentiate placement.
**When to use:** Both D-02 (Hero) and D-03 (closing section) placements.
**Example:**

```typescript
// WaitlistForm.tsx
interface WaitlistFormProps {
  ctaSource: 'hero' | 'closing';
}

export function WaitlistForm({ ctaSource }: WaitlistFormProps) {
  const [status, setStatus] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus('submitting');

    const sessionData = getSessionData(); // Collected in-memory throughout visit

    const res = await fetch(WAITLIST_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, cta_source: ctaSource, session_data: sessionData }),
    });

    setStatus(res.ok ? 'success' : 'error');
  };

  if (status === 'success') {
    return <p className="font-inter text-ivory text-sm tracking-[0.2em] uppercase">You're on the list.</p>;
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
      <input name="name" value={name} onChange={e => setName(e.target.value)} placeholder="Name" required />
      <input name="email" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Email" required />
      <button type="submit" className="btn-primary" disabled={status === 'submitting'}>
        <span>{status === 'submitting' ? 'Joining...' : 'Request Access'}</span>
      </button>
    </form>
  );
}
```

### Pattern 2: Session Analytics Collector

**What:** In-memory session tracker using IntersectionObserver for section visibility and performance.now() for timing. Never persisted until form submit.
**When to use:** Every page load. Data is only sent with the waitlist POST.
**Example:**

```typescript
// useSessionTracker.ts
interface SessionData {
  sections_viewed: string[];
  time_on_page_ms: number;
  cta_source: string;
  utm_params: Record<string, string>;
  referrer: string;
  device_type: "mobile" | "tablet" | "desktop";
  viewport: { width: number; height: number };
}

export function useSessionTracker() {
  const dataRef = useRef<SessionData>({
    sections_viewed: [],
    time_on_page_ms: 0,
    cta_source: "",
    utm_params: Object.fromEntries(new URLSearchParams(window.location.search)),
    referrer: document.referrer,
    device_type:
      window.innerWidth < 768
        ? "mobile"
        : window.innerWidth < 1024
          ? "tablet"
          : "desktop",
    viewport: { width: window.innerWidth, height: window.innerHeight },
  });
  const startTime = useRef(performance.now());

  // IntersectionObserver for section tracking
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const id = entry.target.getAttribute("data-section");
            if (id && !dataRef.current.sections_viewed.includes(id)) {
              dataRef.current.sections_viewed.push(id);
            }
          }
        });
      },
      { threshold: 0.3 },
    );
    document
      .querySelectorAll("[data-section]")
      .forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const getSessionData = () => ({
    ...dataRef.current,
    time_on_page_ms: Math.round(performance.now() - startTime.current),
  });

  return { getSessionData };
}
```

### Pattern 3: Lambda Waitlist Endpoint

**What:** Single AWS Lambda function handling POST requests for waitlist signups.
**When to use:** The sole backend component of Phase 1.
**Example:**

```typescript
// lambda/waitlist.ts
import { Client } from "pg";

export const handler = async (event: any) => {
  // CORS headers
  const headers = {
    "Access-Control-Allow-Origin": "https://example.com",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };

  if (event.requestContext?.http?.method === "OPTIONS") {
    return { statusCode: 204, headers };
  }

  const { name, email, cta_source, session_data } = JSON.parse(event.body);

  // Basic validation
  if (!name || !email || !email.includes("@")) {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ error: "Invalid input" }),
    };
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  try {
    await client.query(
      `INSERT INTO waitlist (name, email, cta_source, session_data, created_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (email) DO UPDATE SET
         name = EXCLUDED.name,
         cta_source = EXCLUDED.cta_source,
         session_data = EXCLUDED.session_data,
         updated_at = NOW()`,
      [name, email, cta_source, JSON.stringify(session_data)],
    );
    return { statusCode: 200, headers, body: JSON.stringify({ ok: true }) };
  } finally {
    await client.end();
  }
};
```

### Pattern 4: Smooth Scroll Navigation

**What:** Navbar "Request Access" button uses native `scrollIntoView` to scroll to the Hero form. CSS `scroll-behavior: smooth` is already set in index.css.
**When to use:** D-04 (Navbar CTA), any footer links pointing to sections.
**Example:**

```typescript
// In vault/Navbar.tsx — update the CTA button
<button
  onClick={() => document.getElementById('waitlist-hero')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
  className="..."
>
  Request Access
</button>
```

### Anti-Patterns to Avoid

- **Over-engineering the form:** Do NOT use React Hook Form or Zod for a 2-field form. useState is sufficient. Those libraries are in sterling-portfolio, not standard-website.
- **Adding a router:** The site is a single-page scroll. No React Router needed. No `/thanks` route (deferred per CONTEXT.md).
- **Third-party analytics scripts:** D-09 explicitly forbids third-party analytics. All tracking is first-party and conversion-gated.
- **Connection pooling in Lambda:** For low-volume waitlist signups, creating a new `pg` connection per invocation is fine. Do not add PgBouncer or connection pooling complexity.
- **Modals for forms:** D-04/D-05 explicitly require inline forms, not modals.

## Don't Hand-Roll

| Problem          | Don't Build                          | Use Instead                                           | Why                                                                  |
| ---------------- | ------------------------------------ | ----------------------------------------------------- | -------------------------------------------------------------------- |
| Email validation | Regex parser                         | HTML5 `type="email"` + basic server check             | Browser validation handles 95% of cases. Server-side checks the rest |
| CORS             | Manual header injection              | Lambda Function URL built-in CORS config              | AWS handles preflight OPTIONS automatically when configured          |
| Scroll tracking  | Scroll event listeners with debounce | IntersectionObserver API                              | Native API, zero dependencies, performant, no scroll jank            |
| Form submission  | XMLHttpRequest or axios              | Native `fetch` API                                    | No dependencies needed. React 19 project, fetch is standard          |
| Smooth scrolling | JavaScript scroll animation library  | CSS `scroll-behavior: smooth` + `scrollIntoView`      | Already set in index.css. Native browser support is sufficient       |
| UUID generation  | Custom ID function                   | `crypto.randomUUID()` or Postgres `gen_random_uuid()` | Built into both browser and Postgres                                 |

## Common Pitfalls

### Pitfall 1: WEB-06 Debug Border Is Not Visible in TheFinal

**What goes wrong:** Spending time debugging `portfolio/Navbar.tsx:9` red border when TheFinal uses `vault/Navbar.tsx`.
**Why it happens:** WEB-06 references `portfolio/Navbar.tsx` but TheFinal imports from `vault/Navbar`. The red border only appears if someone switches `ACTIVE_PRESET` to "portfolio".
**How to avoid:** Remove the `border: "2px solid red"` from portfolio/Navbar.tsx for code hygiene, but do NOT treat this as a production blocker. Verify by checking TheFinal.tsx imports (line 6: `import Navbar from "./vault/Navbar"`).
**Warning signs:** Wasting time on visual debugging for a component not in the render tree.

### Pitfall 2: Commented-Out Debug Borders in TheFinal.tsx

**What goes wrong:** Missing the commented-out debug borders in TheFinal.tsx (lines 21-37) that could accidentally be uncommented.
**Why it happens:** TheFinal.tsx has wrapped every section in commented-out `<div style={{ border: "2px solid [color]" }}>` tags.
**How to avoid:** Remove all commented-out debug border wrappers during the finalization pass.
**Warning signs:** Yellow, lime, blue, magenta, orange, green borders appearing when someone edits TheFinal.tsx.

### Pitfall 3: GSAP SplitText License

**What goes wrong:** GSAP SplitText is a Club plugin (paid). If the project does not have a GSAP Club license, SplitText will not work in production builds downloaded from npm.
**Why it happens:** The project imports `SplitText` from `gsap/SplitText` in App.tsx and uses it in brief/Philosophy.tsx. It currently works because GSAP was likely installed via the Club zip, not npm.
**How to avoid:** Verify the GSAP installation source. If using Club plugins, ensure the license covers production use. If not licensed, replace SplitText with manual word-splitting logic or remove the word-by-word animation.
**Warning signs:** SplitText import errors or empty animations in production.

### Pitfall 4: GoDaddy SPA Routing Without .htaccess

**What goes wrong:** Direct URL access to anything other than `/` returns a 404 on GoDaddy.
**Why it happens:** SPAs need all routes to serve index.html. GoDaddy cPanel uses Apache, which needs .htaccess rewrite rules.
**How to avoid:** Include a `.htaccess` file in the dist/ output:

```apache
RewriteEngine On
RewriteBase /
RewriteRule ^index\.html$ - [L]
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME} !-d
RewriteRule . /index.html [L]
```

**Warning signs:** 404 errors on page refresh (though this site is a single scroll page, so less critical).

### Pitfall 5: Lambda Cold Start on First Waitlist Submit

**What goes wrong:** First form submission takes 3-5 seconds due to Lambda cold start + DB connection setup.
**Why it happens:** Lambda functions that haven't been invoked recently need to initialize the runtime.
**How to avoid:** Set the form to "submitting" state immediately (show "Joining..." text). The user sees feedback instantly even if the backend takes a few seconds. Optionally, use Lambda provisioned concurrency ($) or a warm-up ping.
**Warning signs:** User clicks submit, nothing happens for several seconds, user clicks again (duplicate submissions).

### Pitfall 6: Unsplash Images in TheFinal Build (WEB-07)

**What goes wrong:** Treating WEB-07 as blocked because the image decision is deferred.
**Why it happens:** CONTEXT.md defers the asset strategy (C1-C5). But WEB-07 still needs to be addressed somehow.
**How to avoid:** The two Unsplash images in TheFinal's component tree are: (1) `standard/Hero.tsx` line 5 -- full hero background, and (2) `brief/Philosophy.tsx` line 7 -- a barely-visible texture at 7% opacity. For the texture, replacing with a CSS gradient or removing entirely is trivial. For the hero, a typographic/abstract approach (C4) or keeping the Unsplash image temporarily (C5) are both valid per the CONTEXT.md recommendation.
**Warning signs:** Blocking the entire phase on an image decision that was explicitly deferred.

### Pitfall 7: Vault Navbar Has Commented-Out Debug Border Too

**What goes wrong:** Missing the commented-out `// border: "2px solid red"` on vault/Navbar.tsx line 23.
**Why it happens:** It's commented out (not active) but exists in the production navbar code.
**How to avoid:** Remove it during cleanup.
**Warning signs:** Accidentally uncommented during editing.

## Code Examples

### Existing Brand Tokens (tailwind.config.js)

```javascript
// Source: marketing-website/code/tailwind.config.js
colors: {
  midnight: '#121212',
  charcoal: '#232323',
  ash: '#2E2E2E',
  smoke: '#383838',
  ivory: '#EFECE7',
  silver: '#DEDEDE',
  stone: '#A39C8F',
}
fontFamily: {
  playfair: ['"Playfair Display"', 'serif'],
  scheherazade: ['"Scheherazade New"', 'serif'],
  'zen-antique': ['"Zen Antique"', 'serif'],
  inter: ['Inter', 'sans-serif'],
  system: ['ui-sans-serif', 'system-ui', 'sans-serif'],
}
```

### Existing CTA Button Style (index.css)

```css
/* Source: marketing-website/code/src/index.css:49-90 */
.btn-primary {
  background: var(--charcoal);
  border: 1px solid var(--ivory);
  color: var(--ivory);
  font-family: "Inter", sans-serif;
  font-size: 11px;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  padding: 14px 32px;
  border-radius: 0;
  /* Hover: Ivory fill slides up, text inverts to midnight */
}
```

### TheFinal Component Assembly (TheFinal.tsx)

```typescript
// Source: marketing-website/code/src/presets/TheFinal.tsx
// This is the canonical build. Imports:
import Navbar from "./vault/Navbar"; // NOT portfolio/Navbar
import Hero from "./standard/Hero"; // Has Unsplash hero image
import Features from "./standard/Features"; // Interactive 3-card grid
import Philosophy from "./brief/Philosophy"; // Has Unsplash texture (7% opacity)
import Protocol from "./standard/Protocol"; // 3-step sticky scroll
import Pricing from "./standard/Pricing"; // Single $895/year card
import Footer from "./portfolio/Footer"; // Has issuing-bank disclaimer
```

### Input Field Styling (match brand)

```typescript
// New pattern -- form inputs should match the brand's dark aesthetic
// Based on visual-identity.md: no pure white, no accent colors, sharp corners
<input
  className="bg-charcoal border border-ash text-ivory font-inter text-sm px-4 py-3
             placeholder:text-stone/50 placeholder:uppercase placeholder:tracking-[0.15em] placeholder:text-xs
             focus:border-stone focus:outline-none transition-colors duration-200"
  style={{ borderRadius: 0 }}
/>
```

### Waitlist Database Schema

```sql
CREATE TABLE waitlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  cta_source VARCHAR(20) NOT NULL, -- 'hero' | 'closing'
  session_data JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ
);

CREATE INDEX idx_waitlist_email ON waitlist(email);
CREATE INDEX idx_waitlist_created_at ON waitlist(created_at);
```

## State of the Art

| Old Approach              | Current Approach          | When Changed                | Impact                                                                                                 |
| ------------------------- | ------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------ |
| API Gateway + Lambda      | Lambda Function URLs      | 2022 (GA)                   | Zero cost for simple endpoints. Built-in CORS. No API Gateway needed for single-function microservices |
| Scroll event listeners    | IntersectionObserver      | Widely supported since 2019 | Native API, no dependencies, no scroll jank. Perfect for section visibility tracking                   |
| Third-party form services | Native fetch + serverless | Ongoing trend               | Full data ownership, no vendor lock-in, GDPR-friendly                                                  |

**Deprecated/outdated:**

- Mailchimp embed forms: Heavy, adds tracking scripts, violates D-09 (no third-party analytics)
- Google Analytics for waitlist tracking: Violates D-09, requires cookie banner, data not owned

## Open Questions

1. **GSAP Club License Status**
   - What we know: The project uses SplitText (a Club/paid plugin) in brief/Philosophy.tsx
   - What's unclear: Whether the project has an active GSAP Club license for production use
   - Recommendation: Check the gsap installation. If installed from npm public registry, SplitText will be a stub. If from Club zip, verify license. If unlicensed, replace the SplitText animation with a manual approach

2. **WEB-07 Image Replacement Strategy**
   - What we know: Two Unsplash URLs in TheFinal build. Decision deferred per CONTEXT.md (C4 or C5 recommended for v1)
   - What's unclear: Whether to proceed with C4 (typographic/abstract) or C5 (keep Unsplash) for this phase
   - Recommendation: Plan should include a task to address this but allow either C4 or C5. The brief/Philosophy texture at 7% opacity could be replaced with a CSS noise/gradient with zero visual impact. The Hero image is the main decision point

3. **PostgreSQL Provisioning**
   - What we know: D-01 specifies Lambda -> Postgres. Future phases (Phase 2+) will use AWS Aurora
   - What's unclear: Whether to provision Aurora now (more expensive, future-proof) or use a simpler Postgres (Neon free tier, RDS free tier) and migrate later
   - Recommendation: Use Neon free tier or RDS free tier for the waitlist. One table, low volume. Migrating a single table to Aurora when Phase 2 provisions it is trivial

4. **Vite Base Path for GoDaddy**
   - What we know: GoDaddy cPanel serves from public_html. Vite defaults to base: '/'
   - What's unclear: Whether the domain root maps directly to public_html or a subdirectory
   - Recommendation: Verify GoDaddy cPanel document root. If public_html, default Vite config works. If subdirectory, set `base` in vite.config.ts

## Environment Availability

| Dependency          | Required By        | Available          | Version | Fallback              |
| ------------------- | ------------------ | ------------------ | ------- | --------------------- |
| Node.js             | Build + Lambda     | Yes                | 22.14.0 | --                    |
| npm                 | Package management | Yes                | 10.9.2  | --                    |
| AWS CLI             | Lambda deployment  | Needs verification | --      | Manual console deploy |
| PostgreSQL (remote) | Waitlist storage   | Needs provisioning | --      | Beehiiv (D-01-F)      |
| GoDaddy cPanel      | Hosting            | Yes (existing)     | --      | --                    |

**Missing dependencies with no fallback:**

- None -- all critical dependencies are available or have explicit fallbacks (D-01-F)

**Missing dependencies with fallback:**

- AWS CLI: If not installed locally, Lambda can be deployed via AWS Console UI. Not ideal but functional
- PostgreSQL: Needs to be provisioned (Neon, RDS, or similar). Fallback is Beehiiv per D-01-F

## Validation Architecture

### Test Framework

| Property           | Value                                                      |
| ------------------ | ---------------------------------------------------------- |
| Framework          | No test framework currently configured in standard-website |
| Config file        | None -- needs Wave 0 setup                                 |
| Quick run command  | TBD after framework selection                              |
| Full suite command | TBD after framework selection                              |

### Phase Requirements -> Test Map

| Req ID | Behavior                           | Test Type          | Automated Command                                   | File Exists? |
| ------ | ---------------------------------- | ------------------ | --------------------------------------------------- | ------------ |
| WEB-01 | Landing page renders all sections  | smoke / manual     | Manual viewport check                               | No -- Wave 0 |
| WEB-02 | Waitlist form submits name + email | unit + integration | Test form component + mock fetch                    | No -- Wave 0 |
| WEB-03 | Submissions stored in DB           | integration        | Test Lambda handler with mock DB                    | No -- Wave 0 |
| WEB-04 | Site deployed at example.com      | manual             | `curl -s https://example.com`                      | No -- manual |
| WEB-05 | TheFinal is sole production build  | unit               | Assert App renders TheFinal, no preset switcher     | No -- Wave 0 |
| WEB-06 | No debug red border                | unit               | Assert portfolio/Navbar has no border style         | No -- Wave 0 |
| WEB-07 | No Unsplash placeholders           | grep/lint          | `grep -r "unsplash" src/presets/` returns 0 results | No -- script |

### Sampling Rate

- **Per task commit:** Visual inspection (dev server) + grep for debug artifacts
- **Per wave merge:** Full manual viewport audit (desktop + mobile) + form submission test
- **Phase gate:** All sections render, form submits successfully to live endpoint, no debug artifacts

### Wave 0 Gaps

- [ ] Vitest setup: `npm install -D vitest @testing-library/react @testing-library/jest-dom jsdom` + vitest.config.ts
- [ ] Basic smoke test: TheFinal renders without errors
- [ ] Form component test: WaitlistForm renders, validates, submits
- [ ] Lambda handler test: Validates input, returns correct responses
- [ ] Lint rule or script: grep for Unsplash URLs and debug border patterns

## Sources

### Primary (HIGH confidence)

- Codebase inspection: TheFinal.tsx, vault/Navbar.tsx, standard/Hero.tsx, brief/Philosophy.tsx, standard/Protocol.tsx, standard/Pricing.tsx, portfolio/Footer.tsx, portfolio/Navbar.tsx, App.tsx, index.css, tailwind.config.js, package.json
- Brand documents: brand-voice.md, visual-identity.md (from `<brand docs>/`)
- AWS Lambda Function URLs: [Official AWS docs](https://docs.aws.amazon.com/lambda/latest/dg/urls-configuration.html) - CORS configuration, deployment
- Vite Static Deploy: [Official Vite guide](https://vite.dev/guide/static-deploy)

### Secondary (MEDIUM confidence)

- GoDaddy cPanel deployment: Multiple verified guides for Vite React SPA deployment via cPanel File Manager
- IntersectionObserver for analytics: [MDN Web Docs](https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API) - native API, well-documented

### Tertiary (LOW confidence)

- GSAP Club license implications: Based on general GSAP licensing knowledge. Specific project license status unverified

## Metadata

**Confidence breakdown:**

- Standard stack: HIGH - All libraries already installed and in use. No new frontend dependencies needed
- Architecture: HIGH - Patterns are straightforward (form component, fetch POST, Lambda handler, IntersectionObserver)
- Pitfalls: HIGH - Identified from direct codebase inspection (debug borders, Unsplash URLs, component tree verification)
- Deployment: MEDIUM - GoDaddy cPanel is standard but needs verification of document root path
- Serverless backend: MEDIUM - Lambda Function URLs are well-documented but provisioning PostgreSQL is a decision point

**Research date:** 2026-03-23
**Valid until:** 2026-04-22 (30 days -- stable technologies, no fast-moving dependencies)
