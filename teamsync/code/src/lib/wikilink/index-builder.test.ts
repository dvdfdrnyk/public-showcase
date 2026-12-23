import { describe, it, expect, vi } from 'vitest';
import { buildIndex } from './index-builder';

/**
 * Plan 19-02 Task 1 — index-builder.ts coverage.
 *
 * Stub `fetchTree`/`fetchFile` are in-memory; no GitHub/Mongo. A call-count
 * spy on `fetchFile` verifies the incremental diff only re-scans changed
 * entries (Test 6).
 */

type Entry = { path: string; sha: string; type: 'blob' | 'tree' };

function makeFetchTree(sha: string, entries: Entry[]) {
  return async () => ({ sha, entries });
}

function makeFetchFile(files: Record<string, string>) {
  return vi.fn(async (path: string) => files[path] ?? '');
}

describe('index-builder — buildIndex', () => {
  it('Test 1: full build produces forward + reverse + entry_sha + source_sha', async () => {
    const fetchTree = makeFetchTree('TREESHA', [
      { path: 'a.md', sha: 'sha1', type: 'blob' },
      { path: 'b.md', sha: 'sha2', type: 'blob' },
    ]);
    const fetchFile = makeFetchFile({ 'a.md': '[[B]]', 'b.md': 'no links' });

    const res = await buildIndex({ fetchTree, fetchFile });

    expect(res.forward).toEqual({ 'a.md': ['b.md'] });
    expect(res.reverse).toEqual({ 'b.md': ['a.md'] });
    expect(res.entry_sha).toEqual({ 'a.md': 'sha1', 'b.md': 'sha2' });
    expect(res.source_sha).toBe('TREESHA');
    expect(res.oversized).toBe(false);
  });

  it('Test 2: resolves a bare target to a concrete nested path', async () => {
    const fetchTree = makeFetchTree('T', [
      { path: 'a.md', sha: 's1', type: 'blob' },
      { path: 'sub/B.md', sha: 's2', type: 'blob' },
    ]);
    const fetchFile = makeFetchFile({ 'a.md': '[[B]]', 'sub/B.md': '' });

    const res = await buildIndex({ fetchTree, fetchFile });

    expect(res.forward).toEqual({ 'a.md': ['sub/B.md'] });
    expect(res.reverse).toEqual({ 'sub/B.md': ['a.md'] });
  });

  it('Test 3: unresolved target recorded by raw normalized name', async () => {
    const fetchTree = makeFetchTree('T', [{ path: 'a.md', sha: 's1', type: 'blob' }]);
    const fetchFile = makeFetchFile({ 'a.md': '[[Ghost]]' });

    const res = await buildIndex({ fetchTree, fetchFile });

    expect(res.forward).toEqual({ 'a.md': ['Ghost'] });
    expect(res.reverse).toEqual({ Ghost: ['a.md'] });
  });

  it('Test 4: skips .obsidian/ entries (not scanned, not in maps)', async () => {
    const fetchTree = makeFetchTree('T', [
      { path: 'a.md', sha: 's1', type: 'blob' },
      { path: '.obsidian/workspace.json', sha: 's2', type: 'blob' },
      { path: '.obsidian/notes.md', sha: 's3', type: 'blob' },
    ]);
    const fetchFile = makeFetchFile({ 'a.md': 'no links' });

    const res = await buildIndex({ fetchTree, fetchFile });

    expect(res.entry_sha).toEqual({ 'a.md': 's1' });
    expect(res.forward['.obsidian/notes.md']).toBeUndefined();
    expect(fetchFile).not.toHaveBeenCalledWith('.obsidian/notes.md');
    expect(fetchFile).not.toHaveBeenCalledWith('.obsidian/workspace.json');
  });

  it('Test 5: embeds are ignored, only real link edges recorded', async () => {
    const fetchTree = makeFetchTree('T', [
      { path: 'a.md', sha: 's1', type: 'blob' },
      { path: 'Real.md', sha: 's2', type: 'blob' },
    ]);
    const fetchFile = makeFetchFile({ 'a.md': '![[image.png]] and [[Real]]', 'Real.md': '' });

    const res = await buildIndex({ fetchTree, fetchFile });

    expect(res.forward).toEqual({ 'a.md': ['Real.md'] });
    expect(res.reverse).toEqual({ 'Real.md': ['a.md'] });
  });

  it('Test 6: incremental build re-scans only sha-changed entries', async () => {
    const prevIndex = {
      forward: { 'a.md': ['b.md'] },
      reverse: { 'b.md': ['a.md'] },
      entry_sha: { 'a.md': 'sha1', 'b.md': 'sha2' },
      source_sha: 'OLD',
      oversized: false,
    };
    const fetchTree = makeFetchTree('NEW', [
      { path: 'a.md', sha: 'sha1b', type: 'blob' }, // changed
      { path: 'b.md', sha: 'sha2', type: 'blob' }, // unchanged
    ]);
    const fetchFile = makeFetchFile({ 'a.md': '[[B]]', 'b.md': 'no links' });

    const res = await buildIndex({ fetchTree, fetchFile, prevIndex });

    // Only the changed entry was fetched.
    expect(fetchFile).toHaveBeenCalledTimes(1);
    expect(fetchFile).toHaveBeenCalledWith('a.md');
    // b.md's edges carried forward unchanged.
    expect(res.forward).toEqual({ 'a.md': ['b.md'] });
    expect(res.entry_sha).toEqual({ 'a.md': 'sha1b', 'b.md': 'sha2' });
  });

  it('Test 7: incremental build drops deleted entries', async () => {
    const prevIndex = {
      forward: { 'a.md': ['b.md'], 'b.md': [] },
      reverse: { 'b.md': ['a.md'] },
      entry_sha: { 'a.md': 'sha1', 'b.md': 'sha2' },
      source_sha: 'OLD',
      oversized: false,
    };
    const fetchTree = makeFetchTree('NEW', [{ path: 'a.md', sha: 'sha1', type: 'blob' }]); // b.md gone
    const fetchFile = makeFetchFile({ 'a.md': 'no links' });

    const res = await buildIndex({ fetchTree, fetchFile, prevIndex });

    expect(res.entry_sha).toEqual({ 'a.md': 'sha1' });
    expect(res.forward['b.md']).toBeUndefined();
    expect(res.reverse['b.md']).toBeUndefined();
  });

  it('Test 8: oversized guard truncates + flags without throwing', async () => {
    const entries: Entry[] = [];
    const files: Record<string, string> = {};
    for (let i = 0; i < 50; i++) {
      const p = `note${i}.md`;
      entries.push({ path: p, sha: `s${i}`, type: 'blob' });
      // Each note links to a long unresolved target to inflate map size.
      files[p] = `[[${'X'.repeat(200)}${i}]]`;
    }
    const fetchTree = makeFetchTree('T', entries);
    const fetchFile = makeFetchFile(files);

    const res = await buildIndex({ fetchTree, fetchFile, oversizedThresholdBytes: 1000 });

    expect(res.oversized).toBe(true);
    // Truncated — fewer forward keys than total entries scanned with links.
    expect(Object.keys(res.forward).length).toBeLessThan(50);
  });

  it('Test 9: ambiguous target records all candidate paths', async () => {
    const fetchTree = makeFetchTree('T', [
      { path: 'a.md', sha: 's1', type: 'blob' },
      { path: 'x/Foo.md', sha: 's2', type: 'blob' },
      { path: 'y/Foo.md', sha: 's3', type: 'blob' },
    ]);
    const fetchFile = makeFetchFile({ 'a.md': '[[Foo]]', 'x/Foo.md': '', 'y/Foo.md': '' });

    const res = await buildIndex({ fetchTree, fetchFile });

    expect(res.forward['a.md'].sort()).toEqual(['x/Foo.md', 'y/Foo.md']);
    expect(res.reverse['x/Foo.md']).toEqual(['a.md']);
    expect(res.reverse['y/Foo.md']).toEqual(['a.md']);
  });

  it('Test 10: onProgress reports (0,total) up front then increments per fetched file', async () => {
    const fetchTree = makeFetchTree('T', [
      { path: 'a.md', sha: 's1', type: 'blob' },
      { path: 'b.md', sha: 's2', type: 'blob' },
      { path: 'sub/c.md', sha: 's3', type: 'blob' },
    ]);
    const fetchFile = makeFetchFile({ 'a.md': '', 'b.md': '', 'sub/c.md': '' });
    const onProgress = vi.fn();

    await buildIndex({ fetchTree, fetchFile, onProgress });

    // First call advertises the total before any fetch; last call is complete.
    expect(onProgress.mock.calls[0]).toEqual([0, 3]);
    expect(onProgress).toHaveBeenLastCalledWith(3, 3);
    // One up-front call + one per fetched file.
    expect(onProgress).toHaveBeenCalledTimes(4);
  });

  it('Test 11: onProgress total counts only changed entries on an incremental build', async () => {
    const prevIndex = {
      forward: {},
      reverse: {},
      entry_sha: { 'a.md': 'sha1', 'b.md': 'sha2' },
      source_sha: 'OLD',
      oversized: false,
    };
    const fetchTree = makeFetchTree('NEW', [
      { path: 'a.md', sha: 'sha1b', type: 'blob' }, // changed → fetched + counted
      { path: 'b.md', sha: 'sha2', type: 'blob' }, // unchanged → not fetched, not counted
    ]);
    const fetchFile = makeFetchFile({ 'a.md': '', 'b.md': '' });
    const onProgress = vi.fn();

    await buildIndex({ fetchTree, fetchFile, prevIndex, onProgress });

    expect(onProgress.mock.calls[0]).toEqual([0, 1]);
    expect(onProgress).toHaveBeenLastCalledWith(1, 1);
  });

  it('Test 12: bounded worker pool caps concurrent fetches + fetches every entry', async () => {
    const entries: Entry[] = [];
    const files: Record<string, string> = {};
    for (let i = 0; i < 20; i++) {
      const p = `n${i}.md`;
      entries.push({ path: p, sha: `s${i}`, type: 'blob' });
      files[p] = '';
    }
    const fetchTree = makeFetchTree('T', entries);

    // Track in-flight fetches: the pool must never exceed `concurrency`.
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchFile = vi.fn(async (path: string) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      return files[path] ?? '';
    });
    const onProgress = vi.fn();

    const res = await buildIndex({ fetchTree, fetchFile, concurrency: 4, onProgress });

    expect(fetchFile).toHaveBeenCalledTimes(20); // every entry fetched
    expect(maxInFlight).toBeGreaterThan(1); // actually ran concurrently
    expect(maxInFlight).toBeLessThanOrEqual(4); // but never above the cap
    expect(Object.keys(res.entry_sha)).toHaveLength(20);
    expect(onProgress.mock.calls[0]).toEqual([0, 20]);
    expect(onProgress).toHaveBeenLastCalledWith(20, 20); // progress still completes
  });

  it('Test 13: a per-file fetch failure is skipped (retried next build), others index', async () => {
    const fetchTree = makeFetchTree('T', [
      { path: 'a.md', sha: 's1', type: 'blob' },
      { path: 'bad.md', sha: 's2', type: 'blob' },
      { path: 'c.md', sha: 's3', type: 'blob' },
    ]);
    const fetchFile = vi.fn(async (path: string) => {
      if (path === 'bad.md') throw new Error('blob 500');
      return path === 'a.md' ? '[[C]]' : '';
    });
    const onProgress = vi.fn();

    const res = await buildIndex({ fetchTree, fetchFile, onProgress });

    // The good files indexed; the failed file is OMITTED from entry_sha so the
    // next incremental build (its sha never recorded) re-attempts it.
    expect(res.entry_sha).toEqual({ 'a.md': 's1', 'c.md': 's3' });
    expect(res.entry_sha['bad.md']).toBeUndefined();
    expect(res.forward).toEqual({ 'a.md': ['c.md'] });
    // Progress still advances past the failed file and completes at (total,total).
    expect(onProgress).toHaveBeenLastCalledWith(3, 3);
  });

  it('Test 14: when EVERY fetch fails it throws (so the caller keeps the stale index)', async () => {
    const fetchTree = makeFetchTree('T', [
      { path: 'a.md', sha: 's1', type: 'blob' },
      { path: 'b.md', sha: 's2', type: 'blob' },
    ]);
    const fetchFile = vi.fn(async () => {
      throw new Error('token expired');
    });

    await expect(buildIndex({ fetchTree, fetchFile })).rejects.toThrow(/all 2 blob fetch/);
  });
});
