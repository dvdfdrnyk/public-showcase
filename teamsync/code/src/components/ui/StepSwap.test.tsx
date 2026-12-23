// @vitest-environment jsdom
/**
 * StepSwap (v2.0.10 row 9, wizard steps): the old step fades out, the height
 * moves, the new step fades in; 200 ms in all (about 67 / 66 / 67), CSS
 * ease-in-out; focus moves to the new step when the old one took it away.
 * Reduced motion: instant, and focus still moves.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import StepSwap from './StepSwap';
import { setReducedMotion } from '@/test-utils/reduced-motion';
import { DURATION } from '@/lib/motion';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const THIRD = DURATION.slow / 3;

function Wizard() {
  const [step, setStep] = useState(1);
  return (
    <StepSwap stepKey={step} data-testid="swap">
      {step === 1 ? (
        <div>
          <p>Step one</p>
          <button onClick={() => setStep(2)}>Next</button>
        </div>
      ) : (
        <div>
          <p>Step two</p>
          <input placeholder="later field" />
        </div>
      )}
    </StepSwap>
  );
}

const swap = () => screen.getByTestId('swap');
const step = () => swap().firstElementChild as HTMLElement;

describe('StepSwap, with motion', () => {
  beforeEach(() => setReducedMotion(false));

  it('fades the old step out, swaps and moves the height, fades the new one in; focus goes to the new step', () => {
    render(<Wizard />);
    const next = screen.getByRole('button', { name: 'Next' });
    next.focus();
    fireEvent.click(next);

    // Out: the old step stays while it fades.
    expect(swap().dataset.state).toBe('out');
    expect(screen.getByText('Step one')).toBeTruthy();
    expect(step().style.opacity).toBe('0');
    expect(step().style.transition).toBe('opacity calc(var(--motion-slow) / 3) var(--motion-ease-css-in-out)');

    act(() => vi.advanceTimersByTime(THIRD));
    expect(swap().dataset.state).toBe('resize');
    expect(screen.queryByText('Step one')).toBeNull();
    expect(screen.getByText('Step two')).toBeTruthy();
    expect(step().style.opacity).toBe('0');
    expect(swap().style.transition).toBe('height calc(var(--motion-slow) / 3) var(--motion-ease-css-in-out)');
    // The Next button left with its step: focus is on the new step.
    expect(document.activeElement).toBe(step());

    act(() => vi.advanceTimersByTime(THIRD));
    expect(swap().dataset.state).toBe('in');
    expect(step().style.opacity).toBe('1');
    expect(swap().style.height).toBe('');

    act(() => vi.advanceTimersByTime(THIRD));
    expect(swap().dataset.state).toBe('idle');
  });
});

describe('StepSwap, reduced motion (the default in tests)', () => {
  it('swaps at once and moves focus to the new step', () => {
    render(<Wizard />);
    const next = screen.getByRole('button', { name: 'Next' });
    next.focus();
    fireEvent.click(next);
    expect(swap().dataset.state).toBe('idle');
    expect(screen.queryByText('Step one')).toBeNull();
    expect(screen.getByText('Step two')).toBeTruthy();
    expect(document.activeElement).toBe(step());
  });

  it('leaves focus alone when the new step focuses a field itself', () => {
    function AutoFocusWizard() {
      const [s, setS] = useState(1);
      return (
        <StepSwap stepKey={s}>
          {s === 1 ? <button onClick={() => setS(2)}>Next</button> : <input autoFocus placeholder="url" />}
        </StepSwap>
      );
    }
    render(<AutoFocusWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(document.activeElement).toBe(screen.getByPlaceholderText('url'));
  });
});
