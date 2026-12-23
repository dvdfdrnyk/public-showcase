'use client';

import { useState, useRef, useEffect } from 'react';
import { TEXT } from '@/lib/limits';
import Reveal from './ui/Reveal';

/**
 * ClassificationPicker — free-form autocomplete for project classification
 * (Phase 16 D-12). Adapted from TagCombobox.tsx; differs in five ways:
 *
 *   1. Single-select (one string value), not multi-select array
 *   2. Value shape is `string`, not a `{ key, label }` object
 *   3. No identifier normalization — D-12 explicit case-sensitive ('coding'
 *      vs 'Coding' are different values): rendered exactly as typed
 *   4. Empty-state shows the pre-populated heuristic default (D-13) supplied
 *      by the parent via the `value` prop
 *   5. On commit (existing or novel value), dropdown closes — TagCombobox
 *      reopens because it accepts multiple values; we only accept one
 *
 * Readonly mode (D-06): when the source repo's `.team-sync.yml` already
 * declares a classification, this component renders the value as static text
 * with a "(from .team-sync.yml)" annotation. No input, no dropdown — the yml
 * is the source of truth and the import UI must not overwrite it.
 */

interface ClassificationPickerProps {
  value: string;
  /** Hardcoded baseline pinned to the top of the dropdown (D-12). */
  baseline: string[];
  /** DB-derived distinct classifications across existing projects (D-12). */
  suggestions: string[];
  onChange: (next: string) => void;
  readOnly?: boolean;
}

export default function ClassificationPicker({
  value,
  baseline,
  suggestions,
  onChange,
  readOnly = false,
}: ClassificationPickerProps) {
  const [inputValue, setInputValue] = useState(value);
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Sync inputValue with `value` prop when parent updates it (e.g., probe
  // response arrives and parent recomputes the heuristic default).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync local input to the `value` prop when the parent recomputes it (prop sync); genuine effect
    setInputValue(value);
  }, [value]);

  // Close dropdown on outside click (verbatim TagCombobox lines 62-70).
  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Readonly mode (D-06): static display with yml-source annotation. Renders
  // before any editable-mode logic so onChange never fires accidentally.
  if (readOnly) {
    return (
      <div className="text-xs text-[#A39C8F]">
        <span className="text-[#EFECE7]">{value}</span>{' '}
        <span className="text-[#A39C8F]/60">(from .team-sync.yml)</span>
      </div>
    );
  }

  // Build option list: baseline first (annotated), then DB suggestions
  // alphabetically, deduplicated against baseline.
  const baselineSet = new Set(baseline);
  const dedupedSuggestions = suggestions
    .filter((s) => !baselineSet.has(s))
    .slice()
    .sort();
  const allOptions = [...baseline, ...dedupedSuggestions];

  // Case-INSENSITIVE filter for visibility (typeahead UX); commits remain
  // case-SENSITIVE (D-12). Typing 'Coding' when 'coding' exists is allowed —
  // the create-option will surface 'Coding' as a NEW value.
  //
  // When the input is empty OR exactly matches the committed `value` prop,
  // show ALL options. This avoids the "open dropdown shows only items matching
  // the pre-populated default" UX trap — focus should always reveal the full
  // option set; only ACTIVE typing (different from the committed value) should
  // narrow it.
  const trimmedInput = inputValue.trim();
  const isUserTyping = trimmedInput.length > 0 && trimmedInput !== value;
  const filteredOptions = allOptions.filter((opt) => {
    if (!isUserTyping) return true;
    return opt.toLowerCase().includes(trimmedInput.toLowerCase());
  });

  // Case-SENSITIVE exact-match check for the create-option (D-12). 'coding'
  // existing does NOT block creating 'Coding'.
  const hasExactMatch = allOptions.some((opt) => opt === trimmedInput);
  const showCreateOption = trimmedInput.length > 0 && !hasExactMatch;

  function handleCommit(next: string): void {
    onChange(next);
    setInputValue(next);
    setIsOpen(false);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>): void {
    if (e.key === 'Enter' && trimmedInput.length > 0) {
      e.preventDefault();
      handleCommit(trimmedInput);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <input
        type="text"
        ref={inputRef}
        value={inputValue}
        onChange={(e) => {
          setInputValue(e.target.value);
          setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
        onClick={() => setIsOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder="Classification (e.g. coding)"
        aria-label="Classification"
        maxLength={TEXT.classification}
        className="w-full border border-[#2E2E2E] bg-[#232323] px-3 py-1.5 text-sm text-[#EFECE7] placeholder:text-[#A39C8F] focus:outline-none focus:border-[#EFECE7] transition-colors"
      />

      {/* 5b: the list fades and reveals downward, 100 ms. Q7: fixed under
          the field, so Import's scroller never cuts it off. */}
      <Reveal
        as="ul"
        open={isOpen && (filteredOptions.length > 0 || showCreateOption)}
        anchor={inputRef}
        className="absolute z-10 mt-1 w-full bg-[#232323] border border-[#2E2E2E] shadow-2xl max-h-48 overflow-y-auto"
        role="listbox"
      >
          {filteredOptions.map((opt) => (
            <li key={opt}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleCommit(opt);
                }}
                className="w-full text-left px-3 py-2 text-sm text-[#EFECE7] hover:bg-[#2E2E2E] transition-colors"
              >
                {opt}
                {baselineSet.has(opt) && (
                  <span className="ml-1 text-xs text-[#A39C8F]">(baseline)</span>
                )}
              </button>
            </li>
          ))}
          {showCreateOption && (
            <li>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleCommit(trimmedInput);
                }}
                className="w-full text-left px-3 py-2 text-sm text-[#DEDEDE] hover:bg-[#2E2E2E] transition-colors"
              >
                Use new classification: &lsquo;{trimmedInput}&rsquo;
              </button>
            </li>
          )}
      </Reveal>
    </div>
  );
}
