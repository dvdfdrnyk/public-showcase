/**
 * The skeletons of the pages that fetch their own data after they mount
 * (v2.0.10 batch 6, row 10; Q10: real skeletons instead of "Loading…"):
 * Digest, Settings, Memory and a module page. Each is drawn in its page's own
 * layout, with the page's headings and labels readable and the data masked
 * (V3); the page crossfades from it with SkeletonSwap.
 *
 * Settings opens with every section closed, so its skeleton is the page's
 * own section headers: nothing in it is data.
 *
 * Pure: no hooks, no `'use client'` (SectionHeader comes from a client module,
 * so the Settings skeleton is drawn by the client page only).
 */
import { Mask, SkeletonBody } from './Skeleton';
import { SectionHeader } from '../settings/SettingsSection';

const noop = () => {};

// ─── Digest ──────────────────────────────────────────────────────────────

/** Placeholder activity: a typical day (the demo's), a thread for each of five projects. */
const DIGEST_GROUPS = [
  { title: 'Placeholder project', threads: ['A placeholder synopsis of a thread from yesterday.'] },
  { title: 'Another project', threads: ['A placeholder synopsis of a thread from yesterday, long enough to run to a second line in the card.'] },
  { title: 'Project name here', threads: ['A placeholder synopsis of a thread.'] },
  { title: 'Placeholder project', threads: ['A placeholder synopsis of a thread from yesterday.'] },
  { title: 'Another project', threads: ['Another placeholder synopsis of a thread.'] },
] as const;
const DIGEST_FOLLOWED = ['Placeholder project', 'Another project', 'Project name'] as const;

/** Below the page's own "Daily Digest" heading: the metadata line, activity and the followed projects. */
export function DigestSkeleton() {
  return (
    <SkeletonBody testId="digest-skeleton" variant="swap">
      <p className="text-xs text-[#A39C8F] mb-6">
        <Mask>Last delivered: Jan 1, 9:00 AM · Next run: Jan 2, 9:00 AM</Mask>
      </p>
      <h2 className="text-xs uppercase tracking-widest font-semibold text-[#A39C8F] mb-3">Yesterday&apos;s Activity</h2>
      <div className="mb-8">
        {DIGEST_GROUPS.map((group, g) => (
          <div key={g} className="mb-6">
            <h3 className="text-xs uppercase tracking-widest font-semibold text-[#EFECE7] border-b border-[#2E2E2E] pb-2 mb-3">
              <Mask>{group.title}</Mask>
            </h3>
            {group.threads.map((synopsis, i) => (
              <div key={i} className="bg-[#232323] border border-[#2E2E2E] px-4 py-3 mb-2">
                <div className="flex items-start gap-2 mb-1">
                  <Mask className="text-xs uppercase tracking-widest border border-[#2E2E2E] btn-trim btn-pad-0.5 shrink-0">Manual</Mask>
                  <p className="text-sm text-[#EFECE7]">
                    <Mask>{synopsis}</Mask>
                  </p>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
      <h2 className="text-xs uppercase tracking-widest font-semibold text-[#A39C8F] mb-3">Following</h2>
      <div className="flex flex-col gap-2">
        {DIGEST_FOLLOWED.map((title) => (
          <div key={title} className="border border-[#2E2E2E] bg-[#232323]">
            <div className="flex items-center justify-between px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-sm truncate">
                  <Mask>{title}</Mask>
                </span>
              </div>
              <div className="flex items-center gap-3 shrink-0 ml-4">
                <span className="text-xs uppercase tracking-widest text-[#A39C8F]">Notifications</span>
                <span className="text-xs uppercase tracking-widest text-[#A39C8F]">Unfollow</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </SkeletonBody>
  );
}

// ─── Settings ────────────────────────────────────────────────────────────

const SETTINGS_SECTIONS = ['Profile', 'Notifications', 'Preload', 'Automated Access', 'Install app'] as const;

/** The whole page: its title and its sections, all closed, as the page opens. */
export function SettingsSkeleton() {
  return (
    <SkeletonBody testId="settings-skeleton" variant="swap">
      <div className="px-6 py-8 max-w-2xl mx-auto">
        <h1 className="text-sm uppercase tracking-widest font-semibold mb-8" style={{ color: '#EFECE7' }}>
          Settings
        </h1>
        {SETTINGS_SECTIONS.map((title, i) => (
          <div key={title}>
            {i > 0 && <div style={{ borderTop: '1px solid #2E2E2E' }} />}
            <section className={i === 0 ? 'mb-4' : 'mt-4 mb-4'} data-skel={`settings-section-${i}`}>
              <SectionHeader title={title} open={false} onToggle={noop} />
            </section>
          </div>
        ))}
        {/* Build info */}
        <div style={{ borderTop: '1px solid #2E2E2E' }} className="mt-4 pt-4">
          <p className="text-xs uppercase tracking-widest" style={{ color: '#6B6560' }}>
            <Mask>Version 0.0.0</Mask>
          </p>
        </div>
      </div>
    </SkeletonBody>
  );
}

// ─── Memory ──────────────────────────────────────────────────────────────

const MEMORY_SELECT_CLASS = 'w-full border bg-[#121212] px-3 py-2 text-sm text-[#EFECE7] border-[#2E2E2E]';
const MEMORY_HEADING_CLASS = 'text-xs uppercase tracking-widest font-semibold text-[#EFECE7]';

/** Below the page's own heading and intro: the project and preset pickers, then the memory rows. */
export function MemorySkeleton() {
  return (
    <SkeletonBody testId="memory-skeleton" variant="swap">
      <section className="mb-8">
        <h2 className={MEMORY_HEADING_CLASS}>Project &amp; preset</h2>
        <p className="text-[12px]/[16px] text-[#A39C8F] mt-1 mb-3">
          Pick a project to auto-select its preset, or choose a preset directly. New projects have no preset —
          that&apos;s fine, you&apos;ll get globals only.
        </p>
        <div className="flex flex-col sm:flex-row gap-3" data-skel="memory-pickers">
          {['Project', 'Preset'].map((label) => (
            <div key={label} className="flex-1">
              <span className="block text-[11px]/[16px] uppercase tracking-widest text-[#A39C8F] mb-1">{label}</span>
              <div className={MEMORY_SELECT_CLASS}>
                <Mask>— none selected —</Mask>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="mb-8">
        <h2 className={MEMORY_HEADING_CLASS}>
          <Mask>Project preset (mandatory)</Mask>
        </h2>
        <div className="mt-3 space-y-2">
          {['A placeholder memory', 'Another placeholder memory', 'A placeholder memory title'].map((title) => (
            <div key={title} className="border border-[#2E2E2E] bg-[#1C1C1C] px-3 py-2 text-sm">
              <Mask>{title}</Mask>
            </div>
          ))}
        </div>
      </section>
    </SkeletonBody>
  );
}

// ─── A module's page ─────────────────────────────────────────────────────

/** A module's page: its heading and a card (a module draws its own content). */
export function ModuleSkeleton() {
  return (
    <SkeletonBody testId="module-skeleton" variant="swap">
      <div className="px-6 py-8 max-w-3xl mx-auto space-y-6">
        <h1 className="text-sm uppercase tracking-widest font-semibold text-[#EFECE7]">
          <Mask>Module name</Mask>
        </h1>
        <div className="border border-[#2E2E2E] bg-[#232323] p-4 flex flex-col gap-2">
          {['A placeholder line of the module', 'Another placeholder line', 'A third placeholder line of the module'].map((line) => (
            <span key={line} className="text-sm block">
              <Mask>{line}</Mask>
            </span>
          ))}
        </div>
      </div>
    </SkeletonBody>
  );
}
