/**
 * GET /api/memory/registry — read the shared Claude-memory registry over GitHub
 * for the E-10 picker.
 *
 * Two modes:
 *   - default            → returns the full catalog
 *                          `{ location, global[], presets[], subtagManifest }`
 *                          (registry.json + every manifest + the registry-root
 *                          `subtags.json` sub-tag manifest, fetched in the same
 *                          round-trip; `hydrate=1` also lazily fills
 *                          descriptions/tags/subtags from each memory's `.md`).
 *   - `?file=<rel-path>` → lazily returns one memory's parsed frontmatter + body
 *                          (preview path). Path-traversal guarded.
 *
 * Thin orchestrator over `@/lib/memory-registry` — reuses the app's octokit infra
 * (`withRegistryReader` → `withFreshToken` + `makeGitHubClient`, the user's OAuth
 * token). The registry repo is CONFIGURABLE (env, see config.ts); if the app's
 * GitHub client can't reach it the route surfaces a clean `registry_unreachable`
 * so the picker can show the access-prerequisite state instead of crashing.
 *
 * Demo copy (DEMO_MODE): the same catalog and preview code reads the sample
 * library preloaded into demo_base (`withDemoRegistryReader`,
 * lib/memory-registry/demo.ts) instead of GitHub, with no GitHub token needed
 * and nothing sent out. Writes to /api/memory are on the demo's blocked list
 * (lib/demo-blocked.ts): the library lives on GitHub.
 *
 * Errors:
 *   - 400 `invalid_path`         — `?file=` is not a relative `.md` path of plain
 *                                  segments (at most TEXT.registryFile characters, no `..`).
 *   - 429 `rate_limited`         — over the per-account `memoryRegistry` throttle.
 *   - 401 `no_github_token`      — user has no stored GitHub OAuth token (real copy).
 *   - 401 `session_expired`      — OAuth refresh also failed (reconnect GitHub).
 *   - 403 `no_registry_access`   — GitHub returned 403 (lost access to the repo).
 *   - 404 `memory_not_found`     — `?file=` target does not exist.
 *   - 502 `registry_unreachable` — registry.json not found / repo unreadable.
 */

import { publicErrorDetail } from '@/lib/http-errors';
import { hasGitHubToken } from '@/lib/github-tokens';
import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { isDemoMode } from '@/lib/demo';
import { getRegistryLocation } from '@/lib/memory-registry/config';
import { demoRegistryLocation, withDemoRegistryReader } from '@/lib/memory-registry/demo';
import {
  buildCatalog,
  fetchSubtagManifest,
  readMemory,
  withRegistryReader,
  RegistryUnreachableError,
  type RegistryReadFile,
} from '@/lib/memory-registry/registry';
import type { AccountDocument } from '@/models/Account';
import { rateLimitResponse } from '@/lib/rate-limit';
import { TEXT } from '@/lib/limits';

/** One memory file: `dir/…/name.md`, each segment plain letters, digits, `.`, `_`, ` ` or `-`. */
const REGISTRY_FILE = /^[A-Za-z0-9._ -]+(\/[A-Za-z0-9._ -]+)*\.md$/;

/** Whether `file` is a preview path the registry may be asked for. */
function isRegistryFilePath(file: string): boolean {
  if (file.length > TEXT.registryFile || !REGISTRY_FILE.test(file) || file.includes('..')) return false;
  return file.split('/').every((segment) => segment.trim() !== '' && segment !== '.' && segment !== '..');
}

export const GET = withAuth(async (req, _ctx, user) => {
  // Demo copy: the sample library in demo_base, never GitHub (no token to check).
  const demo = isDemoMode();
  if (!demo && !(await hasGitHubToken(user))) {
    return NextResponse.json({ error: 'no_github_token' }, { status: 401 });
  }

  const url = new URL(req.url);
  const file = url.searchParams.get('file');
  const hydrate = url.searchParams.get('hydrate') !== '0';
  const location = demo ? demoRegistryLocation() : getRegistryLocation();
  function withReader<T>(op: (readFile: RegistryReadFile) => Promise<T>): Promise<T> {
    return demo ? withDemoRegistryReader(op) : withRegistryReader(user as AccountDocument, location, op);
  }

  // The preview path: a relative `.md` path of plain segments, at most
  // TEXT.registryFile characters, with no `..` segment (defense-in-depth; the
  // Contents API is read-only + scoped to the registry repo).
  if (file != null && !isRegistryFilePath(file)) {
    return NextResponse.json({ error: 'invalid_path' }, { status: 400 });
  }

  // Every load is GitHub reads on the caller's token: a per-account throttle
  // far above what browsing does. The demo copy reads its sample instead, limits
  // every request per address already, and stores nothing per visitor.
  const limited = demo ? null : await rateLimitResponse('memoryRegistry', user._id);
  if (limited) return limited;

  try {
    if (file) {
      const dir = file.lastIndexOf('/') === -1 ? '' : file.slice(0, file.lastIndexOf('/'));
      const name = file.slice(file.lastIndexOf('/') + 1);
      const fm = await withReader((readFile) => readMemory(readFile, { dir, file: name }));
      if (!fm) {
        return NextResponse.json({ error: 'memory_not_found' }, { status: 404 });
      }
      return NextResponse.json({ location, file, frontmatter: fm });
    }

    const { catalog, subtagManifest } = await withReader(async (readFile) => {
      // buildCatalog first so a RegistryUnreachableError still surfaces as 502;
      // fetchSubtagManifest is graceful (never throws) — an absent/unpublished
      // manifest just yields the empty manifest, never an error state.
      const catalog = await buildCatalog({ readFile, location, hydrate });
      const subtagManifest = await fetchSubtagManifest(readFile);
      return { catalog, subtagManifest };
    });
    return NextResponse.json(
      { ...catalog, subtagManifest },
      {
        // Authenticated + registry-scoped; short private cache de-dupes rapid
        // re-opens without serving one user's token-read to another.
        headers: { 'Cache-Control': 'private, max-age=30, must-revalidate' },
      },
    );
  } catch (err) {
    const e = err as Error;
    if (e instanceof RegistryUnreachableError) {
      return NextResponse.json(
        { error: 'registry_unreachable', location, detail: publicErrorDetail(e, '/api/memory/registry') },
        { status: 502 },
      );
    }
    if (e.name === 'ForbiddenError' || (err as { status?: number })?.status === 403) {
      return NextResponse.json({ error: 'no_registry_access', location }, { status: 403 });
    }
    if (e.message?.includes('GitHub OAuth refresh failed')) {
      return NextResponse.json({ error: 'session_expired' }, { status: 401 });
    }
    throw err;
  }
});
