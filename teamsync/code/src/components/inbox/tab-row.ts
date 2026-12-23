/**
 * TabBar's tab row, shared with the skeletons that draw it (v2.0.10 batch 6,
 * row 10): the project page's tabs and the project Inbox tab's.
 *
 * Pure: no React, no `'use client'`.
 */
import type { CSSProperties } from 'react';

/** Below md the row scrolls sideways when the tabs do not fit, instead of running off the page. */
export const TAB_ROW_CLASS =
  'flex border-b border-[#2E2E2E] mb-4 gap-4 max-md:overflow-x-auto max-md:[scrollbar-width:none]';
export const TAB_BUTTON_CLASS = 'text-xs uppercase tracking-widest pb-2 max-md:shrink-0 max-md:whitespace-nowrap';

/** The active tab is ivory with an ivory underline; the rest muted, with a clear one. */
export function tabButtonStyle(isActive: boolean): CSSProperties {
  return {
    color: isActive ? '#EFECE7' : '#A39C8F',
    borderBottom: isActive ? '2px solid #EFECE7' : '2px solid transparent',
  };
}
