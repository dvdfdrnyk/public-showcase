/**
 * server.ts loads the job scheduler, the start-up cleanup and the request
 * guard before Next.js has set up its runtime. If any module on those static
 * import chains imports `next/server` (or another Next.js runtime module),
 * the server dies at start with "AsyncLocalStorage accessed in runtime where
 * it is not available". Unit tests run without that ordering, so this test
 * walks the static imports from server.ts and fails on any such import.
 * Dynamic `await import()` calls run later and are not followed.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '..', '..');
const FORBIDDEN = /^next\/(server|headers|navigation|cache)$/;

function staticImports(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const specs: string[] = [];
  const re = /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gm;
  for (const m of text.matchAll(re)) specs.push(m[1]);
  return specs;
}

function resolveLocal(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = path.join(root, 'src', spec.slice(2));
  else if (spec.startsWith('.')) base = path.resolve(path.dirname(from), spec);
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
    if (existsSync(candidate) && candidate.match(/\.tsx?$/)) return candidate;
  }
  return null;
}

describe('server start-up imports', () => {
  it('nothing server.ts loads before Next.js imports a Next.js runtime module', () => {
    const start = path.join(root, 'server.ts');
    const seen = new Set<string>();
    const offenders: string[] = [];
    const queue = staticImports(start)
      .filter((s) => s !== 'next')
      .map((s) => resolveLocal(start, s))
      .filter((f): f is string => Boolean(f));
    while (queue.length) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      for (const spec of staticImports(file)) {
        if (FORBIDDEN.test(spec)) offenders.push(`${path.relative(root, file)} imports ${spec}`);
        const next = resolveLocal(file, spec);
        if (next) queue.push(next);
      }
    }
    expect(seen.size).toBeGreaterThan(10);
    expect([...seen].some((f) => f.endsWith(path.join('lib', 'request-guard.ts')))).toBe(true);
    expect([...seen].some((f) => f.endsWith(path.join('lib', 'email', 'index.ts')))).toBe(true);
    expect(offenders).toEqual([]);
  });
});
