import { describe, it, expect } from 'vitest';
import { remarkWikilink, type MdNode } from './remark-wikilink';
import type { WikilinkResolution } from './resolve';

/**
 * Phase 19 (PC-06 WIKI-03) remark transformer tests — Plan 19-04 Task 1.
 *
 * The transformer is a hand-rolled unified/remark transformer (manual mdast
 * walk; no `unist-util-visit`, no new package — LM4). It rewrites `text` mdast
 * nodes containing `[[...]]` into interleaved `text` + anchor (`link`) nodes
 * carrying `data.hName='a'` + `data.hProperties['data-wikilink'|'data-resolved'|
 * 'data-path'|'data-paths']`, while leaving `code`/`inlineCode` nodes untouched
 * (code-fence-safe — Pitfall 1) and `![[embed]]` tokens literal (OPEN-2).
 */

/** Build a `text` node. */
function text(value: string): MdNode {
  return { type: 'text', value };
}

/** Build a `paragraph` node wrapping the given children. */
function para(...children: MdNode[]): MdNode {
  return { type: 'paragraph', children };
}

/** Build a `root` node wrapping the given children. */
function root(...children: MdNode[]): MdNode {
  return { type: 'root', children };
}

/** Resolution stub keyed by target. */
function stubResolve(map: Record<string, WikilinkResolution>) {
  return (target: string): WikilinkResolution =>
    map[target] ?? { kind: 'unresolved' };
}

/** Run the transformer over a tree (mutating in place) and return the tree. */
function run(tree: MdNode, resolve: (t: string) => WikilinkResolution): MdNode {
  remarkWikilink({ resolve })(tree as never);
  return tree;
}

describe('remarkWikilink', () => {
  it('Test 1: resolved — splits text into [text, anchor] with data props', () => {
    const tree = root(para(text('see [[Foo]]')));
    run(tree, stubResolve({ Foo: { kind: 'resolved', path: 'docs/Foo.md' } }));

    const p = tree.children![0];
    expect(p.children).toHaveLength(2);
    const [t, anchor] = p.children!;
    expect(t).toEqual({ type: 'text', value: 'see ' });
    expect(anchor.type).toBe('link');
    expect(anchor.data?.hName).toBe('a');
    expect(anchor.data?.hProperties?.['data-wikilink']).toBe('Foo');
    expect(anchor.data?.hProperties?.['data-resolved']).toBe('resolved');
    expect(anchor.data?.hProperties?.['data-path']).toBe('docs/Foo.md');
    expect(anchor.children).toEqual([{ type: 'text', value: 'Foo' }]);
  });

  it('Test 2: alias display — alias wins as display text, target stays raw', () => {
    const tree = root(para(text('[[Foo|Bar]]')));
    run(tree, stubResolve({ Foo: { kind: 'resolved', path: 'docs/Foo.md' } }));

    const anchor = tree.children![0].children![0];
    expect(anchor.data?.hProperties?.['data-wikilink']).toBe('Foo');
    expect(anchor.children).toEqual([{ type: 'text', value: 'Bar' }]);
  });

  it('Test 3: unresolved — data-resolved is "unresolved", no data-path', () => {
    const tree = root(para(text('[[Ghost]]')));
    run(tree, stubResolve({}));

    const anchor = tree.children![0].children![0];
    expect(anchor.data?.hProperties?.['data-resolved']).toBe('unresolved');
    expect(anchor.data?.hProperties?.['data-path']).toBeUndefined();
    expect(anchor.data?.hProperties?.['data-wikilink']).toBe('Ghost');
  });

  it('Test 4: ambiguous — data-paths is comma-joined candidate list', () => {
    const tree = root(para(text('[[Foo]]')));
    run(
      tree,
      stubResolve({
        Foo: { kind: 'ambiguous', paths: ['a/Foo.md', 'b/Foo.md'] },
      }),
    );

    const anchor = tree.children![0].children![0];
    expect(anchor.data?.hProperties?.['data-resolved']).toBe('ambiguous');
    expect(anchor.data?.hProperties?.['data-paths']).toBe('a/Foo.md,b/Foo.md');
  });

  it('Test 5: code node skipped — not transformed', () => {
    const codeNode: MdNode = { type: 'code', value: 'see [[Foo]]' };
    const tree = root(codeNode);
    run(tree, stubResolve({ Foo: { kind: 'resolved', path: 'docs/Foo.md' } }));

    expect(tree.children![0].type).toBe('code');
    expect(tree.children![0].value).toBe('see [[Foo]]');
    expect(tree.children![0].children).toBeUndefined();
  });

  it('Test 6: inlineCode skipped — not transformed', () => {
    const inline: MdNode = { type: 'inlineCode', value: '[[x]]' };
    const tree = root(para(inline));
    run(tree, stubResolve({ x: { kind: 'resolved', path: 'x.md' } }));

    const inlineAfter = tree.children![0].children![0];
    expect(inlineAfter.type).toBe('inlineCode');
    expect(inlineAfter.value).toBe('[[x]]');
    expect(inlineAfter.children).toBeUndefined();
  });

  it('Test 7: embed literal — ![[img.png]] left as plain text, no anchor', () => {
    const tree = root(para(text('![[img.png]]')));
    run(tree, stubResolve({ 'img.png': { kind: 'resolved', path: 'img.png' } }));

    const p = tree.children![0];
    // No anchor created; the embed survives as literal text.
    expect(p.children!.every((c) => c.type === 'text')).toBe(true);
    const joined = p.children!.map((c) => c.value).join('');
    expect(joined).toBe('![[img.png]]');
  });

  it('Test 8: multiple per node — [[A]] and [[B]] both anchored, text between', () => {
    const tree = root(para(text('[[A]] and [[B]]')));
    run(
      tree,
      stubResolve({
        A: { kind: 'resolved', path: 'A.md' },
        B: { kind: 'resolved', path: 'B.md' },
      }),
    );

    const kids = tree.children![0].children!;
    expect(kids).toHaveLength(3);
    expect(kids[0].type).toBe('link');
    expect(kids[0].data?.hProperties?.['data-wikilink']).toBe('A');
    expect(kids[1]).toEqual({ type: 'text', value: ' and ' });
    expect(kids[2].type).toBe('link');
    expect(kids[2].data?.hProperties?.['data-wikilink']).toBe('B');
  });

  it('Test 9: no wikilinks — plain text unchanged', () => {
    const tree = root(para(text('plain text')));
    run(tree, stubResolve({}));

    expect(tree.children![0].children).toEqual([
      { type: 'text', value: 'plain text' },
    ]);
  });
});
