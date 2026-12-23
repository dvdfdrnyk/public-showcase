import { existsSync } from 'fs';
import { config as loadEnv } from 'dotenv';
// The demo copy (DEMO_MODE=true, set by demo-server.ts or the container's own
// environment) loads no .env file: a developer's .env.local holds the real
// app's secrets and HOST_EMAIL/SEED_PASSWORD, which would trigger the v1
// first-boot bootstrap and turn every seeded demo account (the visitor
// included) pending. The demo process gets only what it is given. Next.js
// loads env files on its own as well; see the demo guard around app.prepare()
// below and src/lib/demo-env.ts.
// A file that isn't there is skipped (the image holds none), so dotenv
// doesn't run for nothing.
if (process.env.DEMO_MODE !== 'true') {
  for (const file of ['.env.local', '.env']) {
    if (existsSync(file)) loadEnv({ path: file });
  }
}

import { createServer } from 'http';
import { parse } from 'url';
import next from 'next';
import { startScheduler } from './src/jobs/scheduler';
import { bootstrapWithFailurePersistence } from './src/lib/bootstrap-runner';
import { jwtSecretProblem } from './src/lib/jwt-secret';
import { checkBodySize, guardRequest } from './src/lib/request-guard';
import { clientAddress, trustedProxyHops } from './src/lib/ip-rate-limit';
import { envFileKeysLoadedSince, skipNextEnvFiles } from './src/lib/demo-env';
import { runWithRequestContext } from './src/lib/request-context';
import { demoRequestContext } from './src/lib/demo-front-door';
import { demoUpstream, proxyToDemo, routesToDemo } from './src/lib/front-door';
import { installUpgradeGuard } from './src/lib/upgrade-guard';
import { installMethodGuard, refuseMethod } from './src/lib/method-guard';
import { serverListenHost } from './src/lib/listen-host';
import { applyApiCacheDefault, isApiRequestPath } from './src/lib/api-cache-default';
import { applyBuiltNextConfig } from './src/lib/built-next-config';
import { dropPoweredByHeader } from './src/lib/powered-by';

// Session tokens are only as strong as their signing secret: refuse to start
// with a missing or short one.
const secretProblem = jwtSecretProblem(process.env.JWT_SECRET);
if (secretProblem) {
  console.error(`Failed to start server: ${secretProblem}`);
  process.exit(1);
}

// The front door (spec step 5): in the container, the real copy passes demo
// sessions and the code form's sign-in to the demo copy behind it
// (src/lib/front-door.ts). The demo copy signs its sessions with its own key,
// which must not be the real copy's: a copy holding the real key could forge
// a real session.
const demoBehind = process.env.DEMO_MODE === 'true' ? null : demoUpstream();
if (demoBehind) {
  const demoKeyProblem = jwtSecretProblem(process.env.DEMO_JWT_SECRET);
  if (demoKeyProblem || process.env.DEMO_JWT_SECRET === process.env.JWT_SECRET) {
    console.error(
      `Failed to start server: DEMO_UPSTREAM needs DEMO_JWT_SECRET, the demo copy's own session key (${demoKeyProblem ?? 'it must differ from JWT_SECRET'})`,
    );
    process.exit(1);
  }
}

const dev = process.env.NODE_ENV !== 'production';
const hostname = process.env.HOSTNAME ?? 'localhost';
const port = parseInt(process.env.PORT ?? '3000', 10);

// Production runs Next.js on the config the build wrote (src/lib/built-next-config.ts).
// The image holds no next.config file, so next() alone would run on Next's
// defaults. Set before next(), which reads it.
if (!dev) {
  const configProblem = applyBuiltNextConfig(process.cwd());
  if (configProblem) {
    console.error(`Failed to start server: ${configProblem}`);
    process.exit(1);
  }
}

// Demo mode: Next.js must not load .env.local (or any env file) either. Its
// constructor and app.prepare() call loadEnvConfig, so the marker is set and
// the environment noted before next() runs, then checked after prepare().
let demoEnvBefore: Set<string> | null = null;
if (process.env.DEMO_MODE === 'true') {
  skipNextEnvFiles();
  demoEnvBefore = new Set(Object.keys(process.env));
}

const app = next({ dev, hostname, port });
/** Next.js's built-in not-found route: it renders src/app/not-found (or Next's default) with status 404. */
const NOT_FOUND_ROUTE = '/_not-found';
const handle = app.getRequestHandler();

// Phase 15 Plan 15-05 (D-13): bootstrapWithFailurePersistence wraps the v1
// runBootstrapIfNeeded() with try/catch + persistent SystemConfig.bootstrap_failed
// flag. CRITICAL: this NEVER throws — on bootstrap failure, the server still
// starts and /api/health reports 503 bootstrap_failed. Operator recovers via
// /api/admin/rebootstrap. Avoids App Runner instance restart loop on data-state
// failures.
bootstrapWithFailurePersistence()
  .then(() => app.prepare())
  .then(() => {
    if (demoEnvBefore) {
      const added = envFileKeysLoadedSince(demoEnvBefore, process.cwd());
      if (added.length > 0) {
        // Names only, never values.
        console.error(
          `Failed to start the demo: settings were loaded from an env file (${added.join(', ')}). ` +
            'The demo runs only on the environment it is given.',
        );
        process.exit(1);
      }
    }
    const hops = trustedProxyHops();
    console.log(
      hops > 0
        ? `> Rate limits count clients by X-Forwarded-For (TRUST_PROXY: ${hops} proxy hop(s))`
        : '> Rate limits count clients by socket address (set TRUST_PROXY behind a proxy or load balancer)',
    );
    if (demoBehind) console.log(`> Front door: demo sessions and code sign-ins go to the demo copy at ${demoBehind.host}`);
    const server = createServer(async (req, res) => {
      // No X-Powered-By on any response, whatever set it (src/lib/powered-by.ts).
      dropPoweredByHeader(res);
      // TRACE gets a 405 before anything reads the request, ahead of the
      // front door, so neither copy hands it on (src/lib/method-guard.ts).
      if (refuseMethod(req, res)) return;
      const parsedUrl = parse(req.url!, true);
      const pathname = parsedUrl.pathname ?? '/';
      // The front door: the demo copy gets its own requests. The body-size cap
      // applies here; its per-IP limits are the demo copy's own (in memory),
      // so no demo visitor's address is counted in the live database.
      if (demoBehind && (await routesToDemo(pathname, req.headers.cookie))) {
        const tooBig = checkBodySize(req.method ?? 'GET', pathname, req.headers);
        if (tooBig) {
          res.writeHead(tooBig.status, tooBig.headers);
          res.end(tooBig.body);
          return;
        }
        const address = clientAddress(req.socket.remoteAddress, req.headers['x-forwarded-for'], trustedProxyHops());
        proxyToDemo(req, res, demoBehind, address, pathname);
        return;
      }
      // API responses that set no Cache-Control get `private, no-store` as
      // their headers are written; a route's own value is kept. Never in the
      // proxy, which would override every route's own (src/lib/api-cache-default.ts).
      if (isApiRequestPath(pathname)) applyApiCacheDefault(res);
      // The URL allowlist, body size and per-IP rate limits, before Next.js
      // sees the request (src/lib/request-guard.ts).
      const refused = await guardRequest(req, parsedUrl.pathname ?? '/').catch((err) => {
        console.error('[request-guard]', err);
        return null;
      });
      let target = parsedUrl;
      if (refused) {
        if (!refused.notFoundPage) {
          res.writeHead(refused.status, refused.headers);
          res.end(refused.body);
          return;
        }
        // A page whose URL the allowlist refused gets the app's own not-found
        // page: Next.js renders it for its built-in not-found route, and the
        // refused value goes no further (no page code reads it).
        req.url = NOT_FOUND_ROUTE;
        target = parse(NOT_FOUND_ROUTE, true);
      }
      // The demo copy runs each request inside a request context built from
      // the request itself, every time: the access code comes from the signed
      // session cookie, and the models read it to find the request's database
      // (src/lib/demo-front-door.ts, src/lib/demo-db.ts).
      if (process.env.DEMO_MODE === 'true') {
        const address = clientAddress(req.socket.remoteAddress, req.headers['x-forwarded-for'], trustedProxyHops());
        const context = await demoRequestContext(req.headers.cookie, target.pathname ?? '/', address);
        await runWithRequestContext(context, () => handle(req, res, target));
        return;
      }
      await handle(req, res, target);
    });
    // Slow clients can't hold sockets open indefinitely.
    server.headersTimeout = 20_000;
    server.requestTimeout = 120_000;
    // WebSocket upgrades: every one is counted and closed, except the dev
    // server's hot-reload socket, which goes to Next (src/lib/upgrade-guard.ts).
    // The app serves no WebSocket (notifications use SSE over plain HTTP), and
    // Next's own upgrade listener would leave an unrouted upgrade open with no
    // timeout. Installed before listen, as the only upgrade listener.
    // NOTE: getUpgradeHandler() MUST be called AFTER app.prepare() (unlike
    // getRequestHandler()), so it lives here inside the post-prepare block.
    installUpgradeGuard(server, { dev, forward: dev ? app.getUpgradeHandler() : undefined });
    // CONNECT (the server's 'connect' event) and TRACK (a parse error Node
    // reports as 'clientError') get the same 405; every other client error
    // keeps Node's own answer (src/lib/method-guard.ts).
    installMethodGuard(server);
    // Every interface for the real copy unless LISTEN_HOST names one; the demo
    // copy only on 127.0.0.1 unless LISTEN_HOST says otherwise (src/lib/listen-host.ts).
    const listenOn = serverListenHost();
    const onListening = () => {
      console.log(`> Server ready on http://${hostname}:${port} (listening on ${listenOn ?? 'every interface'})`);
      // Demo mode runs no cron jobs (auto-detect, digest, digest-to-git): the
      // demo data is fixed and nothing may reach GitHub or email.
      if (process.env.DEMO_MODE !== 'true') startScheduler();
    };
    if (listenOn) server.listen(port, listenOn, onListening);
    else server.listen(port, onListening);
  })
  .catch((err) => {
    // Bootstrap failures are handled above and do NOT reach here. This catch
    // only fires for genuinely fatal Next.js prepare / port-bind failures.
    console.error('Failed to start server:', err);
    process.exit(1);
  });
