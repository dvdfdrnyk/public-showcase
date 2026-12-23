/**
 * Small scripts the root layout runs in <head>, before the first paint
 * (v2.0.10 batch 6, row 10 and B6a). Each is a plain string, so it runs
 * without React and before any bundle; each catches its own errors. The
 * app's CSP allows inline scripts (lib/security-headers.ts).
 *
 * Pure: no React and no `'use client'`, so the layout and the tests import it.
 */

/** The cookie that holds the Projects view (ProjectsPageClient writes it). */
export const VIEW_MODE_COOKIE = 'project-view-mode';

/** The three Projects views. */
export const VIEW_MODES = ['grid', 'table', 'list'] as const;
export type ProjectsViewMode = (typeof VIEW_MODES)[number];

/**
 * Copies the Projects view in the cookie to `<html data-view>`, so the
 * Projects skeleton draws that view from its first paint (globals.css
 * `.sk-view-*`). Without the cookie nothing is set and the skeleton draws the
 * grid. Read here rather than with cookies() in loading.tsx, which would make
 * the loading state dynamic.
 */
export const VIEW_MODE_SCRIPT =
  "try{var m=/(?:^|; )project-view-mode=(grid|table|list)(?:;|$)/.exec(document.cookie);if(m)document.documentElement.setAttribute('data-view',m[1])}catch(e){}";

/** Keeps `<html data-view>` in step when the view changes in the page. */
export function setDocumentViewMode(mode: ProjectsViewMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-view', mode);
}

/** Set in localStorage once Playfair has loaded in this browser: it's cached. */
export const DISPLAY_FONT_CACHED_KEY = 'teamsync-display-font';

/**
 * B6a (round 4): Playfair text draws at once in its metric-matched fallback,
 * then crossfades to Playfair over 200 ms (globals.css `.pf-swap`). This sets
 * `<html data-pf>`:
 * - `instant` when Playfair is already loaded, was loaded in this browser
 *   before (cached: it arrives with the first paint), arrives before the
 *   first paint, or can't be checked: the Playfair layer shows directly and
 *   nothing crossfades;
 * - `ready` when it arrives after the first paint: the crossfade runs.
 * If the font fails to load the Playfair layer still shows, drawn in its own
 * fallback, so the text never goes missing.
 *
 * `face` is next/font's family name for Playfair (the first name in
 * `playfairDisplay.style.fontFamily`), quoted as CSS writes it.
 */
export function displayFontScript(face: string): string {
  const name = face.trim().replace(/^["']|["']$/g, '');
  const font = JSON.stringify(`400 1em ${face}`);
  return (
    '(function(){var h=document.documentElement,f=document.fonts,font=' +
    font +
    ',name=' +
    JSON.stringify(name) +
    ',key=' +
    JSON.stringify(DISPLAY_FONT_CACHED_KEY) +
    ';function set(v){if(!h.hasAttribute("data-pf"))h.setAttribute("data-pf",v)}' +
    'function painted(){try{return performance.getEntriesByType("paint").length>0}catch(e){return true}}' +
    // The face is known once the stylesheet that declares it has loaded.
    'function known(){var k=false;f.forEach(function(x){if(String(x.family).replace(/^["\']|["\']$/g,"")===name)k=true});return k}' +
    'function start(){if(!known()||f.check(font)){set("instant");return}' +
    'f.load(font).then(function(l){if(l&&l.length){try{localStorage.setItem(key,"1")}catch(e){}}' +
    'set(painted()?"ready":"instant")},function(){set("instant")})}' +
    'try{if(!f||typeof f.load!=="function"||typeof f.check!=="function"||typeof f.forEach!=="function"){set("instant");return}' +
    'try{if(localStorage.getItem(key)==="1")set("instant")}catch(e){}' +
    'if(known()||document.readyState!=="loading")start();' +
    'else document.addEventListener("DOMContentLoaded",function(){try{start()}catch(e){set("instant")}})' +
    '}catch(e){set("instant")}})();'
  );
}

/**
 * Splits next/font's `style.fontFamily` ("'Face', 'Face Fallback'") into the
 * face and its fallback. The fallback is the metric-matched one next/font
 * generates (Arial with size-adjust and ascent/descent overrides).
 */
export function splitFontFamily(fontFamily: string): { face: string; fallback: string } {
  const parts = fontFamily
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const face = parts[0] ?? 'serif';
  return { face, fallback: parts[1] ?? face };
}
