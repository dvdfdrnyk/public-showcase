/**
 * The demo copy's memory registry (DEMO_MODE): the sample library bundled in
 * src/demo/memory/, loaded into demo_base with the repo snapshots
 * (lib/demo-base.ts) and read from there. Never GitHub.
 *
 * The sample library has the real registry repo's files and shape, so the
 * same `buildCatalog`, `readMemory` and `fetchSubtagManifest` (registry.ts)
 * run over it unchanged: only the `readFile` they are given differs. In the
 * real copy `withRegistryReader` binds `readFile` to the GitHub Contents API;
 * here it reads the library's files from demo_base.
 */

import { isDemoMode } from '@/lib/demo';
import { baseMemoryFiles } from '@/lib/demo-base';
import { DEMO_MEMORY_REGISTRY } from '@/demo/memory/registry';
import type { RegistryLocation } from './config';
import type { RegistryReadFile } from './registry';

/** Where the sample library says it lives: its made-up registry repo. */
export function demoRegistryLocation(): RegistryLocation {
  return { owner: DEMO_MEMORY_REGISTRY.owner, name: DEMO_MEMORY_REGISTRY.name, ref: DEMO_MEMORY_REGISTRY.ref };
}

/**
 * `withRegistryReader` for the demo copy: runs `op` with a `readFile` over the
 * sample library's files in demo_base (one read for the whole library). A path
 * the library doesn't have reads as absent (null), as a 404 does on GitHub.
 */
export async function withDemoRegistryReader<T>(op: (readFile: RegistryReadFile) => Promise<T>): Promise<T> {
  if (!isDemoMode()) throw new Error('the sample memory library is only for the demo copy');
  const files = new Map<string, string>();
  for (const f of await baseMemoryFiles()) if (typeof f.content === 'string') files.set(f.path, f.content);
  return op(async (path) => files.get(path) ?? null);
}
