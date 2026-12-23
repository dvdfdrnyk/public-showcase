// @vitest-environment jsdom
/**
 * Tests for the /inbox client shell (Plan 17-06 Task 2 — LM6 augment-not-replace;
 * Tier-3 perf SSR conversion).
 *
 * The page is now a server component (`app/inbox/page.tsx`) that resolves auth +
 * SSR-seeds the inbox and delegates the rendered surface to `InboxClient`. The
 * composition/order contract therefore lives in InboxClient and is tested here.
 *
 * Phase 17 inserts <CrossProjectInbox /> BETWEEN the h1 and NotificationList
 * (D-PP-08). This test verifies:
 *   - DOM order is h1 → CrossProjectInbox → NotificationList
 *   - NotificationList still receives the `accountId` prop unchanged (LM6)
 *   - CrossProjectInbox receives the SSR `initialData` seed (perf contract)
 *
 * Both child components are mocked so this is a pure composition/order test;
 * accountId + seed are passed directly as props (no auth fetch — that moved to
 * the server component).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

// Capture the props CrossProjectInbox is rendered with (seed contract check).
const crossProjectInboxProps: Array<{ initialData?: unknown }> = [];
vi.mock('@/components/inbox/CrossProjectInbox', () => ({
  default: (props: { initialData?: unknown }) => {
    crossProjectInboxProps.push(props);
    return <div data-testid="cross-project-inbox">cross-project</div>;
  },
}));

// Capture the props NotificationList is rendered with (LM6 contract check).
const notificationListProps: Array<{ accountId?: string }> = [];
vi.mock('@/components/NotificationList', () => ({
  default: (props: { accountId: string }) => {
    notificationListProps.push(props);
    return <div data-testid="notification-list">notifications:{props.accountId}</div>;
  },
}));

import InboxClient from '@/components/inbox/InboxClient';

beforeEach(() => {
  notificationListProps.length = 0;
  crossProjectInboxProps.length = 0;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('/inbox client shell (LM6 additive merge + SSR seed)', () => {
  it('renders CrossProjectInbox between the h1 and NotificationList', () => {
    render(<InboxClient accountId="acc-123" initialInbox={null} />);

    const heading = screen.getByText('Inbox');
    const cross = screen.getByTestId('cross-project-inbox');
    const notifications = screen.getByTestId('notification-list');

    // DOM order assertions via compareDocumentPosition.
    expect(
      heading.compareDocumentPosition(cross) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      cross.compareDocumentPosition(notifications) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('passes accountId to NotificationList unchanged (LM6)', () => {
    render(<InboxClient accountId="acc-123" initialInbox={null} />);
    expect(notificationListProps.at(-1)?.accountId).toBe('acc-123');
  });

  it('forwards the SSR initialInbox seed to CrossProjectInbox (perf contract)', () => {
    const seed = { items: [], total_count: 0, truncated: false, source: 'fresh' };
    render(<InboxClient accountId="acc-123" initialInbox={seed} />);
    expect(crossProjectInboxProps.at(-1)?.initialData).toEqual(seed);
  });
});
