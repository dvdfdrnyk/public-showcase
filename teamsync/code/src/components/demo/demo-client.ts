'use client';

import { useSyncExternalStore } from 'react';

/**
 * Whether the page is the demo copy's, on the client. One shared build serves
 * both copies, so this is read at request time: the root layout marks
 * `<html data-demo="1">` on pages it renders in the demo copy, and on pages
 * prerendered at build time a script does it from the demo cookie before
 * they paint (lib/demo.ts DEMO_COOKIE_SCRIPT).
 */
export function isDemoClient(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.demo === '1';
}

const noSubscription = () => () => undefined;

/** isDemoClient as a hook; `serverFlag` is what the server rendered with. */
export function useIsDemo(serverFlag = false): boolean {
  return useSyncExternalStore(noSubscription, isDemoClient, () => serverFlag);
}

export const DEMO_TOAST_EVENT = 'teamsync:demo-toast';

/** Shows `message` in the demo's own toast spot (components/demo/DemoToasts.tsx). */
export function showDemoToast(message: string): void {
  window.dispatchEvent(new CustomEvent<string>(DEMO_TOAST_EVENT, { detail: message }));
}
