import type { RouteMatchCallback, RouteMatchCallbackOptions, RuntimeCaching } from 'serwist';

/**
 * Narrow a service-worker runtime route to same-origin requests.
 *
 * The service worker runs under the CSP of the response that served /sw.js,
 * the page policy (lib/security-headers.ts), whose `connect-src` is 'self'. A
 * route that matches a cross-origin request makes the worker fetch it, and that
 * fetch is checked against `connect-src`, so GitHub avatars and https markdown
 * images failed. serwist's defaultCache has four such routes: a NetworkFirst
 * "cross-origin" cache, two Google Fonts caches, and a final match-everything route.
 * With every route narrowed, no route matches a cross-origin request, so the
 * worker leaves it alone and the browser loads it under the page's `img-src`.
 *
 * A RegExp matches against the full URL, as serwist's own RegExpRoute does; its
 * capture groups are not passed on, and no defaultCache handler reads them.
 */
export function sameOriginOnly(route: RuntimeCaching): RuntimeCaching {
  const { matcher } = route;
  let narrowed: RouteMatchCallback;
  if (typeof matcher === 'function') {
    narrowed = (options: RouteMatchCallbackOptions) => options.sameOrigin && matcher(options);
  } else if (matcher instanceof RegExp) {
    narrowed = ({ sameOrigin, url }: RouteMatchCallbackOptions) => sameOrigin && matcher.test(url.href);
  } else {
    // A string is a URL resolved against the worker's location: same-origin
    // unless it names another origin, which is then never matched.
    narrowed = ({ sameOrigin, url }: RouteMatchCallbackOptions) =>
      sameOrigin && url.href === new URL(matcher, url.origin).href;
  }
  return { ...route, matcher: narrowed };
}
