// @vitest-environment jsdom
/**
 * Reveal (v2.0.10 rows 5a, 5b, 5d): fade + reveal downward, 100 ms, CSS
 * ease-in-out; it keeps its last children through the exit and ends at
 * `clip-path: none`; an in-flow bar's height follows; an anchored dropdown is
 * fixed under its field, one z above the overlay it's in (Q7). Reduced
 * motion: instant.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useRef, type RefObject } from 'react';
import Reveal, { REVEAL_CLIP_CLOSED, REVEAL_CLIP_OPEN } from './Reveal';
import { OverlayDepthContext } from './overlay-context';
import { Z, popoverZIndex, overlayZIndex } from './overlay-stack';
import { setReducedMotion } from '@/test-utils/reduced-motion';
import { DURATION } from '@/lib/motion';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function List({ open, items }: { open: boolean; items: string[] }) {
  return (
    <Reveal as="ul" open={open} data-testid="list" role="listbox">
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </Reveal>
  );
}

const frame = () => act(() => vi.advanceTimersByTime(16));
const el = () => screen.getByTestId('list');

describe('Reveal, with motion', () => {
  beforeEach(() => setReducedMotion(false));

  it('starts closed with nothing rendered, then reveals: closed styles for a frame, then open, then clip-path none', () => {
    const view = render(<List open={false} items={['a']} />);
    expect(screen.queryByTestId('list')).toBeNull();

    view.rerender(<List open items={['a']} />);
    expect(el().dataset.state).toBe('enter');
    expect(el().style.opacity).toBe('0');
    expect(el().style.clipPath).toBe(REVEAL_CLIP_CLOSED);
    expect(el().style.transition).toContain('opacity var(--motion-quick) var(--motion-ease-css-in-out)');
    expect(el().style.transition).toContain('clip-path var(--motion-quick) var(--motion-ease-css-in-out)');

    frame();
    expect(el().dataset.state).toBe('entering');
    expect(el().style.opacity).toBe('1');
    expect(el().style.clipPath).toBe(REVEAL_CLIP_OPEN);

    act(() => vi.advanceTimersByTime(DURATION.quick));
    expect(el().dataset.state).toBe('open');
    // The shadow is no longer clipped once it is open.
    expect(el().style.clipPath).toBe('none');
  });

  it('closes: the inset comes back for a frame, then it clips upward and fades over 100 ms, keeping its last children', () => {
    const view = render(<List open items={['a', 'b']} />);
    expect(el().dataset.state).toBe('open');

    // The list empties at the moment it closes (the last option picked).
    view.rerender(<List open={false} items={[]} />);
    expect(el().dataset.state).toBe('leave');
    expect(el().style.clipPath).toBe(REVEAL_CLIP_OPEN);
    expect(el().textContent).toBe('ab');
    expect(el().hasAttribute('inert')).toBe(true);
    expect(el().style.pointerEvents).toBe('none');

    frame();
    expect(el().dataset.state).toBe('leaving');
    expect(el().style.opacity).toBe('0');
    expect(el().style.clipPath).toBe(REVEAL_CLIP_CLOSED);
    expect(el().textContent).toBe('ab');

    act(() => vi.advanceTimersByTime(DURATION.quick));
    expect(screen.queryByTestId('list')).toBeNull();
  });

  it('turns straight back when it opens again mid-exit', () => {
    const view = render(<List open items={['a']} />);
    view.rerender(<List open={false} items={['a']} />);
    frame();
    expect(el().dataset.state).toBe('leaving');
    view.rerender(<List open items={['a']} />);
    expect(el().dataset.state).toBe('entering');
    act(() => vi.advanceTimersByTime(DURATION.quick));
    expect(el().dataset.state).toBe('open');
  });

  it('in flow: its height opens and closes over the same 100 ms (grid rows), inert while closed', () => {
    const Bar = ({ open }: { open: boolean }) => (
      <Reveal open={open} keepMounted inFlow data-testid="list">
        <input placeholder="Search" />
      </Reveal>
    );
    const view = render(<Bar open={false} />);
    const wrapper = el().closest('[data-reveal-wrapper]') as HTMLElement;
    expect(wrapper.style.gridTemplateRows).toBe('0fr');
    expect(wrapper.style.transition).toBe('grid-template-rows var(--motion-quick) var(--motion-ease-css-in-out)');
    expect(wrapper.hasAttribute('inert')).toBe(true);
    // Kept mounted: its field is still there.
    expect(screen.getByPlaceholderText('Search')).toBeTruthy();

    view.rerender(<Bar open />);
    frame();
    expect(wrapper.style.gridTemplateRows).toBe('1fr');
    expect(wrapper.hasAttribute('inert')).toBe(false);

    view.rerender(<Bar open={false} />);
    frame();
    act(() => vi.advanceTimersByTime(DURATION.quick));
    expect(wrapper.style.gridTemplateRows).toBe('0fr');
    expect(screen.getByPlaceholderText('Search')).toBeTruthy();
  });
});

describe('Reveal, reduced motion (the default in tests)', () => {
  it('opens and closes in the same render', () => {
    const view = render(<List open={false} items={['a']} />);
    view.rerender(<List open items={['a']} />);
    expect(el().dataset.state).toBe('open');
    expect(el().style.opacity).toBe('1');
    expect(el().style.clipPath).toBe('none');
    view.rerender(<List open={false} items={['a']} />);
    expect(screen.queryByTestId('list')).toBeNull();
  });
});

describe('Reveal anchored under a field (Q7)', () => {
  function Anchored({ depth }: { depth: number }) {
    const ref = useRef<HTMLInputElement>(null);
    return (
      <OverlayDepthContext.Provider value={depth}>
        <input ref={ref} />
        <Reveal open anchor={ref as RefObject<HTMLElement | null>} data-testid="list" className="absolute">
          <span>option</span>
        </Reveal>
      </OverlayDepthContext.Provider>
    );
  }

  it('is fixed under the field, as wide, one z above the overlay it is in', () => {
    const rect = { top: 100, bottom: 130, left: 40, right: 340, width: 300, height: 30, x: 40, y: 100, toJSON: () => ({}) };
    const spy = vi.spyOn(HTMLInputElement.prototype, 'getBoundingClientRect').mockReturnValue(rect as DOMRect);
    render(<Anchored depth={1} />);
    expect(el().style.position).toBe('fixed');
    expect(el().style.top).toBe('134px');
    expect(el().style.left).toBe('40px');
    expect(el().style.width).toBe('300px');
    expect(Number(el().style.zIndex)).toBe(overlayZIndex(1) + 1);
    spy.mockRestore();
  });

  it('on the page (no overlay) it takes the dropdown z', () => {
    render(<Anchored depth={-1} />);
    expect(Number(el().style.zIndex)).toBe(Z.popover);
    expect(popoverZIndex(-1)).toBe(Z.popover);
    expect(popoverZIndex(0)).toBeGreaterThan(overlayZIndex(0));
    expect(popoverZIndex(500)).toBeLessThan(Z.toast);
  });
});
