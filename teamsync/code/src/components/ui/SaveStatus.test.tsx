// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, screen, act } from '@testing-library/react';
import { useEffect } from 'react';
import SaveStatus, { SAVE_STATUS_LABELS } from './SaveStatus';
import {
  NOT_SAVED_HOLD_MS,
  SAVED_HOLD_MS,
  SAVING_DELAY_MS,
  useSaveStatus,
  type SaveStatusControls,
} from '@/hooks/useSaveStatus';
import { setReducedMotion } from '@/test-utils/reduced-motion';

/**
 * Row 6 (v2.0.10): one status per save group, one container holding one
 * label. "Saving…" only after 150 ms; "Saved" with the TODAY check drawing in;
 * Q8's "Not saved"; a blocked demo save shows nothing; the container dips and
 * returns once per change. The motion itself is CSS (globals.css
 * `.save-status`); here: the states, the timing and the one container.
 */

const latest: { current: SaveStatusControls | null } = { current: null };
function Harness() {
  const status = useSaveStatus();
  useEffect(() => {
    latest.current = status;
  });
  return <SaveStatus status={status.status} className="mt-3" />;
}
/** The hook's controls, as of the last render. */
const controls = {
  begin: () => latest.current!.begin(),
  succeed: (id: number) => latest.current!.succeed(id),
  fail: (id: number) => latest.current!.fail(id),
  clear: (id: number) => latest.current!.clear(id),
};

const box = () => screen.getByTestId('save-status');
const label = () => box().textContent;

beforeEach(() => {
  vi.useFakeTimers();
  setReducedMotion(false);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('the save status', () => {
  it('uses the approved labels: sentence case, with an ellipsis character', () => {
    expect(SAVE_STATUS_LABELS).toEqual({ saving: 'Saving…', saved: 'Saved', error: 'Not saved' });
    expect(SAVING_DELAY_MS).toBe(150);
  });

  it('is one status container, always there (its height never changes), empty at rest', () => {
    render(<Harness />);
    expect(screen.getAllByTestId('save-status')).toHaveLength(1);
    expect(box().getAttribute('role')).toBe('status');
    expect(box().className).toContain('save-status');
    expect(box().hasAttribute('data-visible')).toBe(false);
    expect(label()).toBe('');
  });

  it('"Saving…" shows only once a save has taken 150 ms', () => {
    render(<Harness />);
    act(() => void controls.begin());
    advance(SAVING_DELAY_MS - 1);
    expect(label()).toBe('');
    advance(1);
    expect(label()).toBe('Saving…');
    expect(box().hasAttribute('data-visible')).toBe(true);
    expect(box().getAttribute('data-state')).toBe('saving');
  });

  it('a quick save goes straight to "Saved", never showing "Saving…", and the check draws after the fade-in', () => {
    render(<Harness />);
    let id = 0;
    act(() => void (id = controls.begin()));
    advance(80);
    act(() => controls.succeed(id));
    expect(label()).toBe('Saved');
    advance(SAVING_DELAY_MS);
    expect(label()).toBe('Saved');
    const path = box().querySelector('svg path')!;
    expect(path.getAttribute('class')).toBe('animate-draw-check');
    expect((box().querySelector('svg') as SVGElement).style.getPropertyValue('--draw-check-delay')).toBe('var(--motion-base)');
  });

  it('"Saving…" then "Saved" is one container that dips once, the label swapping at its middle', () => {
    render(<Harness />);
    let id = 0;
    act(() => void (id = controls.begin()));
    advance(SAVING_DELAY_MS);
    expect(box().getAttribute('data-dip')).toBeNull();
    const container = box();
    act(() => controls.succeed(id));
    // The dip starts; the old label holds until its middle (75 ms).
    expect(box().getAttribute('data-dip')).toBe('a');
    expect(label()).toBe('Saving…');
    advance(74);
    expect(label()).toBe('Saving…');
    advance(1);
    expect(label()).toBe('Saved');
    expect(box()).toBe(container);
    expect(screen.getAllByTestId('save-status')).toHaveLength(1);
    // The check draws once the dip is over: 75 ms after the swap.
    expect((box().querySelector('svg') as SVGElement).style.getPropertyValue('--draw-check-delay')).toBe(
      'calc(var(--motion-base) / 2)',
    );
    // A second change restarts the dip with the other keyframe name.
    act(() => void (id = controls.begin()));
    advance(SAVING_DELAY_MS);
    expect(box().getAttribute('data-dip')).toBe('b');
  });

  it('"Saved" clears after 1.8 s, fading out before the label empties', () => {
    render(<Harness />);
    let id = 0;
    act(() => void (id = controls.begin()));
    act(() => controls.succeed(id));
    advance(SAVED_HOLD_MS);
    expect(box().hasAttribute('data-visible')).toBe(false);
    expect(label()).toBe('Saved');
    advance(150);
    expect(label()).toBe('');
  });

  it('Q8: a failed save shows "Not saved" for 2 s', () => {
    render(<Harness />);
    let id = 0;
    act(() => void (id = controls.begin()));
    advance(SAVING_DELAY_MS);
    act(() => controls.fail(id));
    advance(75);
    expect(label()).toBe('Not saved');
    expect(box().getAttribute('data-state')).toBe('error');
    expect(box().querySelector('svg')).toBeNull();
    advance(NOT_SAVED_HOLD_MS - 75);
    expect(box().hasAttribute('data-visible')).toBe(false);
    advance(150);
    expect(label()).toBe('');
  });

  it('a save the demo refused shows no status', () => {
    render(<Harness />);
    let id = 0;
    act(() => void (id = controls.begin()));
    advance(40);
    act(() => controls.clear(id));
    advance(1000);
    expect(label()).toBe('');
    expect(box().hasAttribute('data-visible')).toBe(false);
  });

  it('overlapping saves: only the latest one’s result shows', () => {
    render(<Harness />);
    let first = 0;
    let second = 0;
    act(() => void (first = controls.begin()));
    act(() => void (second = controls.begin()));
    act(() => controls.fail(first));
    advance(40);
    expect(label()).toBe('');
    act(() => controls.succeed(second));
    expect(label()).toBe('Saved');
  });

  it('under reduced motion every change is instant', () => {
    setReducedMotion(true);
    render(<Harness />);
    let id = 0;
    act(() => void (id = controls.begin()));
    advance(SAVING_DELAY_MS);
    expect(label()).toBe('Saving…');
    act(() => controls.succeed(id));
    expect(label()).toBe('Saved');
  });
});
