import type { OutgoingHttpHeaders, ServerResponse } from 'http';

/**
 * No response names the framework it runs on.
 *
 * The first layer is next.config.ts's `poweredByHeader: false`, which server.ts
 * now really runs on (src/lib/built-next-config.ts). This is the second layer.
 * server.ts calls it for every request on both copies, and it removes any
 * `X-Powered-By` header as the response's headers are written, whatever set
 * it. It covers a config that fails to load and anything else that adds the
 * header.
 *
 * It lives in server.ts, not in proxy.ts, because Next adds the header when it
 * renders the page, after the proxy has run.
 */

const NAME = 'x-powered-by';

/** Headers passed straight to writeHead (an object, a flat raw list or a list of pairs), without X-Powered-By. */
function withoutPoweredBy(headers: unknown): unknown {
  if (Array.isArray(headers)) {
    if (headers.length > 0 && Array.isArray(headers[0])) {
      return (headers as unknown[][]).filter((pair) => String(pair[0]).toLowerCase() !== NAME);
    }
    const out: unknown[] = [];
    for (let i = 0; i + 1 < headers.length; i += 2) {
      if (String(headers[i]).toLowerCase() !== NAME) out.push(headers[i], headers[i + 1]);
    }
    return out;
  }
  if (headers && typeof headers === 'object') {
    const out: OutgoingHttpHeaders = {};
    for (const [name, value] of Object.entries(headers as OutgoingHttpHeaders)) {
      if (name.toLowerCase() !== NAME) out[name] = value;
    }
    return out;
  }
  return headers;
}

/** Removes X-Powered-By from `res` when its headers are written. */
export function dropPoweredByHeader(res: ServerResponse): void {
  const writeHead = res.writeHead;
  res.writeHead = function writeHeadWithoutPoweredBy(this: ServerResponse, ...args: unknown[]) {
    if (!this.headersSent) this.removeHeader(NAME);
    // writeHead(status, [message], [headers]): the headers are the last object argument.
    if (args.length > 1 && typeof args[args.length - 1] === 'object') {
      args[args.length - 1] = withoutPoweredBy(args[args.length - 1]);
    }
    return (writeHead as (...a: unknown[]) => ServerResponse).apply(this, args);
  } as typeof res.writeHead;
}
