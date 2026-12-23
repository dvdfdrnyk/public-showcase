/**
 * Memory-registry location config (E-10 Phase 1).
 *
 * The shared Claude-memory registry lives in its OWN GitHub repo
 * (`claude-memory-registry` under the example-org org by default). The picker
 * reads `registry.json` + per-scope manifests + memory `.md` files from it over
 * the app's existing octokit infra (same GitHub-bus pattern as the modules
 * marketplace) — no new registry backend.
 *
 * Owner / repo / ref are CONFIGURABLE via env so (a) the registry can move
 * without a code change and (b) a build sandbox that can't reach the real repo
 * can point the tests/preview at a fixture fork. Defaults target the canonical
 * location; if the app's GitHub client can't reach it, the picker surfaces the
 * "registry unreachable" state rather than crashing (access is a PREREQUISITE,
 * not a hard build dependency).
 *
 * Env (all optional; sensible defaults):
 *   - MEMORY_REGISTRY_OWNER   (default 'example-org')
 *   - MEMORY_REGISTRY_REPO    (default 'claude-memory-registry')
 *   - MEMORY_REGISTRY_REF     (default 'main')
 */

export interface RegistryLocation {
  owner: string;
  name: string;
  /** Branch, tag, or commit SHA to read the registry at. */
  ref: string;
}

export const DEFAULT_REGISTRY_LOCATION: RegistryLocation = {
  owner: 'example-org',
  name: 'claude-memory-registry',
  ref: 'main',
};

/**
 * Resolve the registry location from env at call-time (mirrors `github-app.ts`
 * env semantics — read on use, not at module load, so a missing/overridden env
 * is picked up per request rather than frozen at import).
 */
export function getRegistryLocation(): RegistryLocation {
  return {
    owner: process.env.MEMORY_REGISTRY_OWNER?.trim() || DEFAULT_REGISTRY_LOCATION.owner,
    name: process.env.MEMORY_REGISTRY_REPO?.trim() || DEFAULT_REGISTRY_LOCATION.name,
    ref: process.env.MEMORY_REGISTRY_REF?.trim() || DEFAULT_REGISTRY_LOCATION.ref,
  };
}
