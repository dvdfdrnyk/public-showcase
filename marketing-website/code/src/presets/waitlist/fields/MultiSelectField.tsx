import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Field } from "../schema";
import { useWaitlist } from "../WaitlistContext";
import { FieldShell, INPUT_CLASSES, INPUT_ERROR_CLASSES } from "./FieldShell";

interface MultiSelectFieldProps {
  field: Field;
  value: string; // comma-separated selected values; single value when field.singleSelect
  onChange: (value: string) => void;
  error?: string;
  disabled?: boolean;
}

export function MultiSelectField({
  field,
  value,
  onChange,
  error,
  disabled,
}: Readonly<MultiSelectFieldProps>) {
  const id = `wl-${field.name}`;
  const options = field.options ?? [];
  const isSingle = field.singleSelect === true;
  const selected = value ? value.split(",").filter(Boolean) : [];
  // Open state is owned by the Waitlist context so the Modal's backdrop
  // click can introspect it (close dropdown vs close modal) and so that
  // `closeAllDropdowns()` collapses every open dropdown in a single call.
  const { openDropdowns, registerDropdownOpen, registerDropdownClose } =
    useWaitlist();
  const open = openDropdowns.has(id);
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({});
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  function computeDropdownPosition() {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    setDropdownStyle({
      position: "fixed",
      top: rect.bottom + 1,
      left: rect.left,
      width: rect.width,
      zIndex: 9999,
      maxHeight: 240,
      borderRadius: 0,
    });
  }

  function handleOpen() {
    if (disabled) return;
    if (open) {
      registerDropdownClose(id);
    } else {
      computeDropdownPosition();
      registerDropdownOpen(id);
    }
  }

  // Recompute position on scroll/resize while open
  useEffect(() => {
    if (!open) return;
    const update = () => computeDropdownPosition();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open]);

  // Close on outside click. Backdrop clicks are intentionally skipped —
  // Modal's backdrop onClick owns that intent (close dropdown vs close modal)
  // so we don't race its handler by also firing a close here.
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.dataset?.waitlistBackdrop === "true") return;
      if (
        !containerRef.current?.contains(target) &&
        !listRef.current?.contains(target)
      ) {
        registerDropdownClose(id);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open, id, registerDropdownClose]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") registerDropdownClose(id);
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, id, registerDropdownClose]);

  function toggle(optValue: string) {
    if (isSingle) {
      onChange(value === optValue ? "" : optValue);
      registerDropdownClose(id);
    } else {
      const next = selected.includes(optValue)
        ? selected.filter((v) => v !== optValue)
        : [...selected, optValue];
      onChange(next.join(","));
    }
  }

  const triggerLabel =
    selected.length === 0
      ? (field.placeholder ?? (isSingle ? "Select one" : "Select all that apply"))
      : selected
          .map((v) => options.find((o) => o.value === v)?.label ?? v)
          .join(", ");

  const isEmpty = selected.length === 0;

  return (
    <FieldShell
      id={id}
      label={field.label}
      required={field.required}
      error={error}
      helpText={field.helpText}
      preventLabelClick
    >
      <div ref={containerRef} className="relative">
        {/* Trigger */}
        <button
          ref={triggerRef}
          id={id}
          type="button"
          onClick={handleOpen}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-invalid={!!error}
          disabled={disabled}
          className={`${INPUT_CLASSES} text-left pr-10 truncate ${error ? INPUT_ERROR_CLASSES : ""} ${isEmpty ? "text-stone/40" : "text-ivory"}`}
          style={{ borderRadius: 0 }}
        >
          <span className={isEmpty ? "uppercase tracking-[0.15em] text-[10px] md:text-xs" : "text-base"}>
            {triggerLabel}
          </span>
        </button>

        {/* Chevron */}
        <svg
          aria-hidden="true"
          className={`absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-stone transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          width="12"
          height="8"
          viewBox="0 0 12 8"
          fill="none"
        >
          <path
            d="M1 1.5L6 6.5L11 1.5"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="square"
          />
        </svg>

        {/* Dropdown — portal'd to <body> so it escapes both the dialog's
            `overflow: hidden` AND any `transform` on an ancestor (GSAP
            animates `y` on the modal dialog, which leaves a `transform:
            translate3d(0,0,0)` behind. A transformed ancestor becomes the
            containing block for `position: fixed` descendants, so without
            the portal our dropdown would be positioned and clipped relative
            to the dialog — not the viewport.). The data attribute lets the
            modal's wheel/touchmove scroll-lock handler allow events inside
            the dropdown, since it's no longer a DOM descendant of the
            dialog. */}
        {open &&
          createPortal(
            <ul
              ref={listRef}
              role="listbox"
              aria-multiselectable={!isSingle}
              aria-label={field.label}
              data-waitlist-dropdown="true"
              // Lenis (App.tsx) hijacks wheel events globally to drive its
              // virtual smooth scroll. Without this attribute it eats wheel
              // over the dropdown, so the browser's native overflow scroll
              // never gets a chance to run. `data-lenis-prevent` covers both
              // wheel AND touch; the `-touch` variant is also set as an
              // explicit guarantee in case Lenis config changes in future
              // (e.g. flipping `syncTouch: true` would otherwise start
              // hijacking touch scroll on mobile too).
              data-lenis-prevent="true"
              data-lenis-prevent-touch="true"
              className="bg-charcoal border border-ash overflow-y-auto overscroll-contain"
              // touchAction: "pan-y" — unconditionally permits the browser's
              // native vertical touch scroll on this element, regardless of
              // any ancestor `touch-action` rules. WebkitOverflowScrolling:
              // "touch" enables momentum scrolling on older iOS WebKit
              // (default since iOS 13, but kept for resilience).
              style={{
                ...dropdownStyle,
                touchAction: "pan-y",
                WebkitOverflowScrolling: "touch",
              }}
            >
              {options.map((opt) => {
                const isSelected = selected.includes(opt.value);
                return (
                  <li
                    key={opt.value}
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(e) => {
                      e.preventDefault(); // prevent outside-click handler firing before toggle
                      toggle(opt.value);
                    }}
                    className="flex items-center justify-between px-4 py-3 cursor-pointer font-inter text-sm transition-colors duration-150 hover:bg-ash/60 group"
                  >
                    <span className={isSelected ? "text-ivory" : "text-stone group-hover:text-ivory transition-colors duration-150"}>
                      {opt.label}
                    </span>
                    <svg
                      aria-hidden="true"
                      width="14"
                      height="11"
                      viewBox="0 0 14 11"
                      fill="none"
                      className={`flex-shrink-0 transition-opacity duration-150 ${isSelected ? "opacity-100 text-ivory" : "opacity-0"}`}
                    >
                      <path
                        d="M1 5L5 9L13 1"
                        stroke="currentColor"
                        strokeWidth="1.25"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </li>
                );
              })}
            </ul>,
            document.body,
          )}
      </div>
    </FieldShell>
  );
}
