// @vitest-environment jsdom
/**
 * Tests for LightDescription — the dependency-free description renderer that
 * replaced DescriptionRenderer on the /projects card blurbs (perf leftovers #4,
 * v2.0.7). Verifies parity with the react-markdown subset those blurbs use:
 * inline emphasis, links-as-text, image removal, paragraph/soft-break handling,
 * leading-marker stripping, and the CommonMark flanking rule (so incidental
 * asterisks/underscores in prose stay literal, matching the real pipeline).
 */
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import LightDescription from './LightDescription';

afterEach(cleanup);

describe('LightDescription', () => {
  it('renders plain text inside a single block span and passes className to the wrapper', () => {
    const { container } = render(
      <LightDescription text="just plain text" className="text-xs foo" />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.tagName).toBe('DIV');
    expect(root.className).toBe('text-xs foo');
    const blocks = container.querySelectorAll('span.block');
    expect(blocks).toHaveLength(1);
    expect(blocks[0].textContent).toBe('just plain text');
  });

  it('renders **bold** and __bold__ as font-semibold <strong>', () => {
    const { container } = render(<LightDescription text="a **big** __deal__" />);
    const strongs = container.querySelectorAll('strong.font-semibold');
    expect(strongs).toHaveLength(2);
    expect(strongs[0].textContent).toBe('big');
    expect(strongs[1].textContent).toBe('deal');
  });

  it('renders *italic* and space-flanked _italic_ as italic <em>', () => {
    const { container } = render(<LightDescription text="an *emphatic* _word_" />);
    const ems = container.querySelectorAll('em.italic');
    expect(ems).toHaveLength(2);
    expect(ems[0].textContent).toBe('emphatic');
    expect(ems[1].textContent).toBe('word');
  });

  it('renders ~~strike~~ as <del> and strips inline `code` backticks', () => {
    const { container } = render(<LightDescription text="~~gone~~ run `npm test` now" />);
    expect(container.querySelector('del')?.textContent).toBe('gone');
    // backticks are consumed; the code text survives unstyled
    expect(container.textContent).toBe('gone run npm test now');
  });

  it('parses nested emphasis (bold containing italic)', () => {
    const { container } = render(<LightDescription text="**bold _and_ italic**" />);
    const strong = container.querySelector('strong.font-semibold');
    expect(strong).not.toBeNull();
    expect(strong?.querySelector('em.italic')?.textContent).toBe('and');
  });

  it('renders [text](url) as text only (no anchor)', () => {
    const { container } = render(<LightDescription text="see [the docs](https://x.com) now" />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('see the docs now');
  });

  it('removes ![alt](url) images entirely', () => {
    const { container } = render(<LightDescription text="![pic](https://x.com/a.png)hi" />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('hi');
  });

  it('splits blank-line-separated paragraphs into separate block spans', () => {
    const { container } = render(<LightDescription text={'one\n\ntwo'} />);
    const blocks = container.querySelectorAll('span.block');
    expect(blocks).toHaveLength(2);
    expect(blocks[0].textContent).toBe('one');
    expect(blocks[1].textContent).toBe('two');
  });

  it('turns a single soft newline into a <br> within one block', () => {
    const { container } = render(<LightDescription text={'a\nb'} />);
    expect(container.querySelectorAll('span.block')).toHaveLength(1);
    expect(container.querySelector('br')).not.toBeNull();
  });

  it('strips a leading heading marker and list marker (downgrade to text)', () => {
    const heading = render(<LightDescription text="# Title" />);
    expect(heading.container.textContent).toBe('Title');
    const list = render(<LightDescription text="- item" />);
    expect(list.container.textContent).toBe('item');
  });

  it('leaves space-flanked asterisks and intraword underscores literal (flanking rule)', () => {
    const math = render(<LightDescription text="2 * 3 * 4" />);
    expect(math.container.querySelector('em')).toBeNull();
    expect(math.container.textContent).toBe('2 * 3 * 4');
    const snake = render(<LightDescription text="foo_bar_baz" />);
    expect(snake.container.querySelector('em')).toBeNull();
    expect(snake.container.textContent).toBe('foo_bar_baz');
  });
});
