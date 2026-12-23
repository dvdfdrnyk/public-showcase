/**
 * Row 10's route-level crossfade (v2.0.10 batch 6): which route's skeleton
 * was really drawn.
 *
 * Next.js removes a route's loading.tsx the moment the page arrives, so the
 * page carries a copy of the skeleton (the ghost) that fades out over the
 * content (globals.css `.sk-ghost`). The ghost must show only when the
 * skeleton was drawn, never on a load that wasn't delayed. The skeleton marks
 * `<html data-sk-shown="<route>">` once it reaches a frame:
 * - on a full load, by an inline script in its server HTML (it runs while
 *   the page streams, before any bundle);
 * - on an in-app page change, from its mount effect (SkeletonShownMarker).
 * The mark is cleared shortly after the skeleton goes, once the ghost's
 * 120 ms fade has played.
 *
 * Pure: no React and no `'use client'`.
 */
import { DURATION } from './motion';

/** The routes with a loading.tsx skeleton and a ghost (globals.css lists the same). */
export const SKELETON_ROUTES = ['projects', 'project', 'inbox', 'team'] as const;
export type SkeletonRoute = (typeof SKELETON_ROUTES)[number];

export const SK_SHOWN_ATTR = 'data-sk-shown';

/** How long after the skeleton goes the mark is kept: the ghost's fade, plus a margin. */
export const SK_SHOWN_CLEAR_MS = DURATION.crossfade + 80;

/**
 * The full-load mark: runs where it is parsed, just after the skeleton's
 * element, and marks the route once the page has painted with the skeleton
 * in it: each frame, while the skeleton is still in the page, it checks for
 * the browser's first-paint entry (a frame can run before anything is
 * painted, e.g. while the page is still being parsed). If the page arrives
 * first, the skeleton was never drawn and nothing is marked.
 */
export function skeletonShownScript(route: SkeletonRoute): string {
  return (
    '(function(){var s=document.currentScript,el=s&&s.previousElementSibling;' +
    'if(!el||typeof requestAnimationFrame!=="function")return;' +
    'function painted(){try{return performance.getEntriesByType("paint").length>0}catch(e){return true}}' +
    '(function tick(){requestAnimationFrame(function(){if(!el.isConnected)return;' +
    'if(painted())document.documentElement.setAttribute(' +
    JSON.stringify(SK_SHOWN_ATTR) +
    ',' +
    JSON.stringify(route) +
    ');else tick()})})()})();'
  );
}

/** Whether the browser has painted the page yet (its first-paint entry). */
export function pagePainted(): boolean {
  try {
    return performance.getEntriesByType('paint').length > 0;
  } catch {
    return true;
  }
}

export function markSkeletonShown(route: SkeletonRoute): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute(SK_SHOWN_ATTR, route);
}

/** Clears the mark if it is still this route's. */
export function clearSkeletonShown(route: SkeletonRoute): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (root.getAttribute(SK_SHOWN_ATTR) === route) root.removeAttribute(SK_SHOWN_ATTR);
}

// ─── D2 (v2.0.11): the rows that fit ─────────────────────────────────────

/**
 * Marks one item of a skeleton's list (a card, a table row, a member, an
 * issue, a task) by a key that is the same in every copy of that skeleton
 * (the route's, its ghost, a swap), and only there.
 */
export const SK_FIT_ATTR = 'data-sk-fit';

/** The id of the `<style>` in `<head>` that hides the items past the fold. */
export const SK_FIT_STYLE_ID = 'sk-fit';

/**
 * D2 (v2.0.11, "Cap the rows at what fits the viewport"): a skeleton draws
 * only the items that start above the bottom of the viewport, so it shows
 * what fits plus at most one partial item, and none wholly below the fold.
 *
 * Each drawn item (`[data-sk-fit]`) is measured with every item shown; one
 * whose top (in the page, as scrolled to the top) is at or below the
 * viewport's height is hidden by a rule in one `<style id="sk-fit">`. The
 * items above it keep their places, so a drawn item still sits exactly where
 * its content will. Items that aren't drawn now (another Projects view, a
 * ghost that hasn't shown) keep their last answer, so a route skeleton's
 * ghost hides the same items. Nothing on the skeleton's own elements
 * changes, so hydration sees what the server sent.
 *
 * It runs where the skeleton is parsed (SKELETON_FIT_SCRIPT, before the
 * first paint of a full load) and when it mounts (SkeletonFit, before the
 * paint of an in-app page change).
 */
export function fitSkeletons(doc: Document = document, win: Window = window): void {
  const head = doc.head;
  if (!head) return;
  let style = doc.getElementById(SK_FIT_STYLE_ID);
  if (!style) {
    style = doc.createElement('style');
    style.id = SK_FIT_STYLE_ID;
    head.appendChild(style);
  }
  const hidden = new Set((style.getAttribute('data-hidden') ?? '').split(' ').filter(Boolean));
  // Every item shown while measuring.
  style.textContent = '';
  const fold = win.innerHeight;
  const scrolled = win.scrollY || 0;
  const items = doc.querySelectorAll(`[${SK_FIT_ATTR}]`);
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.getClientRects().length === 0) continue;
    const key = item.getAttribute(SK_FIT_ATTR) ?? '';
    if (item.getBoundingClientRect().top + scrolled >= fold) hidden.add(key);
    else hidden.delete(key);
  }
  const keys = Array.from(hidden).sort();
  style.setAttribute('data-hidden', keys.join(' '));
  style.textContent = keys.length
    ? `${keys.map((key) => `[${SK_FIT_ATTR}="${key}"]`).join(',')}{display:none!important}`
    : '';
}

/**
 * `fitSkeletons` as an inline script, run where a skeleton is parsed, before
 * any bundle. The same steps, in plain ES5 (lib/skeleton.test.ts runs both on
 * one page and compares them).
 */
export const SKELETON_FIT_SCRIPT =
  '(function(){try{var d=document,w=window,h=d.head;if(!h)return;' +
  'var s=d.getElementById(' + JSON.stringify(SK_FIT_STYLE_ID) + ');' +
  'if(!s){s=d.createElement("style");s.id=' + JSON.stringify(SK_FIT_STYLE_ID) + ';h.appendChild(s)}' +
  'var hid={},old=(s.getAttribute("data-hidden")||"").split(" "),i;' +
  'for(i=0;i<old.length;i++)if(old[i])hid[old[i]]=1;' +
  's.textContent="";' +
  'var fold=w.innerHeight,sc=w.scrollY||0,items=d.querySelectorAll("[' + SK_FIT_ATTR + ']");' +
  'for(i=0;i<items.length;i++){var it=items[i];if(!it.getClientRects().length)continue;' +
  'var k=it.getAttribute("' + SK_FIT_ATTR + '")||"";' +
  'if(it.getBoundingClientRect().top+sc>=fold)hid[k]=1;else delete hid[k]}' +
  'var keys=[];for(var key in hid)keys.push(key);keys.sort();' +
  's.setAttribute("data-hidden",keys.join(" "));' +
  'var sel=[];for(i=0;i<keys.length;i++)sel.push(\'[' + SK_FIT_ATTR + '="\'+keys[i]+\'"]\');' +
  's.textContent=sel.length?sel.join(",")+"{display:none!important}":""' +
  '}catch(e){}})();';
