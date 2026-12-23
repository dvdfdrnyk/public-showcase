// @vitest-environment jsdom
/**
 * Tests for NotificationDot (Plan 17-06 Task 2, D-PP-04).
 *
 * Header-only at-a-glance unread signal. Hidden at zero unread; visible with
 * an accessible label when count > 0.
 */
import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import NotificationDot from './NotificationDot';

afterEach(() => cleanup());

describe('NotificationDot', () => {
  it('renders nothing when count is zero', () => {
    const { container } = render(<NotificationDot count={0} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByLabelText(/unread notifications/i)).toBeNull();
  });

  it('renders a dot with aria-label when count > 0', () => {
    render(<NotificationDot count={3} />);
    const dot = screen.getByLabelText('3 unread notifications');
    expect(dot).toBeTruthy();
  });
});
