/**
 * Client-side Cache Storage hygiene for the Serwist service worker.
 *
 * The SW's runtime caches (`pages`, `pages-rsc`, `pages-rsc-prefetch`,
 * `others`, …) hold AUTHENTICATED response bodies — rendered HTML and RSC
 * payloads for the signed-in user — with retention up to 24h. Logging out
 * clears the JWT cookie but, without this helper, those bodies stay readable
 * in Cache Storage on a shared machine. Callers invoke this on every logout
 * path BEFORE redirecting to /login.
 *
 * The precache (`serwist-precache-*`) is intentionally kept: it only holds
 * public immutable build assets, and dropping it would force a full
 * re-precache on the next visit for no privacy gain.
 */
export async function clearSwRuntimeCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => !key.includes('precache'))
        .map((key) => caches.delete(key)),
    );
  } catch {
    // Best-effort — a Cache Storage failure must never block the logout flow.
  }
}
