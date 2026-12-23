import { describe, it, expect } from 'vitest';
import type { RouteMatchCallbackOptions, RuntimeCaching } from 'serwist';
import { defaultCache } from '@serwist/next/worker';
import { sameOriginOnly } from './sw-routes';

const ORIGIN = 'https://teamsync.test';

function optionsFor(href: string, destination = ''): RouteMatchCallbackOptions {
  const url = new URL(href);
  const request = { url: href, method: 'GET', destination, headers: new Headers() } as unknown as Request;
  return { url, request, sameOrigin: url.origin === ORIGIN, event: {} as ExtendableEvent };
}

// The way serwist itself decides whether a route takes a request (Route /
// RegExpRoute): a function is called, a RegExp only takes a cross-origin URL
// when it matches from the first character.
function takes(route: RuntimeCaching, options: RouteMatchCallbackOptions): boolean {
  const { matcher } = route;
  if (typeof matcher === 'function') return Boolean(matcher(options));
  if (matcher instanceof RegExp) {
    const m = matcher.exec(options.url.href);
    return Boolean(m) && (options.sameOrigin || m!.index === 0);
  }
  return options.url.href === new URL(matcher, ORIGIN).href;
}

const CROSS_ORIGIN = [
  'https://avatars.githubusercontent.com/u/12345?v=4',
  'https://raw.githubusercontent.com/org/repo/main/docs/diagram.png',
  'https://user-images.githubusercontent.com/1/abc.png',
  'https://fonts.gstatic.com/s/inter/v1/font.woff2',
];

describe('service-worker routes stay same-origin (connect-src self)', () => {
  it('defaultCache as shipped does take cross-origin requests (the reason for the wrapper)', () => {
    const taken = CROSS_ORIGIN.filter((href) => defaultCache.some((r) => takes(r, optionsFor(href, 'image'))));
    expect(taken.length).toBeGreaterThan(0);
  });

  it('after sameOriginOnly, no route takes a cross-origin avatar, image or font', () => {
    const routes = defaultCache.map(sameOriginOnly);
    for (const href of CROSS_ORIGIN) {
      for (const destination of ['image', 'font', '']) {
        expect(routes.some((r) => takes(r, optionsFor(href, destination))), href).toBe(false);
      }
    }
  });

  it('same-origin static assets still match the same routes as before', () => {
    const routes = defaultCache.map(sameOriginOnly);
    for (const path of ['/_next/static/chunks/main.js', '/icons/icon-192.png', '/styles/app.css', '/offline.html']) {
      const options = optionsFor(`${ORIGIN}${path}`);
      const before = defaultCache.findIndex((r) => takes(r, options));
      const after = routes.findIndex((r) => takes(r, options));
      expect(before, path).toBeGreaterThanOrEqual(0);
      expect(after, path).toBe(before);
    }
  });

  it('narrows RegExp and string matchers as well as functions', () => {
    const handler = { handle: async () => new Response('') };
    const regex = sameOriginOnly({ matcher: /.*/i, handler });
    const str = sameOriginOnly({ matcher: '/manifest.json', handler });
    expect(takes(regex, optionsFor('https://example.org/x.png'))).toBe(false);
    expect(takes(regex, optionsFor(`${ORIGIN}/x.png`))).toBe(true);
    expect(takes(str, optionsFor(`${ORIGIN}/manifest.json`))).toBe(true);
    expect(takes(str, optionsFor('https://example.org/manifest.json'))).toBe(false);
  });
});
