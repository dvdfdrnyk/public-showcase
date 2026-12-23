'use client';

/**
 * NotificationDot — header at-a-glance unread signal (Plan 17-06, D-PP-04).
 *
 * The single notification badge surface in v2.1.1: a small red dot rendered in
 * the global header layout. Per-project in-page indicators are covered by the
 * TabBar `count` prop (Plan 17-05) — no sidebar count, no duplicate surface.
 *
 * Purely visual: returns null at zero unread; the consumer (header layout)
 * positions it. `count` drives only visibility + the accessible label.
 */

interface NotificationDotProps {
  count: number;
}

export default function NotificationDot({ count }: NotificationDotProps) {
  if (count === 0) return null;

  return (
    <span
      role="status"
      aria-label={`${count} unread notifications`}
      style={{
        background: '#D9534F',
        width: 8,
        height: 8,
        borderRadius: '50%',
        display: 'inline-block',
      }}
    />
  );
}
