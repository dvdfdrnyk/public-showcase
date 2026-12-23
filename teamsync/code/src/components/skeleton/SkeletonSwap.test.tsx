// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import SkeletonSwap from './SkeletonSwap';
import { DURATION } from '@/lib/motion';
import { setReducedMotion } from '@/test-utils/reduced-motion';

/**
 * Row 10's crossfade (v2.0.10 batch 6): "Loading shows only the skeleton,
 * Loaded only the content", with a 120 ms crossfade between, no stagger.
 */

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const skeleton = <div data-testid="the-skeleton">skeleton</div>;
const layers = (container: HTMLElement) => [...container.firstElementChild!.children] as HTMLElement[];

describe('SkeletonSwap, with motion', () => {
  beforeEach(() => setReducedMotion(false));

  it('while loading shows only the skeleton, hidden from assistive tech and inert', () => {
    const { container } = render(
      <SkeletonSwap loading skeleton={skeleton}>
        <p>content</p>
      </SkeletonSwap>,
    );
    expect(screen.getByTestId('the-skeleton')).toBeTruthy();
    expect(screen.queryByText('content')).toBeNull();
    const [layer] = layers(container);
    expect(layer.getAttribute('aria-hidden')).toBe('true');
    expect(layer.hasAttribute('inert')).toBe(true);
    expect(layer.style.opacity).toBe('1');
    expect(container.firstElementChild!.getAttribute('aria-busy')).toBe('true');
  });

  it('content that is ready on the first render shows at once, with no skeleton and nothing to fade', () => {
    const { container } = render(
      <SkeletonSwap loading={false} skeleton={skeleton}>
        <p>content</p>
      </SkeletonSwap>,
    );
    expect(screen.queryByTestId('the-skeleton')).toBeNull();
    const [layer] = layers(container);
    expect(layer.style.opacity).toBe('1');
    expect(layer.dataset.state).toBe('open');
  });

  it('crossfades over 120 ms: the skeleton fades out as the content fades in, then the skeleton unmounts', () => {
    const { container, rerender } = render(
      <SkeletonSwap loading skeleton={skeleton}>
        <p>content</p>
      </SkeletonSwap>,
    );
    rerender(
      <SkeletonSwap loading={false} skeleton={skeleton}>
        <p>content</p>
      </SkeletonSwap>,
    );
    let [sk, content] = layers(container);
    expect(sk.style.opacity).toBe('0');
    expect(sk.dataset.state).toBe('closing');
    expect(content.style.opacity).toBe('0');

    act(() => {
      vi.advanceTimersToNextFrame();
    });
    [sk, content] = layers(container);
    expect(content.style.opacity).toBe('1');

    act(() => {
      vi.advanceTimersByTime(DURATION.crossfade);
    });
    expect(screen.queryByTestId('the-skeleton')).toBeNull();
    expect(layers(container)).toHaveLength(1);
    expect(screen.getByText('content')).toBeTruthy();
  });

  it('keeps one instance across a page’s two returns (loading, then loaded)', () => {
    function Page({ ready }: { ready: boolean }) {
      if (!ready) return <SkeletonSwap loading skeleton={skeleton} />;
      return (
        <SkeletonSwap loading={false} skeleton={skeleton}>
          <p>content</p>
        </SkeletonSwap>
      );
    }
    const { container, rerender } = render(<Page ready={false} />);
    rerender(<Page ready />);
    // Both layers are there while the crossfade plays: the same instance saw loading end.
    expect(layers(container)).toHaveLength(2);
  });
});

describe('SkeletonSwap, reduced motion', () => {
  it('swaps at once', () => {
    const { container, rerender } = render(
      <SkeletonSwap loading skeleton={skeleton}>
        <p>content</p>
      </SkeletonSwap>,
    );
    rerender(
      <SkeletonSwap loading={false} skeleton={skeleton}>
        <p>content</p>
      </SkeletonSwap>,
    );
    expect(screen.queryByTestId('the-skeleton')).toBeNull();
    const [content] = layers(container);
    expect(content.style.opacity).toBe('1');
  });
});
