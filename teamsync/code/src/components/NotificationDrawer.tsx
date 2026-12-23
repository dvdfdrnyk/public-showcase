'use client';

import { useId } from 'react';
import { useRouter } from 'next/navigation';
import NotificationList from './NotificationList';
import Overlay from './ui/Overlay';
import { requestNavigation } from '@/lib/navigationGuard';

interface NotificationDrawerProps {
  accountId: string;
  open: boolean;
  onClose: () => void;
  onCountChange?: (count: number) => void;
  /**
   * Latches true once the drawer has been opened at least once (owned by
   * AppShell). Threaded to NotificationList → useNotifications so the list +
   * count fetches fire on first open instead of on mount while closed.
   */
  autoLoad?: boolean;
}

export default function NotificationDrawer({
  accountId,
  open,
  onClose,
  onCountChange,
  autoLoad = false,
}: NotificationDrawerProps) {
  const router = useRouter();
  const titleId = useId();

  const handleViewAll = () => {
    if (!requestNavigation('/inbox')) return;
    onClose();
    router.push('/inbox');
  };

  // Row 5c on the shared overlay: the panel slides its full width and fades,
  // 150 ms, CSS ease-in-out; the backdrop (blurred, row 4) fades with it; the
  // page locks (3b); Escape (topmost only, so the "Mark all read"
  // confirmation takes it first) and a backdrop click close it. It stays
  // mounted while closed (hidden and inert), so its tab and list keep their
  // state.
  return (
    <Overlay
      open={open}
      onClose={onClose}
      variant="drawer"
      keepMounted
      scroll={false}
      labelledBy={titleId}
      testIds={{ panel: 'notification-drawer', backdrop: 'notification-backdrop' }}
      style={{
        width: 'min(520px, 100vw)',
        backgroundColor: '#232323',
        borderLeft: '1px solid #2E2E2E',
      }}
    >
        {/* Drawer header */}
        <div
          className="flex items-center justify-between px-4 py-4 border-b"
          style={{ borderColor: '#2E2E2E' }}
        >
          <h2
            id={titleId}
            className="text-sm uppercase tracking-widest font-semibold"
            style={{ color: '#EFECE7' }}
          >
            Notifications
          </h2>
          <div className="flex items-center gap-4">
            <button
              onClick={handleViewAll}
              className="text-xs uppercase tracking-widest"
              style={{ color: '#A39C8F' }}
            >
              View Inbox
            </button>
            <button
              onClick={onClose}
              aria-label="Close notifications"
              className="w-6 h-6 flex items-center justify-center"
              style={{ color: '#A39C8F' }}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        </div>

        {/* Notification list — fills remaining height */}
        <div className="flex-1 overflow-hidden">
          <NotificationList
            accountId={accountId}
            onNavigate={onClose}
            onCountChange={onCountChange}
            autoLoad={autoLoad}
            context="panel"
          />
        </div>
    </Overlay>
  );
}
