// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, screen, fireEvent } from '@testing-library/react';
import {
  ACTION_TEXT_BUTTON_CLASS,
  CardBadges,
  TodayFace,
  actionTodayButtonClass,
  rowTodayButtonClass,
} from './card-pieces';
import { headerTodayButtonClass } from '../project/detail-pieces';
import { EditButton, TodayButton } from '../ProjectActionButtons';
import { DRAW_CHECK_PATH } from '../ui/DrawCheck';

/**
 * Row 7 (v2.0.10), C7 and B5 on the project cards: the TODAY toggle's face,
 * the card badges, and the action buttons on the pill rule.
 */

afterEach(() => cleanup());

describe('the TODAY toggle (row 7, B5)', () => {
  it('is the today-button hook, distinct from the today-badge', () => {
    render(
      <>
        <TodayButton onClick={vi.fn()} isToday />
        <CardBadges isNew={false} isToday />
      </>,
    );
    const button = screen.getByTestId('today-button');
    const badge = screen.getByTestId('today-badge');
    expect(button).not.toBe(badge);
    expect(button.tagName).toBe('BUTTON');
    expect(badge.tagName).toBe('SPAN');
    expect(button.textContent).toBe('Today');
  });

  it('has no spacer: the check’s box has no width when off, and widens when on', () => {
    const { container, rerender } = render(<TodayFace isToday={false} />);
    const check = container.querySelector('.today-check')!;
    expect(check.hasAttribute('data-on')).toBe(false);
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2); // the box and its svg
    expect(container.querySelector('.w-\\[1em\\]')).toBeNull();
    rerender(<TodayFace isToday />);
    expect(container.querySelector('.today-check')!.hasAttribute('data-on')).toBe(true);
    // The word is trimmed to its capitals.
    expect(container.querySelector('.cap-trim')!.textContent).toBe('Today');
  });

  it('draws the check only after the 150 ms widening, and only when it turns on', () => {
    const { container, rerender } = render(<TodayFace isToday={false} />);
    const svg = () => container.querySelector('svg')!;
    expect(svg().style.getPropertyValue('--draw-check-delay')).toBe('var(--motion-base)');
    expect(container.querySelector('path')!.getAttribute('class')).toBeNull();
    rerender(<TodayFace isToday />);
    expect(container.querySelector('path')!.getAttribute('class')).toBe('animate-draw-check');
  });

  it('keeps the check globals.css places by its ink (x 1.293–12.8 of 14: this path, stroke 2, butt caps)', () => {
    const { container } = render(<TodayFace isToday />);
    expect(DRAW_CHECK_PATH).toBe('M 2 7 L 6 11 L 12 3');
    expect(container.querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 14 14');
    const path = container.querySelector('path')!;
    expect(path.getAttribute('d')).toBe(DRAW_CHECK_PATH);
    expect(path.getAttribute('stroke-width')).toBe('2');
    expect(path.getAttribute('stroke-linecap')).toBe('butt');
  });

  it('starts settled: the widening plays only after a press, never on load', () => {
    const onClick = vi.fn();
    const { rerender } = render(<TodayButton onClick={onClick} isToday />);
    const check = () => screen.getByTestId('today-button').querySelector('.today-check')!;
    // On at load: wide and drawn, with nothing to ease (the fonts may still swap in).
    expect(check().hasAttribute('data-on')).toBe(true);
    expect(check().hasAttribute('data-animate')).toBe(false);
    expect(screen.getByTestId('today-button').querySelector('path')!.getAttribute('class')).toBeNull();
    // The state changing by itself (a refresh) still doesn't ease.
    rerender(<TodayButton onClick={onClick} isToday={false} />);
    expect(check().hasAttribute('data-animate')).toBe(false);
    // A press arms it.
    fireEvent.click(screen.getByTestId('today-button'));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(check().hasAttribute('data-animate')).toBe(true);
    rerender(<TodayButton onClick={onClick} isToday />);
    expect(check().hasAttribute('data-animate')).toBe(true);
  });

  it('every TODAY toggle, the card’s, the row’s and the header’s, is on the pill rule', () => {
    for (const cls of [actionTodayButtonClass(true), rowTodayButtonClass(false), headerTodayButtonClass(true)]) {
      expect(cls).toMatch(/\bbtn-trim\b/);
      expect(cls).toMatch(/\bbtn-pad-[\d.]+\b/);
      expect(cls).not.toMatch(/(^|\s)(px|py)-\d/);
    }
  });
});

describe('the card badges', () => {
  it('a collapsed badge is hidden from assistive technology, so a card no longer reads "New Today"', () => {
    const { container, rerender } = render(<CardBadges isNew={false} isToday={false} />);
    expect(container.textContent).toBe('NewToday');
    const [neu, today] = Array.from(container.querySelectorAll('span'));
    expect(neu.getAttribute('aria-hidden')).toBe('true');
    expect(today.getAttribute('aria-hidden')).toBe('true');
    rerender(<CardBadges isNew={false} isToday />);
    expect(neu.getAttribute('aria-hidden')).toBe('true');
    expect(today.hasAttribute('aria-hidden')).toBe(false);
    expect(screen.getByText('Today').closest('[aria-hidden]')).toBeNull();
  });

  it('are pinned to one line plus their padding, so the title row never changes height as the fonts swap in', () => {
    const { container } = render(<CardBadges isNew isToday />);
    for (const badge of Array.from(container.querySelectorAll('span'))) {
      expect(badge.className).toMatch(/(^|\s)h-\(--btn-h\)(\s|$)/);
    }
  });

  it('start settled, and ease only when animate is set (after a change)', () => {
    const { container, rerender } = render(<CardBadges isNew isToday />);
    for (const badge of Array.from(container.querySelectorAll('span'))) expect(badge.style.transition).toBe('');
    rerender(<CardBadges isNew isToday={false} animate />);
    for (const badge of Array.from(container.querySelectorAll('span'))) {
      expect(badge.style.transition).toContain('padding var(--motion-base) var(--motion-ease-css-in-out)');
    }
  });

  it('keep their collapse, with the resting padding on the pill rule', () => {
    const { container, rerender } = render(<CardBadges isNew isToday={false} animate />);
    const [neu, today] = Array.from(container.querySelectorAll('span'));
    for (const badge of [neu, today]) {
      expect(badge.className).toMatch(/\bbtn-trim btn-pad-0\.5\b/);
      expect(badge.className).not.toMatch(/(^|\s)(px|py)-\d/);
      expect(badge.style.transition).toContain('var(--motion-base) var(--motion-ease-css-in-out)');
    }
    // Shown: the class's sides; collapsed: none.
    expect(neu.style.paddingLeft).toBe('');
    expect(neu.style.maxWidth).toBe('6rem');
    expect(today.style.paddingLeft).toBe('0px');
    expect(today.style.paddingRight).toBe('0px');
    expect(today.style.maxWidth).toBe('0px');
    rerender(<CardBadges isNew={false} isToday />);
    expect(neu.style.paddingLeft).toBe('0px');
    expect(today.style.paddingLeft).toBe('');
  });
});

describe('the action buttons', () => {
  it('Edit is on the pill rule, its label in a span so a flex button trims it', () => {
    render(<EditButton onClick={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'Edit' });
    expect(button.className).toBe(ACTION_TEXT_BUTTON_CLASS);
    expect(button.className).toMatch(/\bbtn-trim btn-pad-2\.5\b/);
    expect(button.firstElementChild?.tagName).toBe('SPAN');
  });
});
