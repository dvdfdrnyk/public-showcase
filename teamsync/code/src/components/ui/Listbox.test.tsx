// @vitest-environment jsdom
/**
 * Listbox (v2.0.10 5d and C3): a TeamSync-styled select-only combobox with a
 * native select's keys. Closed: the arrows, Home, End and typing change the
 * value; Enter, Space and Alt+Down open it. Open: the arrows, Home, End and
 * typing move the highlight; Enter and Space choose; Escape closes with no
 * change; Tab leaves; blur and a click outside keep the value.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import Listbox, { type ListboxOption } from './Listbox';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const OPTIONS: ListboxOption[] = [
  { value: '', label: '— none selected —' },
  { value: 'a', label: 'Apollo' },
  { value: 'b', label: 'Beacon' },
  { value: 'b2', label: 'Bridge' },
  { value: 'c', label: 'Comet' },
];

function Harness({ initial = '', onChange }: { initial?: string; onChange?: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <div>
      <span id="lbl">Project</span>
      <Listbox
        labelledBy="lbl"
        testId="memory-project-select"
        value={value}
        options={OPTIONS}
        onChange={(v) => {
          setValue(v);
          onChange?.(v);
        }}
      />
      <button>elsewhere</button>
    </div>
  );
}

const box = () => screen.getByRole('combobox', { name: 'Project' });
const key = (k: string, extra: Partial<KeyboardEventInit> = {}) => fireEvent.keyDown(box(), { key: k, ...extra });
const list = () => screen.queryByRole('listbox');
const active = () => {
  const id = box().getAttribute('aria-activedescendant');
  return id ? document.getElementById(id)?.textContent : null;
};

describe('Listbox: the ARIA select-only combobox', () => {
  it('is a combobox named by its label, showing the chosen option, with the test hook', () => {
    render(<Harness initial="b" />);
    expect(box().getAttribute('aria-haspopup')).toBe('listbox');
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(box().textContent).toBe('Beacon');
    expect(screen.getByTestId('memory-project-select')).toBe(box());
    expect(box().tabIndex).toBe(0);
  });

  it('open: a listbox of options, the chosen one aria-selected and highlighted', () => {
    render(<Harness initial="b" />);
    fireEvent.click(box());
    expect(box().getAttribute('aria-expanded')).toBe('true');
    const lb = screen.getByRole('listbox', { name: 'Project' });
    expect(box().getAttribute('aria-controls')).toBe(lb.id);
    const options = within(lb).getAllByRole('option');
    expect(options).toHaveLength(5);
    expect(options[2].getAttribute('aria-selected')).toBe('true');
    expect(options[1].getAttribute('aria-selected')).toBe('false');
    expect(active()).toBe('Beacon');
  });
});

describe('Listbox keys, closed (a native select)', () => {
  it('the arrows change the value without opening; Home and End jump', () => {
    const onChange = vi.fn();
    render(<Harness initial="a" onChange={onChange} />);
    key('ArrowDown');
    expect(box().textContent).toBe('Beacon');
    expect(list()).toBeNull();
    key('ArrowUp');
    key('ArrowUp');
    expect(box().textContent).toBe('— none selected —');
    key('ArrowUp');
    expect(box().textContent).toBe('— none selected —');
    key('End');
    expect(box().textContent).toBe('Comet');
    key('ArrowDown');
    expect(box().textContent).toBe('Comet');
    key('Home');
    expect(box().textContent).toBe('— none selected —');
    expect(onChange).toHaveBeenCalledTimes(5);
  });

  it('typing jumps to the first option that starts with it; a repeated letter cycles', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    render(<Harness />);
    key('b');
    expect(box().textContent).toBe('Beacon');
    key('b');
    expect(box().textContent).toBe('Bridge');
    key('b');
    expect(box().textContent).toBe('Beacon');
    vi.advanceTimersByTime(600);
    key('c');
    expect(box().textContent).toBe('Comet');
    vi.advanceTimersByTime(600);
    key('b');
    key('r');
    expect(box().textContent).toBe('Bridge');
    expect(list()).toBeNull();
  });

  it('Enter, Space and Alt+Down open it', () => {
    render(<Harness />);
    key('Enter');
    expect(list()).toBeTruthy();
    key('Escape');
    expect(list()).toBeNull();
    key(' ');
    expect(list()).toBeTruthy();
    key('Escape');
    key('ArrowDown', { altKey: true });
    expect(list()).toBeTruthy();
  });

  it('Escape while closed is left for the page (not taken)', () => {
    render(<Harness />);
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    box().dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('Listbox keys, open', () => {
  it('the arrows, Home and End move the highlight only; Enter chooses and closes', () => {
    render(<Harness initial="a" />);
    key('Enter');
    expect(active()).toBe('Apollo');
    key('ArrowDown');
    key('ArrowDown');
    expect(active()).toBe('Bridge');
    expect(box().textContent).toBe('Apollo');
    key('End');
    expect(active()).toBe('Comet');
    key('Home');
    expect(active()).toBe('— none selected —');
    key('ArrowDown');
    key('ArrowDown');
    key('Enter');
    expect(list()).toBeNull();
    expect(box().textContent).toBe('Beacon');
  });

  it('Space chooses; typing moves the highlight', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    render(<Harness />);
    key('Enter');
    key('c');
    expect(active()).toBe('Comet');
    vi.advanceTimersByTime(600);
    key(' ');
    expect(list()).toBeNull();
    expect(box().textContent).toBe('Comet');
  });

  it('Escape closes with no change (and is taken, so an overlay stays open)', () => {
    render(<Harness initial="a" />);
    key('Enter');
    key('ArrowDown');
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      box().dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(list()).toBeNull();
    expect(box().textContent).toBe('Apollo');
  });

  it('Tab leaves and keeps the value; blur keeps the value', () => {
    render(<Harness initial="a" />);
    key('Enter');
    key('ArrowDown');
    key('Tab');
    expect(list()).toBeNull();
    expect(box().textContent).toBe('Apollo');

    key('Enter');
    key('ArrowDown');
    fireEvent.blur(box());
    expect(list()).toBeNull();
    expect(box().textContent).toBe('Apollo');
  });
});

describe('Listbox mouse', () => {
  it('a click opens and closes it; a click on an option chooses it; a click outside keeps the value', () => {
    render(<Harness initial="a" />);
    fireEvent.click(box());
    fireEvent.click(screen.getByRole('option', { name: 'Comet' }));
    expect(list()).toBeNull();
    expect(box().textContent).toBe('Comet');

    fireEvent.click(box());
    expect(list()).toBeTruthy();
    fireEvent.click(box());
    expect(list()).toBeNull();

    fireEvent.click(box());
    fireEvent.mouseMove(screen.getByRole('option', { name: 'Apollo' }));
    expect(active()).toBe('Apollo');
    fireEvent.mouseDown(screen.getByRole('button', { name: 'elsewhere' }));
    expect(list()).toBeNull();
    expect(box().textContent).toBe('Comet');
  });

  it('a press on an option keeps the focus on the combobox (no blur first)', () => {
    render(<Harness />);
    fireEvent.click(box());
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    screen.getByRole('option', { name: 'Apollo' }).dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
