'use client';

import { useState, useRef, useEffect } from 'react';
import TagChip from './TagChip';
import Reveal from './ui/Reveal';
import { normalizeSlug } from '@/lib/slugify';
import { COUNT, TEXT, tooManyMessage } from '@/lib/limits';

/** Shown in the dropdown once a project has as many tags as it can hold. */
export const TAGS_FULL_MESSAGE = tooManyMessage('A project', COUNT.tagsPerProject, 'tags');

interface TagComboboxProps {
  availableTags: { slug: string; label: string }[];
  selectedTags: { slug: string; label: string }[];
  onAdd: (tag: { slug: string; label: string }) => void;
  onRemove: (slug: string) => void;
}

export default function TagCombobox({
  availableTags,
  selectedTags,
  onAdd,
  onRemove,
}: TagComboboxProps) {
  const [inputValue, setInputValue] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedSlugs = new Set(selectedTags.map((t) => t.slug));
  // A project holds at most COUNT.tagsPerProject tags: past that, nothing is offered.
  const full = selectedTags.length >= COUNT.tagsPerProject;

  const filteredTags = availableTags.filter((tag) => {
    if (selectedSlugs.has(tag.slug)) return false;
    if (!inputValue) return true;
    const q = inputValue.toLowerCase();
    return tag.label.toLowerCase().includes(q) || tag.slug.includes(q);
  });

  const normalizedInput = normalizeSlug(inputValue);
  const hasExactSlugMatch = availableTags.some((t) => t.slug === normalizedInput);
  const showCreateOption =
    !full && inputValue.trim().length > 0 && normalizedInput.length > 0 && !hasExactSlugMatch;
  const offeredTags = full ? [] : filteredTags;

  function reopenInput() {
    setIsOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function handleSelectExisting(tag: { slug: string; label: string }) {
    if (full) return;
    onAdd(tag);
    setInputValue('');
    reopenInput();
  }

  // NOTE: Session-scoped artifact — a tag created here is immediately added to the
  // parent's availableTags state via onTagCreated, making it visible in the combobox
  // for other projects within this session. If the modal is cancelled before saving,
  // the tag is never persisted to any project in the database. On page refresh the
  // tag disappears. This is acceptable behavior — no data corruption occurs.
  function handleCreate() {
    if (full) return;
    onAdd({ slug: normalizedInput, label: inputValue.trim() });
    setInputValue('');
    reopenInput();
  }

  // Close dropdown on outside click
  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  return (
    <div ref={containerRef} className="relative">
      <input
        type="text"
        ref={inputRef}
        value={inputValue}
        onChange={(e) => { setInputValue(e.target.value); setIsOpen(true); }}
        onFocus={() => setIsOpen(true)}
        onClick={() => setIsOpen(true)}
        placeholder="Add tags..."
        // The longest label the tags route stores; a longer one was dropped silently on save.
        maxLength={TEXT.tagLabel}
        className="w-full border border-[#2E2E2E] bg-[#232323] px-3 py-1.5 text-sm text-[#EFECE7] placeholder:text-[#A39C8F] focus:outline-none focus:border-[#EFECE7] transition-colors"
      />

      {/* 5b: the list fades and reveals downward, 100 ms. Q7: fixed under
          the field, so New/Edit project's scroller never cuts it off. */}
      <Reveal
        as="p"
        open={isOpen && full}
        anchor={inputRef}
        className="absolute z-10 mt-1 w-full bg-[#232323] border border-[#2E2E2E] shadow-2xl px-3 py-2 text-sm text-[#A39C8F]"
      >
        {TAGS_FULL_MESSAGE}
      </Reveal>

      <Reveal
        as="ul"
        open={isOpen && (offeredTags.length > 0 || showCreateOption)}
        anchor={inputRef}
        className="absolute z-10 mt-1 w-full bg-[#232323] border border-[#2E2E2E] shadow-2xl max-h-48 overflow-y-auto"
      >
          {offeredTags.map((tag) => (
            <li key={tag.slug}>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault(); // Prevent input blur before click
                  handleSelectExisting(tag);
                }}
                className="w-full text-left px-3 py-2 text-sm text-[#EFECE7] hover:bg-[#2E2E2E] transition-colors"
              >
                {tag.label}
                <span className="ml-1 text-xs text-[#A39C8F]">({tag.slug})</span>
              </button>
            </li>
          ))}
          {showCreateOption && (
            <li>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleCreate();
                }}
                className="w-full text-left px-3 py-2 text-sm text-[#DEDEDE] hover:bg-[#2E2E2E] transition-colors"
              >
                Create &apos;{normalizedInput}&apos; tag
              </button>
            </li>
          )}
      </Reveal>

      {selectedTags.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-2">
          {selectedTags.map((tag) => (
            <TagChip
              key={tag.slug}
              slug={tag.slug}
              label={tag.label}
              onRemove={() => onRemove(tag.slug)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
