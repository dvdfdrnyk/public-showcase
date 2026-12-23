// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { MarkdownRenderer } from '@/components/MarkdownRenderer';

/**
 * Markdown from replies, threads and project briefs is member-written HTML-capable
 * text. It goes through rehype-sanitize; these tests pin what must never survive.
 */
describe('MarkdownRenderer: sanitized output', () => {
  it('drops inline styles, so a reply cannot overlay the page', () => {
    const { container } = render(
      <MarkdownRenderer
        body={'<span style="position:fixed;inset:0;z-index:9999;background:#000">Session expired, sign in</span>'}
      />,
    );
    expect(container.innerHTML).toContain('Session expired');
    expect(container.querySelector('[style]')).toBeNull();
  });

  it('drops scripts, event handlers and javascript: links', () => {
    const { container } = render(
      <MarkdownRenderer
        body={'<script>alert(1)</script><img src="x" onerror="alert(2)"> [click](javascript:alert(3)) <a href="javascript:alert(4)">x</a>'}
      />,
    );
    expect(container.querySelector('script')).toBeNull();
    expect(container.innerHTML).not.toContain('onerror');
    for (const a of container.querySelectorAll('a')) expect(a.getAttribute('href') ?? '').not.toMatch(/^javascript:/i);
  });

  it('still colours a mention chip from a valid tag colour, and ignores a forged colour', () => {
    const { container } = render(
      <MarkdownRenderer
        body={'hi @Dana and <span data-mention-color="red;position:fixed">forged</span>'}
        mentionAccounts={[{ name: 'Dana', tag_color: '#12AB34' }]}
      />,
    );
    const styled = [...container.querySelectorAll('span[style]')] as HTMLElement[];
    expect(styled).toHaveLength(1);
    expect(styled[0].textContent).toBe('@Dana');
    expect(styled[0].style.color).toBe('rgb(18, 171, 52)');
  });

  it('colours a mention written in another width or case by the member’s key (lib/display-name.ts)', () => {
    const { container } = render(
      <MarkdownRenderer body={'hi @ＤＡＮＡ'} mentionAccounts={[{ name: 'Dana', tag_color: '#12AB34' }]} />,
    );
    const chip = container.querySelector('span[style]') as HTMLElement;
    expect(chip.textContent).toBe('@ＤＡＮＡ');
    expect(chip.style.color).toBe('rgb(18, 171, 52)');
  });

  it('falls back to the default colour when a stored tag colour is not a hex value', () => {
    const { container } = render(
      <MarkdownRenderer body={'hi @Eve'} mentionAccounts={[{ name: 'Eve', tag_color: 'red;position:fixed' }]} />,
    );
    const chip = container.querySelector('span[style]') as HTMLElement;
    expect(chip.textContent).toBe('@Eve');
    expect(chip.getAttribute('style')).not.toContain('fixed');
  });
});

describe('MarkdownRenderer: image sources', () => {
  const srcs = (container: HTMLElement) => Array.from(container.querySelectorAll('img')).map((i) => i.getAttribute('src'));

  it('loads our uploaded files and https images', () => {
    const { container } = render(
      <MarkdownRenderer body={'![a](attachment:64b7f0c2a1b2c3d4e5f60718) ![b](https://example.com/b.png)'} />,
    );
    expect(srcs(container)).toEqual(['/api/files/64b7f0c2a1b2c3d4e5f60718', 'https://example.com/b.png']);
  });

  it('never makes the viewer request another same-origin path', () => {
    const { container } = render(
      <MarkdownRenderer
        body={[
          '![x](attachment:../admin/branch-protect-audit)',
          '![y](/api/admin/branch-protect-audit)',
          '![z](api/projects)',
          '![w](http://example.com/plain-http.png)',
        ].join(' ')}
      />,
    );
    expect(srcs(container)).toEqual([]);
    // The alt text is shown instead.
    expect(container.textContent).toContain('y');
  });
});

describe('MarkdownRenderer: mention chips', () => {
  it('colours a two-word name whole, as the composer inserts it', () => {
    const { container } = render(
      <MarkdownRenderer body={'thanks @Dana Smith and @Bob'} mentionAccounts={[{ name: 'Dana Smith', tag_color: '#12AB34' }]} />,
    );
    const chips = Array.from(container.querySelectorAll('span[style]')).map((s) => s.textContent);
    expect(chips).toContain('@Dana Smith');
    // An unknown @word keeps its default chip, as before.
    expect(chips).toContain('@Bob');
  });
});
