// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import DrawCheck, { DRAW_CHECK_PATH } from './DrawCheck';

/**
 * B5 (v2.0.10): TeamSync's TODAY check, one component for the TODAY toggle
 * (row 7) and the save status (row 6). The draw itself (350 ms, after its
 * container's motion) is CSS; here: the path, when the draw class is on, and
 * that nothing fades the check.
 */

afterEach(() => cleanup());

const path = (c: HTMLElement) => c.querySelector('path') as SVGPathElement;

describe('DrawCheck', () => {
  it('draws TeamSync’s own check, with no fade of its own', () => {
    const { container } = render(<DrawCheck drawn={false} />);
    const svg = container.querySelector('svg')!;
    expect(path(container).getAttribute('d')).toBe(DRAW_CHECK_PATH);
    expect(DRAW_CHECK_PATH).toBe('M 2 7 L 6 11 L 12 3');
    expect(svg.getAttribute('viewBox')).toBe('0 0 14 14');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    // B5: the old 250 ms svg fade ran with the draw and hid it.
    expect(svg.getAttribute('class') ?? '').not.toMatch(/opacity|transition|duration/);
    // Off: undrawn, the dash covers it all.
    expect(path(container).style.strokeDasharray).toBe('20');
    expect(path(container).style.strokeDashoffset).toBe('20');
    expect(path(container).getAttribute('class')).toBeNull();
  });

  it('draws when it turns on, and again each time', () => {
    const { container, rerender } = render(<DrawCheck drawn={false} />);
    rerender(<DrawCheck drawn />);
    expect(path(container).getAttribute('class')).toBe('animate-draw-check');
    expect(path(container).style.strokeDashoffset).toBe('0');
    rerender(<DrawCheck drawn={false} />);
    expect(path(container).getAttribute('class')).toBeNull();
    rerender(<DrawCheck drawn />);
    expect(path(container).getAttribute('class')).toBe('animate-draw-check');
  });

  it('one already on when the page loads shows drawn, with no draw; drawOnMount draws it', () => {
    const { container } = render(<DrawCheck drawn />);
    expect(path(container).getAttribute('class')).toBeNull();
    expect(path(container).style.strokeDashoffset).toBe('0');
    cleanup();
    const second = render(<DrawCheck drawn drawOnMount />);
    expect(path(second.container).getAttribute('class')).toBe('animate-draw-check');
  });

  it('starts the draw after a token delay, set on the check', () => {
    const { container } = render(<DrawCheck drawn={false} delay="var(--motion-base)" />);
    const svg = container.querySelector('svg')!;
    expect(svg.style.getPropertyValue('--draw-check-delay')).toBe('var(--motion-base)');
  });
});
