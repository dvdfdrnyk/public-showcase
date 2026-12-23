'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Avatar from '@/components/Avatar';
import Toast from '@/components/Toast';
import { useToast } from '@/hooks/useToast';
import { expectNotification } from '@/hooks/useNotifications';
import { getAppVersion } from '@/lib/version';
import { setMachineAccessOptIn } from '@/lib/actions/machine-opt-in';
import { DEMO_ACTION_NAMES, demoBlockedToast, isDemoRefusal } from '@/lib/demo';
import { IMAGE_TOO_LARGE, UNSUPPORTED_IMAGE, UPLOAD_FAILED, uploadErrorMessage } from '@/lib/upload-error';
import { ALLOWED_IMAGE_TYPES, isAllowedImageType } from '@/lib/image-type';
import { BYTES, RANGE, TEXT } from '@/lib/limits';
import { errorText } from '@/components/error-text';
import { isAllowedAvatarUrl } from '@/lib/avatar-url';
import { displayNameErrorText } from '@/lib/display-name';
import { randomTagColor } from '@/lib/tag-colors';
import { announceProfileUpdated } from '@/lib/profile-events';
import { showDemoToast, useIsDemo } from '@/components/demo/demo-client';
import { Collapsible, SectionHeader } from '@/components/settings/SettingsSection';
import Collapse from '@/components/ui/Collapse';
import DemoAccessSection from '@/components/settings/DemoAccessSection';
import Overlay, { OVERLAY_EXIT_MS } from '@/components/ui/Overlay';
import { useLinger } from '@/hooks/usePresence';
import SkeletonSwap from '@/components/skeleton/SkeletonSwap';
import SaveStatus from '@/components/ui/SaveStatus';
import { useSaveStatus } from '@/hooks/useSaveStatus';
import { SettingsSkeleton } from '@/components/skeleton/PageSkeletons';

/**
 * How many projects the preload warms per run. limits.ts has no entry for it:
 * the preferences route clamps to the same 1–50 with literals (reported), so
 * the screen's text, field and clamp at least share one value here.
 */
const PRELOAD_MAX_PROJECTS = RANGE.preloadProjects;

/** A tag colour is `#rrggbb` (the colour picker's value; the server's rule). */
const TAG_COLOR_LENGTH = 7;

/**
 * The tag colour field's value: the spaces around a pasted colour dropped,
 * then at most TAG_COLOR_LENGTH characters (the field's limit, kept in code
 * rather than in maxLength: see the field). The server checks the #rrggbb
 * rule, as before.
 */
function clipTagColor(value: string): string {
  return value.trim().slice(0, TAG_COLOR_LENGTH);
}


/** Why the upload route would refuse this picture (its own sentences), or null. */
function avatarFileRefusal(file: { type: string; size: number }): string | null {
  if (file.type && !isAllowedImageType(file.type)) return UNSUPPORTED_IMAGE;
  if (file.size > BYTES.image) return IMAGE_TOO_LARGE;
  return null;
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface NotifyOn {
  thread_reply: boolean;
  thread_mention: boolean;
  auto_thread_created: boolean;
  project_added: boolean;
  project_removed: boolean;
  digest: boolean;
  account_pending: boolean;
}

interface NotificationPreferences {
  daily_digest: boolean;
  digest_time: string;
  in_app_enabled: boolean;
  channels: string[];
  notify_on: NotifyOn;
}

// E-06 Phase 2: per-user project-preload (cache-warming) prefs.
interface PreloadPreferences {
  enabled: boolean;
  contributor: boolean;
  following: boolean;
  active_only: boolean;
  max_projects: number;
}

interface ProfileData {
  _id: string;
  name: string;
  tag_color: string;
  avatar_url: string | null;
  notification_preferences: NotificationPreferences;
  preload_prefs?: PreloadPreferences;
  // Phase 21 (SR-10): per-account consent gate for the m365-mcp MCP —
  // absent/false on any pre-existing account (not backfilled).
  machine_access_opt_in?: boolean;
}

interface AccountItem {
  _id: string;
  name: string;
  email: string;
  status: 'pending' | 'active' | 'suspended' | 'denied';
  role: 'host' | 'member';
}

// Team Management tabs, one per account status. Denied accounts get their own
// tab so a host can still approve or delete them after a Deny.
const TEAM_TABS = ['pending', 'active', 'suspended', 'denied'] as const;
type TeamTab = (typeof TEAM_TABS)[number];

const DEFAULT_PREFS: NotificationPreferences = {
  daily_digest: true,
  digest_time: '09:00',
  in_app_enabled: true,
  channels: ['email'],
  notify_on: {
    thread_reply: true,
    thread_mention: true,
    auto_thread_created: true,
    project_added: true,
    project_removed: true,
    digest: true,
    account_pending: true,
  },
};

// E-06 Phase 2: defaults mirror the warmer's Phase-1 behavior. Used to backfill
// a pre-Phase-2 account doc that reads back without preload_prefs.
const DEFAULT_PRELOAD_PREFS: PreloadPreferences = {
  enabled: true,
  contributor: true,
  following: true,
  active_only: true,
  max_projects: 6,
};

function parse24h(time: string): { h: string; m: string; ampm: 'AM' | 'PM' } {
  const [hStr, mStr] = time.split(':');
  const h24 = parseInt(hStr, 10);
  const ampm: 'AM' | 'PM' = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return { h: String(h12), m: mStr ?? '00', ampm };
}

function to24h(h: string, m: string, ampm: 'AM' | 'PM'): string {
  let hour = parseInt(h, 10);
  const minute = parseInt(m, 10);
  if (ampm === 'AM') {
    hour = hour === 12 ? 0 : hour;
  } else {
    hour = hour === 12 ? 12 : hour + 12;
  }
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export default function SettingsPage() {
  const [profile, setProfile] = useState<ProfileData | null>(null);

  // Profile edit state
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('#6b7280');
  const [editAvatar, setEditAvatar] = useState('');
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const avatarFileRef = useRef<HTMLInputElement>(null);
  // The demo copy: uploads are off, so no avatar upload button.
  const demo = useIsDemo();

  // Notification prefs state
  const [prefs, setPrefs] = useState<NotificationPreferences>(DEFAULT_PREFS);
  // Row 6 (v2.0.10): each save group's status line under the group.
  const prefsStatus = useSaveStatus();

  // E-06 Phase 2: preload prefs state (optimistic-PATCH, mirrors notification prefs)
  const [preloadPrefs, setPreloadPrefs] = useState<PreloadPreferences>(DEFAULT_PRELOAD_PREFS);
  const preloadStatus = useSaveStatus();
  // Local text state for the max-projects field so the user can type freely;
  // committed (clamped) on blur, like the digest-time inputs.
  const [maxProjectsInput, setMaxProjectsInput] = useState('6');

  // Phase 21 (SR-10): self-service machine-access opt-in — the ONLY UI for the
  // per-account consent gate. Defaults off; optimistic-with-revert, mirroring
  // handlePrefToggle. This is strictly self-service — no host/bulk control.
  const [machineOptIn, setMachineOptIn] = useState(false);
  const machineStatus = useSaveStatus();

  // Digest time local state (12-hour display)
  const [digestH, setDigestH] = useState('9');
  const [digestM, setDigestM] = useState('00');
  const [digestAmPm, setDigestAmPm] = useState<'AM' | 'PM'>('AM');
  const [digestError, setDigestError] = useState('');

  // Team Management state (host only)
  const [currentUser, setCurrentUser] = useState<{ _id: string; role: string; name: string } | null>(null);
  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [activeTab, setActiveTab] = useState<TeamTab>('pending');
  const [isActing, setIsActing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{
    accountId: string;
    accountName: string;
    action: 'approve' | 'deny' | 'suspend' | 'reactivate' | 'delete';
  } | null>(null);
  // The two confirmations on the shared overlay (v2.0.10): the account
  // action's text stays while it fades out; labelled by their visible titles.
  const shownConfirm = useLinger(confirm, OVERLAY_EXIT_MS).value;
  const discardTitleId = useId();
  // Each section header's aria-controls names its body (row 9).
  const sectionIdBase = useId();
  const confirmTitleId = useId();

  // Collapsible section state — all start closed
  const [open, setOpen] = useState({ profile: false, notifications: false, preload: false, machineAccess: false, team: false, install: false });

  // PWA install state (independent of AppShell — both can hold the deferred prompt)
  const [settingsPrompt, setSettingsPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [appInstalled, setAppInstalled] = useState(false);

  const { toasts, showToast, dismiss } = useToast();

  useEffect(() => {
    async function loadProfile() {
      try {
        const meRes = await fetch('/api/auth/me');
        const me = meRes.ok ? await meRes.json() : null;
        const userId: string = me?.user?._id ?? '';

        if (!userId) return;

        if (me?.user) {
          setCurrentUser({ _id: me.user._id, role: me.user.role, name: me.user.name });
        }

        const res = await fetch(`/api/accounts/${userId}`);
        if (res.ok) {
          const data = await res.json();
          const acc: ProfileData = data.account ?? data;
          setProfile(acc);
          setEditName(acc.name);
          setEditColor(acc.tag_color ?? '#6b7280');
          setEditAvatar(acc.avatar_url ?? '');
          if (acc.notification_preferences) {
            const merged = {
              ...DEFAULT_PREFS,
              ...acc.notification_preferences,
              notify_on: { ...DEFAULT_PREFS.notify_on, ...acc.notification_preferences.notify_on },
            };
            setPrefs(merged);
            const parsed = parse24h(merged.digest_time);
            setDigestH(parsed.h);
            setDigestM(parsed.m);
            setDigestAmPm(parsed.ampm);
          }
          // E-06 Phase 2: merge stored preload prefs over defaults (a pre-Phase-2
          // doc reads back without preload_prefs → all defaults).
          const mergedPreload = { ...DEFAULT_PRELOAD_PREFS, ...(acc.preload_prefs ?? {}) };
          setPreloadPrefs(mergedPreload);
          setMaxProjectsInput(String(mergedPreload.max_projects));
          // SR-10: absent/false both mean "not opted in" — not backfilled.
          setMachineOptIn(acc.machine_access_opt_in ?? false);
        }

        const accsRes = await fetch('/api/accounts');
        if (accsRes.ok) {
          const accsData = await accsRes.json();
          setAccounts(accsData.accounts ?? []);
        }
      } catch {
        // silent fail
      }
    }
    loadProfile();
  }, []);

  function handleDiscardChanges() {
    if (!profile) return;
    setEditName(profile.name);
    setEditColor(profile.tag_color ?? '#6b7280');
    setEditAvatar(profile.avatar_url ?? '');
    setDiscardConfirmOpen(false);
  }

  function handleRandomizeColor() {
    // Row 2c, Q4 (v2.0.10): the same pool as new members and demo visitors,
    // hsl(h 65% 58%) as hex, away from the hues the rest of the team uses
    // (lib/tag-colors.ts). Only a press of this button changes a stored color.
    const teamColors = accounts
      .filter((a) => a._id !== profile?._id)
      .map((a) => (a as { tag_color?: unknown }).tag_color);
    setEditColor(randomTagColor(teamColors));
  }

  async function handleAvatarUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    // The server's own checks, before anything is sent, with its sentences.
    const refusal = avatarFileRefusal(file);
    if (refusal) {
      showToast(refusal);
      if (avatarFileRef.current) avatarFileRef.current.value = '';
      return;
    }
    setIsUploadingAvatar(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/files', { method: 'POST', body: form });
      if (res.ok) {
        const data = await res.json();
        setEditAvatar(data.url);
      } else if (!isDemoRefusal(res)) {
        // The same sentences as the reply composer, never a bare error code.
        showToast(errorText(await uploadErrorMessage(res), UPLOAD_FAILED));
      }
    } catch {
      showToast(UPLOAD_FAILED);
    } finally {
      setIsUploadingAvatar(false);
      if (avatarFileRef.current) avatarFileRef.current.value = '';
    }
  }

  async function handleSaveProfile() {
    if (!profile) return;
    // A changed picture the server would refuse (another host, `data:`, too
    // long; lib/avatar-url.ts, the server's own rule) is not sent: the same
    // sentence the server's refusal gets. The stored picture, unchanged, is
    // always sent as it is (the server accepts it whatever it is).
    const avatarChanged = editAvatar !== (profile.avatar_url ?? '');
    if (avatarChanged && editAvatar && !isAllowedAvatarUrl(editAvatar)) {
      showToast('Could not save profile.');
      return;
    }
    setIsSaving(true);
    try {
      const res = await fetch(`/api/accounts/${profile._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        // No picture is `null`, which the server clears; `undefined` would be
        // dropped from the JSON and "Remove" would never remove it.
        body: JSON.stringify({ name: editName, tag_color: editColor, avatar_url: editAvatar || null }),
      });
      if (res.ok) {
        const data = await res.json();
        const updated = data.account ?? data;
        setProfile((prev) => (prev ? { ...prev, ...updated } : prev));
        // The server stores the name normalized (one space between words, …).
        if (typeof updated?.name === 'string') setEditName(updated.name);
        // Row 2b (v2.0.10): the header shows the saved profile at once, with
        // no reload (lib/profile-events.ts; AppShell listens).
        announceProfileUpdated({
          name: typeof updated?.name === 'string' ? updated.name : editName,
          tag_color: typeof updated?.tag_color === 'string' ? updated.tag_color : editColor,
          avatar_url: updated && 'avatar_url' in updated ? (updated.avatar_url ?? null) : editAvatar || null,
        });
        showToast('Profile saved.');
      } else {
        // A name another member already uses (409), or one with invisible
        // characters (400), gets its own sentence (lib/display-name.ts).
        const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
        showToast(displayNameErrorText(data?.error) ?? 'Could not save profile.');
      }
    } catch {
      showToast('Could not save profile.');
    } finally {
      setIsSaving(false);
    }
  }

  // Returns whether the save succeeded so optimistic callers can revert on failure.
  async function patchPrefs(patch: Record<string, unknown>): Promise<boolean> {
    if (!profile) return false;
    const save = prefsStatus.begin();
    try {
      const res = await fetch(`/api/accounts/${profile._id}/notifications/preferences`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        prefsStatus.succeed(save);
        showToast('Preferences saved.');
        return true;
      }
      // A save the demo copy refused shows no status: its own toast says why.
      if (isDemoRefusal(res)) prefsStatus.clear(save);
      else prefsStatus.fail(save);
      showToast('Could not save preferences.');
      return false;
    } catch {
      prefsStatus.fail(save);
      showToast('Could not save preferences.');
      return false;
    }
  }

  function handleNotifyOnToggle(key: keyof NotifyOn) {
    const previous = prefs;
    const next = { ...prefs, notify_on: { ...prefs.notify_on, [key]: !prefs.notify_on[key] } };
    setPrefs(next);
    void patchPrefs({ notify_on: { [key]: next.notify_on[key] } }).then((ok) => {
      if (!ok) setPrefs(previous); // revert so the toggle doesn't lie about being saved
    });
  }

  function handlePrefToggle(key: 'daily_digest' | 'in_app_enabled') {
    const previous = prefs;
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    void patchPrefs({ [key]: next[key] }).then((ok) => {
      if (!ok) setPrefs(previous);
    });
  }

  function handleChannelToggle(channel: string) {
    const previous = prefs;
    const has = prefs.channels.includes(channel);
    const next = has ? prefs.channels.filter((c) => c !== channel) : [...prefs.channels, channel];
    setPrefs((prev) => ({ ...prev, channels: next }));
    void patchPrefs({ channels: next }).then((ok) => {
      if (!ok) setPrefs(previous);
    });
  }

  function commitDigestTime(h: string, m: string, ampm: 'AM' | 'PM') {
    const hour = parseInt(h, 10);
    const minute = parseInt(m, 10);
    if (isNaN(hour) || hour < 1 || hour > 12) {
      setDigestError('Hour must be 1–12');
      return;
    }
    if (isNaN(minute) || minute < 0 || minute > 59) {
      setDigestError('Minute must be 0–59');
      return;
    }
    setDigestError('');
    const previous = prefs;
    const formatted = to24h(h, m, ampm);
    setPrefs((prev) => ({ ...prev, digest_time: formatted }));
    void patchPrefs({ digest_time: formatted }).then((ok) => {
      if (!ok) setPrefs(previous);
    });
  }

  // ── E-06 Phase 2: preload prefs (optimistic PATCH, mirrors patchPrefs) ──
  // Persists through the SAME notifications/preferences route under a
  // `preload_prefs` key. Returns success so optimistic callers can revert.
  async function patchPreload(patch: Partial<PreloadPreferences>): Promise<boolean> {
    if (!profile) return false;
    const save = preloadStatus.begin();
    try {
      const res = await fetch(`/api/accounts/${profile._id}/notifications/preferences`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preload_prefs: patch }),
      });
      if (res.ok) {
        preloadStatus.succeed(save);
        showToast('Preferences saved.');
        return true;
      }
      if (isDemoRefusal(res)) preloadStatus.clear(save);
      else preloadStatus.fail(save);
      showToast('Could not save preferences.');
      return false;
    } catch {
      preloadStatus.fail(save);
      showToast('Could not save preferences.');
      return false;
    }
  }

  function handlePreloadToggle(key: 'enabled' | 'contributor' | 'following' | 'active_only') {
    const previous = preloadPrefs;
    const next = { ...preloadPrefs, [key]: !preloadPrefs[key] };
    setPreloadPrefs(next);
    void patchPreload({ [key]: next[key] }).then((ok) => {
      if (!ok) setPreloadPrefs(previous);
    });
  }

  // Phase 21 (SR-10): optimistic-set-and-revert-on-failure, mirroring
  // handlePrefToggle — but wired straight to the self-only server action
  // (setMachineAccessOptIn) rather than a PATCH route, since the subject is
  // always the session user and there is no per-account id to address.
  function handleMachineOptInToggle() {
    const previous = machineOptIn;
    const next = !previous;
    setMachineOptIn(next);
    const save = machineStatus.begin();
    void setMachineAccessOptIn(next)
      .then((res) => {
        // Demo copy: automated access is on the blocked list. No status: the
        // demo toast already says why.
        if (res && 'blocked' in res) {
          setMachineOptIn(previous);
          machineStatus.clear(save);
          showDemoToast(demoBlockedToast(DEMO_ACTION_NAMES[res.blocked]));
          return;
        }
        machineStatus.succeed(save);
        showToast(next ? 'Machine access enabled.' : 'Machine access disabled.');
      })
      .catch(() => {
        setMachineOptIn(previous);
        machineStatus.fail(save);
        showToast('Could not save machine access setting.');
      });
  }

  function commitMaxProjects(raw: string) {
    const parsed = parseInt(raw, 10);
    // Clamp to the same 1..50 range the server enforces; fall back to the
    // current value on a non-numeric entry rather than persisting garbage.
    const clamped = isNaN(parsed)
      ? preloadPrefs.max_projects
      : Math.min(PRELOAD_MAX_PROJECTS.max, Math.max(PRELOAD_MAX_PROJECTS.min, parsed));
    setMaxProjectsInput(String(clamped));
    if (clamped === preloadPrefs.max_projects) return; // no-op if unchanged
    const previous = preloadPrefs;
    setPreloadPrefs((prev) => ({ ...prev, max_projects: clamped }));
    void patchPreload({ max_projects: clamped }).then((ok) => {
      if (!ok) {
        setPreloadPrefs(previous);
        setMaxProjectsInput(String(previous.max_projects));
      }
    });
  }

  async function handleStatusChange(accountId: string, newStatus: string, fromTab: TeamTab) {
    setIsActing(accountId);
    try {
      const res = await fetch(`/api/auth/accounts/${accountId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) {
        const data = await res.json();
        setAccounts((prev) =>
          prev.map((a) => (a._id === accountId ? { ...a, status: data.account.status } : a)),
        );
        const messages: Record<string, string> = {
          active: fromTab === 'suspended' ? 'Account reactivated.' : 'Account approved.',
          denied: 'Account denied.',
          suspended: 'Account suspended.',
        };
        showToast(messages[newStatus] ?? 'Account updated.');
        expectNotification();
      } else {
        showToast('Could not update account.');
      }
    } catch {
      showToast('Could not update account.');
    } finally {
      setIsActing(null);
    }
  }

  async function handleDeleteAccount(accountId: string) {
    setIsActing(accountId);
    try {
      const res = await fetch(`/api/accounts/${accountId}`, { method: 'DELETE' });
      if (res.ok) {
        setAccounts((prev) => prev.filter((a) => a._id !== accountId));
        showToast('Account deleted.');
      } else {
        showToast('Could not delete account.');
      }
    } catch {
      showToast('Could not delete account.');
    } finally {
      setIsActing(null);
    }
  }

  function requestConfirm(
    accountId: string,
    accountName: string,
    action: 'approve' | 'deny' | 'suspend' | 'reactivate' | 'delete',
  ) {
    setConfirm({ accountId, accountName, action });
  }

  async function executeConfirmed() {
    if (!confirm) return;
    setConfirm(null);
    if (confirm.action === 'delete') {
      await handleDeleteAccount(confirm.accountId);
    } else {
      const statusMap = { approve: 'active', deny: 'denied', suspend: 'suspended', reactivate: 'active' } as const;
      await handleStatusChange(confirm.accountId, statusMap[confirm.action], activeTab);
    }
  }

  // Capture beforeinstallprompt for the settings install section
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setSettingsPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);

    // Check if already installed (display mode is standalone)
    if (window.matchMedia('(display-mode: standalone)').matches) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads a platform capability (display-mode media query) available only on the client; genuine effect
      setAppInstalled(true);
    }

    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleSettingsInstall = async () => {
    if (!settingsPrompt) return;
    settingsPrompt.prompt();
    const { outcome } = await settingsPrompt.userChoice;
    if (outcome === 'accepted') {
      setAppInstalled(true);
    }
    // Remove pwa-install-dismissed so the nav banner can reappear on next visit if they want
    localStorage.removeItem('pwa-install-dismissed');
    setSettingsPrompt(null);
  };

  useEffect(() => {
    if (!open.team) return;
    const interval = setInterval(async () => {
      if (document.hidden) return;
      try {
        const res = await fetch('/api/accounts');
        if (res.ok) {
          const data = await res.json();
          setAccounts(data.accounts ?? []);
        }
      } catch { /* silent */ }
    }, 10000);
    const autoClose = setTimeout(() => {
      setOpen((s) => ({ ...s, team: false }));
      showToast('Team Management closed to reduce background polling. Reopen to refresh.');
    }, 60000);
    return () => {
      clearInterval(interval);
      clearTimeout(autoClose);
    };
  }, [open.team, activeTab]);

  // Row 10 (v2.0.10): the page's skeleton until the profile arrives, then a
  // 120 ms crossfade: both returns are one SkeletonSwap, so React keeps it.
  if (!profile) {
    return <SkeletonSwap loading skeleton={<SettingsSkeleton />} />;
  }

  const borderRow = '1px solid #2E2E2E';

  return (
    <SkeletonSwap loading={false} skeleton={<SettingsSkeleton />}>
    <div className="px-6 py-8 max-w-2xl mx-auto">
      <Toast toasts={toasts} onDismiss={dismiss} />

      <h1
        className="text-sm uppercase tracking-widest font-semibold mb-8"
        style={{ color: '#EFECE7' }}
      >
        Settings
      </h1>

      {/* ── Section 1: Profile ── */}
      <section className="mb-4">
        <SectionHeader
          title="Profile"
          open={open.profile}
          controls={`${sectionIdBase}-profile`}
          onToggle={() => setOpen((s) => ({ ...s, profile: !s.profile }))}
        />
        <Collapsible open={open.profile} id={`${sectionIdBase}-profile`}>
          <div className="mt-4 flex flex-col gap-3">
            <div className="mb-4">
              <Avatar name={editName} avatarUrl={editAvatar || undefined} tagColor={editColor} size="lg" />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1 uppercase tracking-widest" style={{ color: '#A39C8F' }}>
                Name
              </label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                maxLength={TEXT.displayName}
                className="w-full border bg-[#121212] px-3 py-1.5 text-sm focus:outline-none"
                style={{ borderColor: '#2E2E2E', color: '#EFECE7' }}
                placeholder="Your name"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1 uppercase tracking-widest" style={{ color: '#A39C8F' }}>
                Tag color
              </label>
              <div className="flex items-center gap-3">
                <div className="relative flex-shrink-0">
                  <div
                    className="w-10 h-10 border cursor-pointer"
                    style={{ backgroundColor: editColor, borderColor: '#2E2E2E' }}
                    onClick={() => (document.getElementById('settings-color-input') as HTMLInputElement)?.click()}
                  />
                  <input
                    id="settings-color-input"
                    type="color"
                    value={editColor}
                    onChange={(e) => setEditColor(e.target.value)}
                    className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                    tabIndex={-1}
                    aria-hidden="true"
                  />
                </div>
                <input
                  type="text"
                  value={editColor}
                  // E1 (v2.0.11): no maxLength here. While the field is
                  // clipped from view (as Profile opens: Collapse's height
                  // starts at 0), Chrome counts its selection as 0 characters
                  // against maxlength, so text that replaces a full #rrggbb
                  // was cut to nothing and the field emptied (a paste or fill
                  // of #3E7FD6; the first key typed over a selection). The
                  // same limit, applied here instead (clipTagColor).
                  onChange={(e) => setEditColor(clipTagColor(e.target.value))}
                  className="w-full border bg-[#121212] px-3 py-1.5 text-sm focus:outline-none"
                  style={{ borderColor: '#2E2E2E', color: '#EFECE7' }}
                  placeholder="#6b7280"
                />
                <button
                  type="button"
                  onClick={handleRandomizeColor}
                  title="Randomize color"
                  className="flex-shrink-0 w-9 h-9 flex items-center justify-center border transition-colors"
                  style={{ borderColor: '#2E2E2E', color: '#A39C8F', backgroundColor: '#121212' }}
                  onMouseEnter={(e) => { e.currentTarget.style.color = '#EFECE7'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.color = '#A39C8F'; }}
                >
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M1 4h2l3 4-3 4H1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
                    <path d="M15 4h-2l-3 4 3 4h2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
                    <path d="M1 4l4-3M1 12l4 3M15 4l-4-3M15 12l-4 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1 uppercase tracking-widest" style={{ color: '#A39C8F' }}>
                Avatar{' '}
                <span className="normal-case tracking-normal font-normal" style={{ color: '#A39C8F' }}>
                  (optional)
                </span>
              </label>
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  {!demo && <button
                    type="button"
                    onClick={() => avatarFileRef.current?.click()}
                    disabled={isUploadingAvatar}
                    className="btn-trim btn-pad-1.5 text-xs uppercase tracking-widest border transition-colors flex-shrink-0"
                    style={{
                      borderColor: '#2E2E2E',
                      color: isUploadingAvatar ? '#A39C8F' : '#EFECE7',
                      backgroundColor: '#1a1a1a',
                      opacity: isUploadingAvatar ? 0.6 : 1,
                    }}
                  >
                    {isUploadingAvatar ? 'Uploading...' : 'Upload image'}
                  </button>}
                  <input
                    ref={avatarFileRef}
                    type="file"
                    accept={ALLOWED_IMAGE_TYPES.join(',')}
                    className="hidden"
                    onChange={handleAvatarUpload}
                  />
                  {editAvatar && (
                    <button
                      type="button"
                      onClick={() => setEditAvatar('')}
                      className="text-xs uppercase tracking-widest transition-colors"
                      style={{ color: '#A39C8F' }}
                      onMouseEnter={(e) => { e.currentTarget.style.color = '#EF4444'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.color = '#A39C8F'; }}
                    >
                      Remove
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  value={editAvatar}
                  onChange={(e) => setEditAvatar(e.target.value)}
                  maxLength={TEXT.avatarUrl}
                  className="w-full border bg-[#121212] px-3 py-1.5 text-sm focus:outline-none"
                  style={{ borderColor: '#2E2E2E', color: '#EFECE7' }}
                  placeholder="Or paste a URL…"
                />
              </div>
            </div>

            {(() => {
              const isDirty = !!profile && (
                editName !== profile.name ||
                editColor !== (profile.tag_color ?? '#6b7280') ||
                editAvatar !== (profile.avatar_url ?? '')
              );
              return (
                <div className="pt-1 flex items-center gap-3">
                  <button
                    onClick={handleSaveProfile}
                    disabled={isSaving}
                    className="inline-flex items-center btn-trim btn-pad-2 text-xs font-medium uppercase tracking-widest"
                    style={{
                      backgroundColor: '#EFECE7',
                      color: '#121212',
                      border: '1px solid #EFECE7',
                      opacity: isSaving ? 0.5 : 1,
                    }}
                  >
                    <span>{isSaving ? 'Saving...' : 'Save Profile'}</span>
                  </button>
                  {isDirty && (
                    <button
                      onClick={() => setDiscardConfirmOpen(true)}
                      disabled={isSaving}
                      className="btn-trim btn-pad-2 text-xs font-medium uppercase tracking-widest transition-colors"
                      style={{
                        color: '#A39C8F',
                        border: '1px solid #2E2E2E',
                        backgroundColor: 'transparent',
                        opacity: isSaving ? 0.5 : 1,
                      }}
                    >
                      Discard changes
                    </button>
                  )}
                </div>
              );
            })()}
          </div>
        </Collapsible>
      </section>

      <div style={{ borderTop: borderRow }} />

      {/* ── Section 2: Notifications ── */}
      <section className="mt-4 mb-4">
        <SectionHeader
          title="Notifications"
          open={open.notifications}
          controls={`${sectionIdBase}-notifications`}
          onToggle={() => setOpen((s) => ({ ...s, notifications: !s.notifications }))}
        />
        <Collapsible open={open.notifications} id={`${sectionIdBase}-notifications`}>
          <div className="mt-4">
            <p className="text-xs uppercase tracking-widest mb-2" style={{ color: '#A39C8F' }}>
              Thread events
            </p>
            <div className="mb-4" style={{ border: borderRow }}>
              <ToggleRow label="Thread replies" checked={prefs.notify_on.thread_reply} onChange={() => handleNotifyOnToggle('thread_reply')} />
              <ToggleRow label="Thread mentions" checked={prefs.notify_on.thread_mention} onChange={() => handleNotifyOnToggle('thread_mention')} borderTop />
            </div>

            <p className="text-xs uppercase tracking-widest mb-2" style={{ color: '#A39C8F' }}>
              Project events
            </p>
            <div className="mb-4" style={{ border: borderRow }}>
              <ToggleRow label="Auto thread created" checked={prefs.notify_on.auto_thread_created} onChange={() => handleNotifyOnToggle('auto_thread_created')} />
              <ToggleRow label="Project added" checked={prefs.notify_on.project_added} onChange={() => handleNotifyOnToggle('project_added')} borderTop />
              <ToggleRow label="Project removed" checked={prefs.notify_on.project_removed} onChange={() => handleNotifyOnToggle('project_removed')} borderTop />
            </div>

            {currentUser?.role === 'host' && (
              <>
                <p className="text-xs uppercase tracking-widest mb-2" style={{ color: '#A39C8F' }}>
                  Team events
                </p>
                <div className="mb-4" style={{ border: borderRow }}>
                  <ToggleRow label="New account request" checked={prefs.notify_on.account_pending} onChange={() => handleNotifyOnToggle('account_pending')} />
                </div>
              </>
            )}

            <p className="text-xs uppercase tracking-widest mb-2" style={{ color: '#A39C8F' }}>
              Digest
            </p>
            <div className="mb-4" style={{ border: borderRow }}>
              <ToggleRow label="Daily digest" checked={prefs.daily_digest} onChange={() => handlePrefToggle('daily_digest')} />
              <div className="flex items-center justify-between py-2 px-3" style={{ borderTop: borderRow }}>
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm" style={{ color: '#A39C8F' }}>Digest time</span>
                  <span className="text-xs" style={{ color: '#6B6560' }}>Not yet implemented — digest runs at the server-configured time for all users.</span>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <div className="flex items-center gap-1">
                    {/* Hour */}
                    <input
                      type="number"
                      min={1}
                      max={12}
                      step={1}
                      value={digestH}
                      onChange={(e) => setDigestH(e.target.value)}
                      onBlur={() => commitDigestTime(digestH, digestM, digestAmPm)}
                      className="border bg-[#121212] px-2 py-1 text-xs text-center focus:outline-none"
                      style={{ borderColor: digestError ? '#EF4444' : '#2E2E2E', color: '#EFECE7', width: '3rem' }}
                      placeholder="9"
                    />
                    <span style={{ color: '#A39C8F' }}>:</span>
                    {/* Minute */}
                    <input
                      type="number"
                      min={0}
                      max={59}
                      step={1}
                      value={digestM}
                      onChange={(e) => setDigestM(e.target.value.padStart(2, '0'))}
                      onBlur={() => commitDigestTime(digestH, digestM, digestAmPm)}
                      className="border bg-[#121212] px-2 py-1 text-xs text-center focus:outline-none"
                      style={{ borderColor: digestError ? '#EF4444' : '#2E2E2E', color: '#EFECE7', width: '3rem' }}
                      placeholder="00"
                    />
                    {/* AM/PM toggle */}
                    <button
                      onClick={() => {
                        const next = digestAmPm === 'AM' ? 'PM' : 'AM';
                        setDigestAmPm(next);
                        commitDigestTime(digestH, digestM, next);
                      }}
                      className="btn-trim btn-pad-1 text-xs uppercase tracking-widest border"
                      style={{ borderColor: '#2E2E2E', color: '#EFECE7', backgroundColor: '#1a1a1a', minWidth: '3rem' }}
                    >
                      {digestAmPm}
                    </button>
                  </div>
                  {digestError && (
                    <span className="text-xs" style={{ color: '#EF4444' }}>{digestError}</span>
                  )}
                </div>
              </div>
            </div>

            <p className="text-xs uppercase tracking-widest mb-2" style={{ color: '#A39C8F' }}>
              Global
            </p>
            <div className="mb-4" style={{ border: borderRow }}>
              <ToggleRow label="In-app notifications enabled" checked={prefs.in_app_enabled} onChange={() => handlePrefToggle('in_app_enabled')} />
              {/* Row 9: the note opens its height, then fades in (and back). */}
              <Collapse open={!prefs.in_app_enabled} unmountOnClose>
                <div className="px-3 py-2" style={{ borderTop: borderRow }}>
                  <p className="text-xs" style={{ color: '#A39C8F' }}>
                    When in-app is off, all notifications are suppressed.
                  </p>
                </div>
              </Collapse>
            </div>

            <p className="text-xs uppercase tracking-widest mb-2" style={{ color: '#A39C8F' }}>
              Channels
            </p>
            <div style={{ border: borderRow }}>
              <div className="flex items-center justify-between py-2 px-3">
                <span className="text-sm" style={{ color: '#A39C8F' }}>In-app</span>
                <span className="text-xs uppercase tracking-widest" style={{ color: '#A39C8F' }}>Always on</span>
              </div>
              <ToggleRow
                label={<span>Email <span className="text-xs normal-case tracking-normal" style={{ color: '#A39C8F' }}>(not yet connected)</span></span>}
                checked={prefs.channels.includes('email')}
                onChange={() => handleChannelToggle('email')}
                borderTop
              />
              <ToggleRow
                label={<span>Slack <span className="text-xs normal-case tracking-normal" style={{ color: '#A39C8F' }}>(not yet connected)</span></span>}
                checked={prefs.channels.includes('slack')}
                onChange={() => handleChannelToggle('slack')}
                borderTop
              />
            </div>

            <SaveStatus status={prefsStatus.status} className="mt-3" />
          </div>
        </Collapsible>
      </section>

      <div style={{ borderTop: borderRow }} />

      {/* ── Section 3: Preload (E-06 Phase 2) ── */}
      <section className="mt-4 mb-4">
        <SectionHeader
          title="Preload"
          open={open.preload}
          controls={`${sectionIdBase}-preload`}
          onToggle={() => setOpen((s) => ({ ...s, preload: !s.preload }))}
        />
        <Collapsible open={open.preload} id={`${sectionIdBase}-preload`}>
          <div className="mt-4">
            <p className="text-xs mb-4" style={{ color: '#6B6560' }}>
              Warm project data in the background after you sign in and when you open your projects list, so the
              first click into a project lands on already-loaded data.
            </p>

            <div className="mb-4" style={{ border: borderRow }}>
              <ToggleRow
                label="Preload enabled"
                checked={preloadPrefs.enabled}
                onChange={() => handlePreloadToggle('enabled')}
              />
              {/* Row 9: the note opens its height, then fades in (and back). */}
              <Collapse open={!preloadPrefs.enabled} unmountOnClose>
                <div className="px-3 py-2" style={{ borderTop: borderRow }}>
                  <p className="text-xs" style={{ color: '#A39C8F' }}>
                    Preloading is off — projects load on first click as usual.
                  </p>
                </div>
              </Collapse>
            </div>

            <p className="text-xs uppercase tracking-widest mb-2" style={{ color: '#A39C8F' }}>
              What to preload
            </p>
            <div className="mb-4" style={{ border: borderRow, opacity: preloadPrefs.enabled ? 1 : 0.5 }}>
              <ToggleRow
                label="Projects I contribute to"
                checked={preloadPrefs.contributor}
                onChange={() => handlePreloadToggle('contributor')}
              />
              <ToggleRow
                label="Projects I follow"
                checked={preloadPrefs.following}
                onChange={() => handlePreloadToggle('following')}
                borderTop
              />
              <ToggleRow
                label={<span>Active projects only <span className="text-xs normal-case tracking-normal" style={{ color: '#A39C8F' }}>(skip archived/paused)</span></span>}
                checked={preloadPrefs.active_only}
                onChange={() => handlePreloadToggle('active_only')}
                borderTop
              />
              <div className="flex items-center justify-between py-2 px-3" style={{ borderTop: borderRow }}>
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm" style={{ color: '#A39C8F' }}>Max projects</span>
                  <span className="text-xs" style={{ color: '#6B6560' }}>
                    How many to warm per run ({PRELOAD_MAX_PROJECTS.min}–{PRELOAD_MAX_PROJECTS.max}).
                  </span>
                </div>
                <input
                  type="number"
                  min={PRELOAD_MAX_PROJECTS.min}
                  max={PRELOAD_MAX_PROJECTS.max}
                  step={1}
                  value={maxProjectsInput}
                  onChange={(e) => setMaxProjectsInput(e.target.value)}
                  onBlur={() => commitMaxProjects(maxProjectsInput)}
                  className="border bg-[#121212] px-2 py-1 text-xs text-center focus:outline-none"
                  style={{ borderColor: '#2E2E2E', color: '#EFECE7', width: '3.5rem' }}
                  placeholder="6"
                />
              </div>
            </div>

            <SaveStatus status={preloadStatus.status} className="mt-1" />
          </div>
        </Collapsible>
      </section>

      <div style={{ borderTop: borderRow }} />

      {/* ── Section: Automated Access (Phase 21 / SR-10) ──
          Self-service only — no host/bulk control exists anywhere on this
          page or elsewhere in the app; a member can only ever flip their OWN
          flag (enforced server-side by setMachineAccessOptIn). */}
      <section className="mt-4 mb-4">
        <SectionHeader
          title="Automated Access"
          open={open.machineAccess}
          controls={`${sectionIdBase}-machineAccess`}
          onToggle={() => setOpen((s) => ({ ...s, machineAccess: !s.machineAccess }))}
        />
        <Collapsible open={open.machineAccess} id={`${sectionIdBase}-machineAccess`}>
          <div className="mt-4">
            <p className="text-xs mb-4" style={{ color: '#6B6560' }}>
              Authorize your team&apos;s internal automated tools (MCP) to read your email address and
              GitHub handle when acting on your behalf. This does not grant access to anyone else&apos;s
              account, and it never exposes your GitHub credentials — only your name-equivalent contact
              details. Off by default; you can turn it off at any time.
            </p>
            <div style={{ border: borderRow }}>
              <ToggleRow
                label="Allow automated tools to read my email + GitHub handle"
                checked={machineOptIn}
                onChange={handleMachineOptInToggle}
              />
            </div>
            <SaveStatus status={machineStatus.status} className="mt-3" />
          </div>
        </Collapsible>
      </section>

      {/* ── Discard changes confirmation ── */}
      <Overlay
        open={discardConfirmOpen}
        onClose={() => setDiscardConfirmOpen(false)}
        labelledBy={discardTitleId}
        className="w-full max-w-sm"
        style={{ backgroundColor: '#1a1a1a', border: '1px solid #2E2E2E' }}
        bodyClassName="p-6"
      >
            <p id={discardTitleId} className="text-sm mb-1" style={{ color: '#EFECE7' }}>Discard changes?</p>
            <p className="text-xs mb-6" style={{ color: '#A39C8F' }}>
              Your unsaved changes to name, color, and avatar will be lost.
            </p>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setDiscardConfirmOpen(false)}
                className="btn-trim btn-pad-1.5 text-xs uppercase tracking-widest"
                style={{ color: '#A39C8F', border: '1px solid #2E2E2E' }}
              >
                Cancel
              </button>
              <button
                onClick={handleDiscardChanges}
                className="btn-trim btn-pad-1.5 text-xs uppercase tracking-widest transition-colors"
                style={{ color: '#EF4444', border: '1px solid #EF4444', backgroundColor: 'transparent' }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#EF4444'; e.currentTarget.style.color = '#fff'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = '#EF4444'; }}
              >
                Discard
              </button>
            </div>
      </Overlay>

      {/* ── Confirmation modal ── */}
      {shownConfirm && (
        <Overlay
          open={confirm !== null}
          onClose={() => setConfirm(null)}
          labelledBy={confirmTitleId}
          className="w-full max-w-sm"
          style={{ backgroundColor: '#1a1a1a', border: '1px solid #2E2E2E' }}
          bodyClassName="p-6"
        >
            <p id={confirmTitleId} className="text-sm mb-1" style={{ color: '#EFECE7' }}>
              {shownConfirm.action === 'approve' && `Approve ${shownConfirm.accountName}?`}
              {shownConfirm.action === 'deny' && `Deny ${shownConfirm.accountName}?`}
              {shownConfirm.action === 'suspend' && `Suspend ${shownConfirm.accountName}?`}
              {shownConfirm.action === 'reactivate' && `Reactivate ${shownConfirm.accountName}?`}
              {shownConfirm.action === 'delete' && `Delete ${shownConfirm.accountName}?`}
            </p>
            <p className="text-xs mb-6" style={{ color: '#A39C8F' }}>
              {shownConfirm.action === 'approve' && 'They will be able to sign in.'}
              {shownConfirm.action === 'deny' && 'They will not be able to sign in. You can still approve or delete the account from the Denied tab.'}
              {shownConfirm.action === 'suspend' && 'Their active session will be terminated immediately.'}
              {shownConfirm.action === 'reactivate' && 'They will be able to sign in again.'}
              {shownConfirm.action === 'delete' && 'This permanently removes their account. If they sign in with GitHub again, they return as a new pending account. This cannot be undone.'}
            </p>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setConfirm(null)}
                className="btn-trim btn-pad-1.5 text-xs uppercase tracking-widest"
                style={{ color: '#A39C8F', border: '1px solid #2E2E2E' }}
              >
                Cancel
              </button>
              <ActionButton
                variant={shownConfirm.action === 'approve' || shownConfirm.action === 'reactivate' ? 'approve' : 'danger'}
                disabled={false}
                onClick={executeConfirmed}
              >
                {shownConfirm.action === 'approve' && 'Approve'}
                {shownConfirm.action === 'deny' && 'Deny'}
                {shownConfirm.action === 'suspend' && 'Suspend'}
                {shownConfirm.action === 'reactivate' && 'Reactivate'}
                {shownConfirm.action === 'delete' && 'Delete'}
              </ActionButton>
            </div>
        </Overlay>
      )}

      {/* ── Section 3: Install App ── */}
      <div style={{ borderTop: borderRow }} />
      <section className="mt-4 mb-4">
        <SectionHeader
          title="Install app"
          open={open.install}
          controls={`${sectionIdBase}-install`}
          onToggle={() => setOpen((s) => ({ ...s, install: !s.install }))}
        />
        <Collapsible open={open.install} id={`${sectionIdBase}-install`}>
          <div className="mt-4">
            {appInstalled ? (
              <p className="text-sm text-[#A39C8F]">team-sync is installed on this device.</p>
            ) : settingsPrompt ? (
              <div className="flex flex-col gap-3">
                <p className="text-sm text-[#A39C8F]">
                  Install team-sync as a desktop app for quick access without opening a browser.
                </p>
                <button
                  onClick={handleSettingsInstall}
                  className="self-start bg-[#EFECE7] text-[#121212] border border-[#EFECE7] text-xs uppercase tracking-widest btn-trim btn-pad-2 hover:bg-transparent hover:text-[#EFECE7] transition-colors"
                >
                  Install app
                </button>
              </div>
            ) : (
              <p className="text-sm text-[#A39C8F]">
                To install team-sync, use your browser&apos;s install option — look for an install icon in the address
                bar or use the browser menu.
              </p>
            )}
          </div>
        </Collapsible>
      </section>

      {/* ── Section 4: Team Management (host only) ── */}
      {currentUser?.role === 'host' && (
        <>
          <div style={{ borderTop: borderRow }} />
          <section className="mt-4">
            <SectionHeader
              title="Team Management"
              open={open.team}
              controls={`${sectionIdBase}-team`}
              onToggle={() => setOpen((s) => ({ ...s, team: !s.team }))}
            />
            <Collapsible open={open.team} id={`${sectionIdBase}-team`}>
              <div className="mt-4">
                <div className="flex gap-1 mb-4">
                  {TEAM_TABS.map((tab) => {
                    const count = accounts.filter((a) => a.status === tab).length;
                    const isActive = activeTab === tab;
                    return (
                      <button
                        key={tab}
                        onClick={() => setActiveTab(tab)}
                        className="btn-trim btn-pad-1 text-xs uppercase tracking-widest transition-colors"
                        style={{
                          backgroundColor: isActive ? '#EFECE7' : 'transparent',
                          color: isActive ? '#121212' : '#A39C8F',
                          border: '1px solid #2E2E2E',
                        }}
                      >
                        {tab.charAt(0).toUpperCase() + tab.slice(1)}
                        {tab === 'pending' && count > 0 ? ` (${count})` : ''}
                      </button>
                    );
                  })}
                </div>

                <div style={{ border: '1px solid #2E2E2E' }}>
                  {accounts
                    .filter((a) => a.status === activeTab)
                    .map((account, idx) => (
                      <div
                        key={account._id}
                        className="flex items-center justify-between px-3 py-2"
                        style={{ borderTop: idx > 0 ? '1px solid #2E2E2E' : undefined }}
                      >
                        <div>
                          <span className="text-sm" style={{ color: '#EFECE7' }}>{account.name}</span>
                          <span className="block text-xs" style={{ color: '#A39C8F' }}>{account.email}</span>
                        </div>
                        {account._id !== currentUser?._id && (
                          <div className="flex gap-2">
                            {activeTab === 'pending' && (
                              <>
                                <ActionButton
                                  variant="approve"
                                  disabled={isActing === account._id}
                                  onClick={() => requestConfirm(account._id, account.name, 'approve')}
                                >
                                  Approve
                                </ActionButton>
                                <ActionButton
                                  variant="danger"
                                  disabled={isActing === account._id}
                                  onClick={() => requestConfirm(account._id, account.name, 'deny')}
                                >
                                  Deny
                                </ActionButton>
                              </>
                            )}
                            {activeTab === 'active' && (
                              <ActionButton
                                variant="danger"
                                disabled={isActing === account._id}
                                onClick={() => requestConfirm(account._id, account.name, 'suspend')}
                              >
                                Suspend
                              </ActionButton>
                            )}
                            {(activeTab === 'suspended' || activeTab === 'denied') && (
                              <>
                                {/* A denied account was never active: it is approved, not reactivated. */}
                                <ActionButton
                                  variant="approve"
                                  disabled={isActing === account._id}
                                  onClick={() =>
                                    requestConfirm(
                                      account._id,
                                      account.name,
                                      activeTab === 'denied' ? 'approve' : 'reactivate',
                                    )
                                  }
                                >
                                  {activeTab === 'denied' ? 'Approve' : 'Reactivate'}
                                </ActionButton>
                                <ActionButton
                                  variant="danger"
                                  disabled={isActing === account._id}
                                  onClick={() => requestConfirm(account._id, account.name, 'delete')}
                                >
                                  Delete
                                </ActionButton>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  {accounts.filter((a) => a.status === activeTab).length === 0 && (
                    <div className="px-3 py-4">
                      <p className="text-xs uppercase tracking-widest" style={{ color: '#A39C8F' }}>
                        No {activeTab} accounts
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </Collapsible>
          </section>
        </>
      )}

      {/* ── Demo access (host only; the real copy with the demo cluster configured) ── */}
      {currentUser?.role === 'host' && <DemoAccessSection showToast={showToast} />}

      {/* ── Build info ── */}
      <div style={{ borderTop: borderRow }} className="mt-4 pt-4">
        <p className="text-xs uppercase tracking-widest" style={{ color: '#6B6560' }}>
          Version {getAppVersion()}
        </p>
      </div>
    </div>
    </SkeletonSwap>
  );
}

function ActionButton({
  variant,
  disabled,
  onClick,
  children,
}: {
  variant: 'approve' | 'danger';
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const [hovered, setHovered] = useState(false);

  const approveBase = { backgroundColor: '#16A34A', color: '#fff', border: '1px solid #16A34A' };
  const approveHover = { backgroundColor: '#15803D', color: '#fff', border: '1px solid #15803D' };
  const dangerBase = { color: '#EF4444', border: '1px solid #EF4444', backgroundColor: 'transparent' };
  const dangerHover = { color: '#fff', border: '1px solid #EF4444', backgroundColor: '#EF4444' };

  const style = variant === 'approve'
    ? (hovered ? approveHover : approveBase)
    : (hovered ? dangerHover : dangerBase);

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="btn-trim btn-pad-1 text-xs uppercase tracking-widest transition-colors"
      style={{ ...style, opacity: disabled ? 0.5 : 1 }}
    >
      {/* In the team-management list, a disabled ActionButton means its row action
          is in flight (isActing === account._id) — surface that as "Working…".
          The confirm-modal button passes disabled={false}, so it shows its label. */}
      {disabled ? 'Working…' : children}
    </button>
  );
}

/**
 * A setting's row: its label and a switch (v2.0.10 row 6, V1: every row). The
 * switch is the row's checkbox with role="switch", drawn as a track and a
 * thumb (globals.css `.ts-switch`), so Space and a click anywhere on the row
 * toggle it as before, and the label names it. The row keeps its 36px: the
 * 24px switch with 6px above and below.
 */
function ToggleRow({
  label,
  checked,
  onChange,
  borderTop,
}: {
  label: React.ReactNode;
  checked: boolean;
  onChange: () => void;
  borderTop?: boolean;
}) {
  return (
    <label
      className="flex items-center justify-between gap-3 py-1.5 px-3 cursor-pointer"
      style={{ borderTop: borderTop ? '1px solid #2E2E2E' : undefined }}
    >
      <span className="text-sm" style={{ color: '#A39C8F' }}>{label}</span>
      <span className="ts-switch">
        <input type="checkbox" role="switch" checked={checked} onChange={onChange} />
        <span aria-hidden="true" />
      </span>
    </label>
  );
}
