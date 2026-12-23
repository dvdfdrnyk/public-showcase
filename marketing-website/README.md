[Showcase](../README.md) › **Marketing website**

Overview · [Code](code/) · [How it's built: the technical deep dive](PROJECT-DETAILS.md) · [Planning: the agentic workflow's phase docs](PLANNING.md)

# 23 Street marketing website

**Live:** <https://davidfedornyak-23street-site.vercel.app>

The marketing site for the Standard Card, 23 Street's portfolio-backed credit card. I built it in
React with a three.js render of the card, made to ISO specification from the real design that went to
the card manufacturer.

This is an **archived portfolio copy**. 23 Street is no longer operating, so the site carries a
banner saying so. The waitlist form still runs its full flow and animations, but nothing is sent
anywhere: every submit resolves in the browser and a notice explains it. The pages are marked
`noindex`.

## At a glance

![Diagram of how the site is built and served: the React app, an offline normal-map bake and self-hosted fonts go through a Vite build with two performance plugins and a CSP check, Vercel serves the static files with security headers, and the browser loads the three.js card scene; the waitlist forms send nothing in this copy](docs/architecture.svg)

## What to look at

- **The card scene:** a three.js / React Three Fiber render of the physical card, in
  `code/src/components/CardScene.tsx`.
- **Performance work**, measured in Chrome DevTools traces:
  - largest contentful paint cut by 14% and transfer size by 23%
  - card texture samples cut by 80% with a composite normal map baked offline instead of computed
    in the browser (the bake tool is `code/dev-tools/_bake-engraving-normal.html`)
  - self-hosted fonts that removed 2.43 seconds from the critical path
- **Two hand-written Vite performance plugins** in `code/vite.config.ts`, plus a build-time CSP
  check (`checkCspScriptHashes`):
  - `preloadDynamicChunk`, which preloads the 3D chunks early
  - `inlineEntryCss`, which inlines the entry stylesheet
- **Motion:** GSAP and Lenis smooth scrolling.
- **Search and AI discovery:** hand-written [`llms.txt`](code/public/llms.txt) and
  [`llms-full.txt`](code/public/llms-full.txt) with a synonym chain across five phrasings of the
  product, four JSON-LD entity types in `code/index.html` (commented out on this copy), and a
  crawler allowlist in [`robots.txt`](code/public/robots.txt) (also commented out on this copy).

## How to demo

How each piece works and which file it lives in: [How it's built: the technical deep dive](PROJECT-DETAILS.md).

**On the live site**
- **The card:** once the headline finishes, the card fades in. Move the mouse and it tilts toward
  the cursor; stop for a moment and it settles into a slow sway. Resize the window or zoom the
  browser and the card keeps its place and scales with the page.
- **Scrolling:** the background color shifts between sections, the feature cards animate, and How
  It Works pins in place while its three steps play.
- **The waitlist:** enter any name and email in the hero form (or the one at the bottom) and submit.
  The full flow runs: the check-mark animation, "You're on the list.", then the optional details
  form. A notice near the bottom of the screen says the waitlist is closed and nothing was sent. In
  this copy no request leaves the browser. The browser remembers the submit, so a reload shows the success state; to see
  the form again, clear the site's data or run `localStorage.removeItem("23_waitlist_submitted")` in
  the console.
- **The archived-copy markers:** the banner at the bottom of every page, the `noindex` robots tag in
  the page source, and the `X-Robots-Tag: noindex, nofollow` response header in DevTools' Network
  tab.
- **Other pages:** Disclosures in the navbar, and the footer links to `llms.txt`, `llms-full.txt`,
  `sitemap.xml` and `robots.txt`.

**The performance work**
- Open DevTools' Network tab and reload: the background, the card textures and the two hero fonts
  are requested straight from the HTML, every font comes from the site itself, and there is no
  separate stylesheet request.
- View the page source to see the Vite plugins' output: the inlined `<style>` block and the
  `modulepreload` links for the 3D chunks at the end of `<head>`.
- The figures above were measured under 4x CPU throttling on Fast 4G. To compare, record a page load
  in DevTools' Performance panel with the same settings.

**Locally** (see [Run it](#run-it))
- The start script runs the dev server, where the site and the waitlist behave as they do live. The
  hand-written Vite plugins run only in production builds: run `npm run build`, then `npm run preview`, and
  look at `dist/index.html`. The preview server also sends the live site's security headers from
  `code/vercel.json`, the Content Security Policy included.
- The normal-map bake tool runs in the browser from the dev server; the steps are in
  [`code/dev-tools/README.md`](code/dev-tools/README.md).

## Tech stack

React 19, TypeScript, Vite 7, three.js with React Three Fiber and drei, GSAP, Lenis, Tailwind CSS,
React Router. Vercel hosts this copy (`code/vercel.json`). The production site was served from AWS
for a time: CloudFront on a private S3 origin, from the
[cloud platform's website stack](../cloud-platform/PROJECT-DETAILS.md).

## Run it

**Requires** [Node.js](https://nodejs.org) 20.19 or newer.

From this project's `code/` folder:

| Your system | Run |
|---|---|
| **Windows** | `.\start.cmd` in PowerShell, `start.cmd` in Command Prompt, or double-click `start.cmd` |
| **macOS / Linux** | `./start.sh` (if you see "permission denied", run `chmod +x start.sh` once, or use `sh start.sh`) |

**What the script does:**
- Both scripts run the same two commands: `npm install` then `npm run dev`. You can also type
  those yourself.
- The first run takes a minute or two to install dependencies.
- The site is then served at <http://localhost:5173>; open that address in a browser.
- Press `Ctrl+C` in the terminal to stop it.

Tested on Windows, macOS and Linux by the repo's GitHub Actions smoke test.

## What's in `code/`

| Path | What it is |
|---|---|
| `src/` | The app: layout, sections, the card scene, the waitlist flow |
| `public/` | Fonts, card textures, backgrounds, `llms.txt`, `sitemap.xml`, `robots.txt` |
| `dev-tools/` | Offline tools used during the build: the normal-map bake and an image resizer |
| `vite.config.ts` | Build config, including the two performance plugins and the CSP check added for this copy |
| `vercel.json` | Hosting config: SPA routing, security headers, `noindex` header, long-term asset caching |

---

**Related:** [Cloud platform](../cloud-platform/README.md) (its website stack)

[Showcase](../README.md) › **Marketing website**
