// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';
import type { WikilinkResolution } from '@/lib/wikilink/resolve';

/**
 * REAL-pipeline wikilink render tests.
 *
 * These render `<MarkdownRenderer>` through the actual react-markdown / unified
 * pipeline (NOT a hand-built mdast tree like remark-wikilink.test.ts). They
 * guard the bug where `remarkWikilink` was registered as a bare transformer
 * (`remarkWikilink({ resolve })`) instead of an `[attacher, options]` tuple, so
 * unified never walked the real tree and `[[wikilinks]]` rendered as literal
 * text. The unit-level transformer tests could not catch that because they
 * bypass unified's plugin-registration path.
 */

const resolved = (target: string): WikilinkResolution => ({
  kind: 'resolved',
  path: `docs/${target}.md`,
});

function render_(body: string, resolve?: (t: string) => WikilinkResolution) {
  return render(
    <MarkdownRenderer body={body} resolveWikilink={resolve} onWikilinkNavigate={() => {}} />,
  );
}

describe('MarkdownRenderer — wikilink rendering (real pipeline)', () => {
  it('turns a resolved [[target]] into an in-app anchor, not literal text', () => {
    const { container } = render_('see [[Foo]]', resolved);
    const anchor = container.querySelector('a');
    expect(anchor).not.toBeNull();
    expect(anchor?.textContent).toBe('Foo');
    // The literal brackets must be gone.
    expect(container.innerHTML).not.toContain('[[');
  });

  it('resolves wikilinks inside a blockquote followed by a colon (reported case)', () => {
    const { container } = render_(
      '> See [[feedback_check_deps_before_building]]: extend the existing tooling,',
      resolved,
    );
    const anchor = container.querySelector('blockquote a');
    expect(anchor).not.toBeNull();
    expect(anchor?.textContent).toBe('feedback_check_deps_before_building');
    expect(container.innerHTML).not.toContain('[[');
  });

  it('renders an unresolved [[target]] as a non-navigating styled span (not literal)', () => {
    const { container } = render_('[[Ghost]]', () => ({ kind: 'unresolved' }));
    expect(container.innerHTML).not.toContain('[[');
    const span = container.querySelector('span[title="Unresolved note"]');
    expect(span).not.toBeNull();
    expect(span?.textContent).toBe('Ghost');
  });

  it('clicking a resolved wikilink calls onWikilinkNavigate with the resolved path (in-app nav)', () => {
    const onNav = vi.fn();
    const { container } = render(
      <MarkdownRenderer body={'see [[Foo]]'} resolveWikilink={resolved} onWikilinkNavigate={onNav} />,
    );
    const anchor = container.querySelector('a');
    expect(anchor).not.toBeNull();
    fireEvent.click(anchor!);
    expect(onNav).toHaveBeenCalledWith('docs/Foo.md');
  });

  it('leaves [[target]] literal when no resolver is supplied (LM5 back-compat)', () => {
    const { container } = render_('see [[Foo]]', undefined);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toContain('[[Foo]]');
  });
});
