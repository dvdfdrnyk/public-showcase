// @vitest-environment jsdom
/**
 * ProjectForm, v2.0.10 row 9:
 *   - the path rows have stable ids: removing one takes that row (with its
 *     error), not the last one, and a row being removed closes where it is
 *     before it leaves;
 *   - a new path row opens (it appears);
 *   - Cadence and Label open and close with the Date-bucketed mode;
 *   - a field's error line closes while keeping its words.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import ProjectForm from './ProjectForm';
import { setReducedMotion } from '@/test-utils/reduced-motion';
import { DURATION } from '@/lib/motion';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }),
}));

beforeEach(() => {
  global.fetch = vi.fn() as unknown as typeof fetch;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderForm() {
  return render(
    <ProjectForm mode="create" availableTags={[]} onSuccess={vi.fn()} onCancel={vi.fn()} trackedPathsEnabled />,
  );
}

const pathFields = () => screen.getAllByPlaceholderText('/path/to/project') as HTMLInputElement[];

describe('path rows with stable ids', () => {
  it('removing the first of two rows keeps the second row, its value and its error', () => {
    renderForm();
    fireEvent.click(screen.getByRole('button', { name: /Add path/ }));
    fireEvent.change(pathFields()[0], { target: { value: '/srv/one' } });
    fireEvent.change(pathFields()[1], { target: { value: '/srv/two\u0007' } });
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'A project' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));
    expect(screen.getByText('Path contains invalid characters.')).toBeTruthy();

    const second = pathFields()[1];
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove path' })[0]);
    expect(pathFields()).toHaveLength(1);
    // The same field (not a re-render of the first): React kept its row.
    expect(pathFields()[0]).toBe(second);
    expect(second.value).toBe('/srv/two\u0007');
    expect(screen.getByText('Path contains invalid characters.')).toBeTruthy();
  });

  it('the last row is cleared, not removed', () => {
    renderForm();
    fireEvent.change(pathFields()[0], { target: { value: '/srv/one' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove path' }));
    expect(pathFields()).toHaveLength(1);
    expect(pathFields()[0].value).toBe('');
  });

  it('with motion: a new row opens; a removed row closes in its place, then leaves', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    setReducedMotion(false);
    renderForm();
    fireEvent.click(screen.getByRole('button', { name: /Add path/ }));
    const rowOf = (input: HTMLElement) => input.closest('[data-collapse]') as HTMLElement;
    const added = pathFields()[1];
    expect(rowOf(added).style.gridTemplateRows).toBe('0fr');
    act(() => vi.advanceTimersByTime(16));
    expect(rowOf(added).style.gridTemplateRows).toBe('1fr');

    fireEvent.change(pathFields()[0], { target: { value: '/srv/one' } });
    const first = pathFields()[0];
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove path' })[0]);
    // Still on screen, closing (inert), and no longer counted.
    expect(first.isConnected).toBe(true);
    expect(rowOf(first).dataset.state).toBe('closing');
    expect(screen.getByText(/^\(1\/\d+\)$/)).toBeTruthy();
    act(() => vi.advanceTimersByTime(DURATION.slow));
    expect(first.isConnected).toBe(false);
    expect(pathFields()).toEqual([added]);
  });
});

describe('Cadence and Label follow the mode (row 9)', () => {
  it('close with Version and open with Date-bucketed', () => {
    renderForm();
    expect(screen.getByLabelText(/^Cadence/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Version' }));
    expect(screen.queryByLabelText(/^Cadence/)).toBeNull();
    expect(screen.queryByLabelText(/^Label/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Date-bucketed' }));
    expect(screen.getByLabelText(/^Cadence/)).toBeTruthy();
    expect(screen.getByLabelText(/^Label/)).toBeTruthy();
  });
});

describe('an error line closes keeping its words', () => {
  it('with motion, the title error fades out with its text, then leaves', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    setReducedMotion(false);
    renderForm();
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'Bad\u0007name' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));
    const error = screen.getByText('Title contains invalid characters.');
    const text = error.textContent;
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: 'Now named' } });
    // Cleared by typing: still showing its words while it closes.
    expect(error.textContent).toBe(text);
    act(() => vi.advanceTimersByTime(DURATION.slow));
    expect(error.isConnected).toBe(false);
  });
});
