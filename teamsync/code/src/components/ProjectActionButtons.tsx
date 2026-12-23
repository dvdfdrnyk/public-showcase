"use client";

// Shared action buttons used by ProjectCard, ProjectRow, and ProjectDetailClient.
// Default styles match the card/list ActionBar context (flex-1, separator borders).
// Pass `className` to fully override styles for other contexts (row outlines, detail hero).
// The default classes and the TODAY button's face live in projects/card-pieces.tsx,
// which the Projects skeleton draws too (v2.0.10 row 10).

import { useState } from "react";
import {
  ACTION_BAR_CLASS,
  ACTION_DELETE_BUTTON_CLASS,
  ACTION_ICON_BUTTON_CLASS,
  ACTION_TEXT_BUTTON_CLASS,
  ArchiveGlyph,
  TodayFace,
  actionTodayButtonClass,
} from "./projects/card-pieces";

// ─── Edit ─────────────────────────────────────────────────────────────────

interface EditButtonProps {
  onClick: () => void;
  label?: string;
  className?: string;
}

export function EditButton({ onClick, label = "Edit", className }: Readonly<EditButtonProps>) {
  return (
    <button
      onClick={onClick}
      className={className ?? ACTION_TEXT_BUTTON_CLASS}
    >
      {/* A span, so the pill rule trims the label in a flex button (row 7). */}
      <span>{label}</span>
    </button>
  );
}

// ─── Today ────────────────────────────────────────────────────────────────

interface TodayButtonProps {
  onClick: () => void;
  isToday: boolean;
  className?: string;
}

export function TodayButton({ onClick, isToday, className }: Readonly<TodayButtonProps>) {
  // Row 7: the check widens only on a press of this button. The state the
  // page loads with, and anything that changes as the page loads (the fonts
  // swapping in), shows settled, so no card moves on load.
  const [toggled, setToggled] = useState(false);
  return (
    <button
      onClick={() => {
        setToggled(true);
        onClick();
      }}
      data-testid="today-button"
      className={className ?? actionTodayButtonClass(isToday)}
    >
      <TodayFace isToday={isToday} animate={toggled} />
    </button>
  );
}

// ─── Archive / Delete icon buttons ────────────────────────────────────────
// The destructive action is split in two everywhere (cards, rows, detail
// hero): ARCHIVE is the reversible soft archive (PATCH {status:'archived'}),
// DELETE is the permanent hard delete (DELETE + cascade). Icon-only buttons —
// aria-label + title carry the accessible name. Defaults style the card/list
// ActionBar context; pass `className` to override (row outlines, detail hero)
// and `iconSize` to scale the glyph.

interface IconActionButtonProps {
  onClick: () => void;
  className?: string;
  iconSize?: number;
}

export function ArchiveIconButton({ onClick, className, iconSize = 14 }: Readonly<IconActionButtonProps>) {
  return (
    <button
      type="button"
      aria-label="Archive project"
      title="Archive project"
      onClick={onClick}
      className={className ?? ACTION_ICON_BUTTON_CLASS}
    >
      <ArchiveGlyph size={iconSize} />
    </button>
  );
}

// "Restore project": approved by David (text pass 2026-12-18, row 23).
/** Brings an archived project back to the active list (PATCH {status:'active'}). */
export function RestoreIconButton({ onClick, className, iconSize = 14 }: Readonly<IconActionButtonProps>) {
  return (
    <button
      type="button"
      aria-label="Restore project"
      title="Restore project"
      onClick={onClick}
      className={className ?? ACTION_ICON_BUTTON_CLASS}
    >
      {/* Counter-clockwise arrow glyph */}
      <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="1 4 1 10 7 10" />
        <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
      </svg>
    </button>
  );
}

export function DeleteIconButton({ onClick, className, iconSize = 14 }: Readonly<IconActionButtonProps>) {
  return (
    <button
      type="button"
      aria-label="Delete project permanently"
      title="Delete project permanently"
      onClick={onClick}
      className={className ?? ACTION_DELETE_BUTTON_CLASS}
    >
      {/* Trash glyph */}
      <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="3 6 5 6 21 6" />
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
        <line x1="10" y1="11" x2="10" y2="17" />
        <line x1="14" y1="11" x2="14" y2="17" />
      </svg>
    </button>
  );
}

// ─── DestructiveButton ────────────────────────────────────────────────────
// Red outline at rest → red fill + white text on hover.
// Used by ConfirmDialog (destructive actions) and anywhere a red CTA is needed.

interface DestructiveButtonProps {
  onClick: () => void;
  label: string;
  className?: string;
}

export function DestructiveButton({ onClick, label, className = "" }: Readonly<DestructiveButtonProps>) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`border border-red-800 bg-transparent text-red-400 hover:bg-red-900 hover:text-[#EFECE7] transition-colors uppercase tracking-widest font-medium ${className}`}
    >
      {label}
    </button>
  );
}

// ─── ActionBar ────────────────────────────────────────────────────────────
// Wrapper for card/list views. Provides border-t separator and flex container.
// Buttons provide their own border-r / last:border-r-0 separators via default styles.

interface ActionBarProps {
  children: React.ReactNode;
  className?: string;
}

export function ActionBar({ children, className = "" }: Readonly<ActionBarProps>) {
  return (
    <div className={`${ACTION_BAR_CLASS} ${className}`}>
      {children}
    </div>
  );
}
