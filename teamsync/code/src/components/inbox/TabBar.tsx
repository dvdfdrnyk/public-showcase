'use client';

/**
 * TabBar — reusable controlled tab primitive (Phase 17 PC-03, Plan 17-05).
 *
 * Visual reference: NotificationList.tsx tab bar (lines 38-52) + PATTERNS S10
 * dark palette. Active tab uses #EFECE7 fg + #EFECE7 underline; inactive uses
 * #A39C8F fg + transparent underline; the row sits on a #2E2E2E bottom border.
 *
 * CONTROLLED component: the parent owns `value` and updates it via `onChange`.
 * This component holds NO internal tab state — it renders whatever `value` it
 * is handed and delegates the body via a render-prop so callers can swap the
 * lower content region without re-mounting the tab row.
 *
 * Usage (ProjectDetailClient augment-not-replace, LM5):
 *   <TabBar tabs={[...]} value={activeTab} onChange={setActiveTab}>
 *     {(active) => active === 'inbox' ? <InboxPanel .../> : <Overview .../>}
 *   </TabBar>
 */

import type { ReactNode } from 'react';
import { TAB_BUTTON_CLASS, TAB_ROW_CLASS, tabButtonStyle } from './tab-row';

export interface TabBarTab {
  value: string;
  label: string;
  /** Optional inline count badge (e.g. open-issue count). */
  count?: number;
}

interface TabBarProps {
  tabs: TabBarTab[];
  value: string;
  onChange: (value: string) => void;
  /** Render-prop for the body region below the tab row. */
  children: (active: string) => ReactNode;
}

export default function TabBar({ tabs, value, onChange, children }: TabBarProps) {
  return (
    <div>
      {/* Below md the row scrolls sideways when the tabs do not fit, instead
          of running off the page. */}
      <div className={TAB_ROW_CLASS} role="tablist">
        {tabs.map((t) => {
          const isActive = t.value === value;
          return (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(t.value)}
              className={TAB_BUTTON_CLASS}
              style={tabButtonStyle(isActive)}
            >
              {t.label}
              {t.count != null && (
                <span style={{ color: '#A39C8F' }}> ({t.count})</span>
              )}
            </button>
          );
        })}
      </div>
      {children(value)}
    </div>
  );
}
