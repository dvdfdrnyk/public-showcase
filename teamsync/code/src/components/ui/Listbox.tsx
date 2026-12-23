'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import Reveal from './Reveal';

/**
 * A TeamSync-styled list that replaces a native `<select>` (v2.0.10 motion
 * pass, `david-teamsync-motion-polish.md` 5d and C3: "Yes, replace them"),
 * for the memory page's Project and Preset pickers. The list opens with 5d's
 * reveal: fade + reveal downward, 100 ms, CSS ease-in-out (`Reveal`).
 *
 * The WAI-ARIA select-only combobox: a focusable `role="combobox"` labelled by
 * the visible label (`labelledBy`), with `aria-expanded`, `aria-controls`
 * and `aria-activedescendant`; the popup is a `role="listbox"` of
 * `role="option"`s, the chosen one `aria-selected`.
 *
 * The keys are a native select's (C3, "the same keys"):
 * - closed: the arrows (and Home, End) change the value without opening, and
 *   typing jumps to the first option that starts with what was typed (a
 *   repeated letter cycles); Enter, Space or Alt+Down open it;
 * - open: the arrows, Home, End and typing move the highlight; Enter or Space
 *   chooses it and closes; Escape closes with no change; Tab leaves;
 * - blur (Tab, a click elsewhere) keeps the value.
 *
 * Mouse: a click opens or closes it, a click on an option chooses it, a click
 * outside closes it.
 */

export interface ListboxOption {
  value: string;
  label: string;
}

export interface ListboxProps {
  value: string;
  options: ListboxOption[];
  onChange: (value: string) => void;
  /** The id of the visible label. */
  labelledBy: string;
  /** Test hook on the combobox (e.g. `memory-project-select`). */
  testId?: string;
  disabled?: boolean;
  className?: string;
}

/** How long typed letters stay one search, as a native select. */
export const TYPEAHEAD_MS = 500;

export default function Listbox({
  value,
  options,
  onChange,
  labelledBy,
  testId,
  disabled = false,
  className = '',
}: ListboxProps) {
  const baseId = useId();
  const listId = `${baseId}-listbox`;
  const optionId = (i: number) => `${baseId}-option-${i}`;

  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;

  function openList(): void {
    if (disabled) return;
    setActive(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  }

  function choose(index: number): void {
    const option = options[index];
    if (option && option.value !== value) onChange(option.value);
  }

  /** The option typed letters lead to, searching on from `from`; -1 if none. */
  function typeahead(key: string, from: number): number {
    const now = Date.now();
    const t = typed.current;
    t.text = now - t.at > TYPEAHEAD_MS ? key : t.text + key;
    t.at = now;
    const text = t.text.toLowerCase();
    const repeated = [...text].every((c) => c === text[0]);
    const search = repeated ? text[0] : text;
    // A new search (or one letter repeated) moves past the current option.
    const start = repeated ? from + 1 : Math.max(from, 0);
    for (let k = 0; k < options.length; k++) {
      const i = (start + k + options.length) % options.length;
      if (options[i].label.toLowerCase().startsWith(search)) return i;
    }
    return -1;
  }

  function typing(): boolean {
    return typed.current.text !== '' && Date.now() - typed.current.at <= TYPEAHEAD_MS;
  }

  function isPrintable(e: KeyboardEvent): boolean {
    return e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
    if (disabled || options.length === 0) return;
    const last = options.length - 1;

    if (!open) {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.altKey) {
        e.preventDefault();
        openList();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        choose(Math.min(selectedIndex + 1, last));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        choose(selectedIndex < 0 ? 0 : Math.max(selectedIndex - 1, 0));
      } else if (e.key === 'Home') {
        e.preventDefault();
        choose(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        choose(last);
      } else if (e.key === 'Enter' || (e.key === ' ' && !typing())) {
        e.preventDefault();
        openList();
      } else if (isPrintable(e)) {
        e.preventDefault();
        const i = typeahead(e.key, selectedIndex);
        if (i >= 0) choose(i);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, last));
    } else if (e.key === 'ArrowUp' && e.altKey) {
      e.preventDefault();
      choose(active);
      setOpen(false);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(last);
    } else if (e.key === 'Enter' || (e.key === ' ' && !typing())) {
      e.preventDefault();
      choose(active);
      setOpen(false);
    } else if (e.key === 'Escape') {
      // Closes the list only: an overlay around it doesn't take this Escape.
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'Tab') {
      // Tab leaves; the value stays.
      setOpen(false);
    } else if (isPrintable(e)) {
      e.preventDefault();
      const i = typeahead(e.key, active);
      if (i >= 0) setActive(i);
    }
  }

  // A click outside closes it, keeping the value.
  useEffect(() => {
    if (!open) return;
    function onMouseDown(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [open]);

  // Keep the highlighted option in view as it moves.
  useEffect(() => {
    if (!open || active < 0) return;
    const el = document.getElementById(`${baseId}-option-${active}`);
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active, baseId]);

  return (
    <div ref={wrapperRef} className={`relative ${className}`}>
      <div
        role="combobox"
        tabIndex={disabled ? -1 : 0}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-labelledby={labelledBy}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        aria-disabled={disabled || undefined}
        data-testid={testId}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
        className="w-full flex items-center justify-between gap-2 border bg-[#121212] px-3 py-2 text-sm text-[#EFECE7] border-[#2E2E2E] outline-none focus:border-[#EFECE7] cursor-pointer select-none aria-disabled:opacity-50 aria-disabled:cursor-default"
      >
        <span className="truncate">{selected?.label ?? ''}</span>
        <svg
          width="10"
          height="10"
          viewBox="0 0 12 12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className="flex-shrink-0 text-[#A39C8F]"
        >
          <path d="M2 4l4 4 4-4" />
        </svg>
      </div>

      <Reveal
        as="ul"
        open={open}
        id={listId}
        role="listbox"
        aria-labelledby={labelledBy}
        className="absolute left-0 right-0 top-full mt-1 z-20 max-h-60 overflow-y-auto bg-[#232323] border border-[#2E2E2E] shadow-2xl py-1"
      >
        {options.map((option, i) => (
          <li
            key={option.value}
            id={optionId(i)}
            role="option"
            aria-selected={option.value === value}
            // Keeps the focus on the combobox, so it doesn't blur and close first.
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => {
              if (active !== i) setActive(i);
            }}
            onClick={() => {
              choose(i);
              setOpen(false);
            }}
            className={`px-3 py-2 text-sm cursor-pointer truncate ${
              i === active ? 'bg-[#2E2E2E]' : ''
            } ${option.value === value ? 'text-[#EFECE7] font-medium' : 'text-[#DEDEDE]'}`}
          >
            {option.label}
          </li>
        ))}
      </Reveal>
    </div>
  );
}

export { Listbox };
