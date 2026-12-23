'use client';

import { useId, useState } from 'react';
import Overlay from './ui/Overlay';
import { useDiscardGuard } from './useDiscardGuard';

interface FollowNotifyOn {
  thread_reply: boolean;
  thread_mention: boolean;
  auto_thread_created: boolean;
  manual_thread_created: boolean;
  project_added: boolean;
  project_removed: boolean;
  digest: boolean;
}

interface FollowModalProps {
  open: boolean;
  projectId: string;
  projectName: string;
  accountId: string;
  defaultNotifyOn: FollowNotifyOn;
  onClose: () => void;
  onSuccess: () => void;
}

const TOGGLE_LABELS: { key: keyof FollowNotifyOn; label: string }[] = [
  { key: 'thread_reply', label: 'Thread replies' },
  { key: 'thread_mention', label: '@mentions' },
  { key: 'manual_thread_created', label: 'New manual threads' },
  { key: 'auto_thread_created', label: 'New auto-detected threads' },
  { key: 'project_added', label: 'Added to project' },
  { key: 'project_removed', label: 'Removed from project' },
  { key: 'digest', label: 'Daily digest' },
];

// New user-facing text (sent to David for approval with the D1 batch).
const FOLLOW_FAILED = 'Could not follow this project. Try again.';

export default function FollowModal({
  open,
  projectId,
  projectName,
  accountId,
  defaultNotifyOn,
  onClose,
  onSuccess,
}: FollowModalProps) {
  const [notifyOn, setNotifyOn] = useState<FollowNotifyOn>(defaultNotifyOn);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();

  // A1 (v2.0.11): changed choices aren't lost to one key: Escape, the
  // backdrop and Cancel ask to discard them first; unchanged, they close.
  const changed = (Object.keys(defaultNotifyOn) as (keyof FollowNotifyOn)[]).some(
    (key) => notifyOn[key] !== defaultNotifyOn[key],
  );
  const { requestClose, discardDialog } = useDiscardGuard(changed, onClose);

  const toggle = (key: keyof FollowNotifyOn) => {
    setNotifyOn((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleFollow = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/accounts/${accountId}/notifications/preferences`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          followed_project: { project_id: projectId, notify_on: notifyOn },
        }),
      });
      // Only a saved follow counts as success (a failed save used to report one).
      if (!res.ok) {
        setError(FOLLOW_FAILED);
        return;
      }
      onSuccess();
      onClose();
    } catch {
      setError(FOLLOW_FAILED);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    <Overlay
      open={open}
      onClose={requestClose}
      // No closing while the follow saves (Cancel is disabled then too).
      dismissible={!saving}
      labelledBy={titleId}
      className="w-full max-w-sm"
      style={{ backgroundColor: '#232323', border: '1px solid #2E2E2E' }}
      bodyClassName="p-6"
    >
        <h2
          id={titleId}
          className="text-sm uppercase tracking-widest font-semibold mb-1"
          style={{ color: '#EFECE7' }}
        >
          Follow Project
        </h2>
        <p className="text-xs mb-4" style={{ color: '#A39C8F' }}>
          {projectName}
        </p>

        <p className="text-xs uppercase tracking-widest mb-3" style={{ color: '#A39C8F' }}>
          Notify me about
        </p>

        <div className="flex flex-col gap-2 mb-6">
          {TOGGLE_LABELS.map(({ key, label }) => (
            <label
              key={key}
              className="flex items-center justify-between py-1 cursor-pointer"
              style={{ borderBottom: '1px solid #2E2E2E' }}
            >
              <span className="text-sm" style={{ color: '#EFECE7' }}>
                {label}
              </span>
              <input
                type="checkbox"
                checked={notifyOn[key]}
                onChange={() => toggle(key)}
                className="ml-4"
              />
            </label>
          ))}
        </div>

        {error && (
          <p role="alert" className="text-xs mb-3" style={{ color: '#EF4444' }}>
            {error}
          </p>
        )}

        <div className="flex gap-3 justify-end">
          <button
            onClick={requestClose}
            className="text-xs uppercase tracking-widest btn-trim btn-pad-2"
            style={{ color: '#A39C8F', border: '1px solid #2E2E2E' }}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            onClick={handleFollow}
            className="text-xs uppercase tracking-widest btn-trim btn-pad-2"
            style={{
              backgroundColor: '#EFECE7',
              color: '#121212',
              opacity: saving ? 0.6 : 1,
            }}
            disabled={saving}
          >
            {saving ? 'Saving...' : 'Follow'}
          </button>
        </div>
    </Overlay>
    {discardDialog}
    </>
  );
}
