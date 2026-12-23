// @vitest-environment jsdom
/**
 * Collapse (v2.0.10 row 9, B3): opening is the height, then the fade;
 * closing is the fade, then the height; 200 ms in all (100 + 100), CSS
 * ease-in-out; inert while closed; `unmountOnClose` keeps its last content
 * while it closes. Reduced motion: instant.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import Collapse from './Collapse';
import { setReducedMotion } from '@/test-utils/reduced-motion';
import { DURATION } from '@/lib/motion';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const HALF = 'calc(var(--motion-slow) / 2)';
const EASE = 'var(--motion-ease-css-in-out)';

function parts(root: HTMLElement) {
  const outer = root.querySelector('[data-collapse]') as HTMLElement;
  return { outer, inner: outer.firstElementChild as HTMLElement };
}

describe('Collapse, with motion', () => {
  beforeEach(() => setReducedMotion(false));

  it('opens: the height first, then the fade; closes: the fade first, then the height', () => {
    const view = render(
      <Collapse open={false}>
        <button>Inside</button>
      </Collapse>,
    );
    const { outer, inner } = parts(view.container);
    expect(outer.style.gridTemplateRows).toBe('0fr');
    expect(inner.style.opacity).toBe('0');
    expect(inner.hasAttribute('inert')).toBe(true);
    // Kept mounted while closed.
    expect(screen.getByText('Inside')).toBeTruthy();

    view.rerender(
      <Collapse open>
        <button>Inside</button>
      </Collapse>,
    );
    expect(inner.hasAttribute('inert')).toBe(false);
    act(() => vi.advanceTimersByTime(16));
    expect(outer.style.gridTemplateRows).toBe('1fr');
    expect(outer.style.transition).toBe(`grid-template-rows ${HALF} ${EASE} 0ms`);
    expect(inner.style.opacity).toBe('1');
    expect(inner.style.transition).toBe(`opacity ${HALF} ${EASE} ${HALF}`);

    view.rerender(
      <Collapse open={false}>
        <button>Inside</button>
      </Collapse>,
    );
    expect(outer.style.gridTemplateRows).toBe('0fr');
    expect(outer.style.transition).toBe(`grid-template-rows ${HALF} ${EASE} ${HALF}`);
    expect(inner.style.opacity).toBe('0');
    expect(inner.style.transition).toBe(`opacity ${HALF} ${EASE} 0ms`);
    expect(inner.hasAttribute('inert')).toBe(true);
  });

  it('unmountOnClose: mounts on open, keeps its last words while it closes, then leaves', () => {
    const Err = ({ message }: { message: string | null }) => (
      <Collapse open={!!message} unmountOnClose>
        <p>{message}</p>
      </Collapse>
    );
    const view = render(<Err message={null} />);
    expect(view.container.querySelector('[data-collapse]')).toBeNull();

    view.rerender(<Err message="Title is required" />);
    expect(screen.getByText('Title is required')).toBeTruthy();

    view.rerender(<Err message={null} />);
    expect(screen.getByText('Title is required')).toBeTruthy();
    act(() => vi.advanceTimersByTime(DURATION.slow));
    expect(screen.queryByText('Title is required')).toBeNull();
    expect(view.container.querySelector('[data-collapse]')).toBeNull();
  });

  it('appear: a row added open plays its opening', () => {
    const view = render(
      <Collapse open appear>
        <span>new row</span>
      </Collapse>,
    );
    const { outer } = parts(view.container);
    expect(outer.style.gridTemplateRows).toBe('0fr');
    act(() => vi.advanceTimersByTime(16));
    expect(outer.style.gridTemplateRows).toBe('1fr');
  });
});

describe('Collapse, reduced motion (the default in tests)', () => {
  it('opens and closes at once; unmountOnClose leaves in the same render', () => {
    const view = render(
      <Collapse open={false} unmountOnClose>
        <span>note</span>
      </Collapse>,
    );
    view.rerender(
      <Collapse open unmountOnClose>
        <span>note</span>
      </Collapse>,
    );
    expect(parts(view.container).outer.style.gridTemplateRows).toBe('1fr');
    view.rerender(
      <Collapse open={false} unmountOnClose>
        <span>note</span>
      </Collapse>,
    );
    expect(screen.queryByText('note')).toBeNull();
  });
});
