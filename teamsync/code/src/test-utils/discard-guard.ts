/**
 * Checks for A1 (v2.0.11): an overlay holding the user's input asks before a
 * close would lose it (components/useDiscardGuard.tsx). jsdom tests run under
 * reduced motion, so overlays open and close at once.
 *
 * `onClose` is the overlay's close callback (a mock that leaves it open), and
 * `exits` the buttons that close it: Cancel, and ✕ where it has one. The
 * overlay's own backdrop is the first `overlay-backdrop` on the page.
 */
import { expect } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import type { Mock } from 'vitest';
import { DISCARD_CLOSE_MESSAGE } from '@/components/ConfirmDialog';

type Exits = () => HTMLElement[];

const prompt = () => screen.queryByText(DISCARD_CLOSE_MESSAGE);
const escape = () => fireEvent.keyDown(document, { key: 'Escape' });
const backdrop = () => fireEvent.click(screen.getAllByTestId('overlay-backdrop')[0]);

/** Empty (or as it opened): Escape, the backdrop and every exit close it at once, with no prompt. */
export function expectClosesAtOnce(onClose: Mock, exits: Exits): void {
  const before = onClose.mock.calls.length;
  escape();
  backdrop();
  for (const exit of exits()) fireEvent.click(exit);
  expect(prompt()).toBeNull();
  expect(onClose).toHaveBeenCalledTimes(before + 2 + exits().length);
}

/**
 * With input: Escape, the backdrop and every exit each open the Discard
 * prompt instead of closing. Escape on the prompt and Keep Editing go back to
 * the form; Discard closes it.
 */
export function expectAsksBeforeDiscarding(onClose: Mock, exits: Exits): void {
  const before = onClose.mock.calls.length;

  // Escape asks; Escape on the prompt returns to the form.
  escape();
  expect(prompt()).not.toBeNull();
  escape();
  expect(prompt()).toBeNull();

  // The backdrop asks; Keep Editing returns to the form.
  backdrop();
  expect(prompt()).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Keep Editing' }));
  expect(prompt()).toBeNull();

  // Cancel and ✕ ask too.
  for (const exit of exits()) {
    fireEvent.click(exit);
    expect(prompt()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Keep Editing' }));
    expect(prompt()).toBeNull();
  }
  expect(onClose).toHaveBeenCalledTimes(before);

  // Discard closes it.
  escape();
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(onClose).toHaveBeenCalledTimes(before + 1);
}
