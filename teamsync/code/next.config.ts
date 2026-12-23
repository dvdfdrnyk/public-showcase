import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV === "development",
});

// The build version surfaced in /settings (see src/lib/version.ts). In production
// the GHA deploy passes --build-arg APP_VERSION=<git tag>, which the Dockerfile
// promotes to ENV APP_VERSION before `next build`. For a local/dev build (no
// APP_VERSION env) we compute a git description; if git is unavailable (e.g. the
// Docker build context, which .dockerignore strips .git from) we fall back to the
// package.json version. This must never throw the build.
function resolveDevVersion(): string {
  try {
    return execSync("git describe --tags --always", {
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
  } catch {
    try {
      return JSON.parse(readFileSync("./package.json", "utf8")).version ?? "dev";
    } catch {
      return "dev";
    }
  }
}

const nextConfig: NextConfig = {
  // The container image runs the standalone output. The demo runs the normal
  // build through demo-server.ts, so it skips it (and its start-up warning).
  output: process.env.DEMO_MODE === "true" ? undefined : "standalone",
  // No X-Powered-By banner. The other security headers are set in src/proxy.ts.
  poweredByHeader: false,
  // Inline the build version into the client bundle so /settings can show it.
  env: {
    NEXT_PUBLIC_APP_VERSION: process.env.APP_VERSION ?? resolveDevVersion(),
  },
  // Prevent mongoose from being bundled — use the runtime node_modules version
  // This ensures a single mongoose instance is shared across all API routes
  serverExternalPackages: ["mongoose"],
  // Demo copy (DEMO_MODE=true): keep every path, static assets included, out of
  // search indexes. The proxy sets the same header on the routes it sees.
  async headers() {
    if (process.env.DEMO_MODE !== "true") return [];
    return [
      {
        source: "/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  },
  experimental: {
    // Client Router Cache stale times. Next's default for dynamic pages is 0 —
    // a prefetched RSC payload is treated as instantly stale, so every <Link>
    // click re-fetches data the router JUST prefetched (measured live
    // 2026-07-02: /team refetched 3× per visit; /projects/[id] nav gated
    // 640–1540ms on its RSC re-fetch). 30s makes navigation reuse prefetched
    // payloads; the freshness trade matches the app's own 30s polling cadence
    // (AppShell unread-count, /projects + /team rosters).
    staleTimes: {
      dynamic: 30,
      static: 300,
    },
  },
};

export default withSerwist(nextConfig);
