/**
 * The Team page's layout pieces and its skeleton (v2.0.10 batch 6, row 10).
 * TeamPage and the skeleton share the page, header and member card classes;
 * the skeleton draws the current user's card first (with its ring and the
 * "Available projects" row, as the page does), then three more members, with
 * names and projects masked and the labels readable (V3).
 *
 * Pure: no hooks, no `'use client'`.
 */
import DisplayText from '../DisplayText';
import { Mask, SkeletonBody, type SkeletonVariant } from '../skeleton/Skeleton';
import { SK_FIT_ATTR } from '@/lib/skeleton';

export const TEAM_PAGE_CLASS = 'max-w-4xl mx-auto px-4 py-6';
export const TEAM_HEADER_CLASS = 'flex items-baseline justify-between mb-6 max-md:flex-wrap max-md:gap-x-4 max-md:gap-y-1';
export const TEAM_TITLE_CLASS = 'font-[family-name:var(--font-display)] text-2xl text-[#EFECE7] tracking-wide';
export const TEAM_SETTINGS_LINK_CLASS = 'text-xs uppercase tracking-widest';
export const TEAM_SETTINGS_LINK_STYLE = { color: '#A39C8F', textDecoration: 'underline' } as const;
/** The page's link to Settings: a static label, readable in the skeleton too. */
export const TEAM_SETTINGS_LINK_TEXT = 'Update your profile in Settings';
export const TEAM_LIST_CLASS = 'flex flex-col gap-3';
export function memberCardClass(isCurrentUser: boolean): string {
  return `bg-[#232323] border p-4 ${
    isCurrentUser ? 'border-[#EFECE7]/60 ring-2 ring-[#EFECE7]/40' : 'border-[#2E2E2E]'
  }`;
}
export const MEMBER_HEADER_CLASS = 'flex items-center gap-3 mb-3';
export const MEMBER_NAME_CLASS = 'font-semibold text-[#EFECE7] text-sm';
export const MEMBER_LABEL_CLASS = 'text-xs text-[#A39C8F] uppercase tracking-widest';
// The chip rows' classes, as TeamPage draws them.
const CHIPS_CLASS = 'flex flex-wrap gap-1.5';
const CHIP_CLASS = 'inline-flex items-center gap-1.5 text-xs btn-trim btn-pad-1 border font-medium uppercase tracking-widest max-w-[50%]';
const HINT_CLASS = 'normal-case tracking-normal text-[#A39C8F]/60 ml-1 font-normal';

/**
 * Placeholder members: only their sizes show. The shape follows a typical
 * team (the demo's): your card with one row of today's projects and seven to
 * add, then members on one or two projects. Each chip's placeholder is within
 * a few px of the width of the demo project it stands for, so a row of chips
 * wraps at the same widths as the page's (a chip is at most half the row, so
 * at 375 px two chips share a line only when the second is short enough).
 */
const MEMBERS = [
  {
    name: 'Placeholder name',
    today: ['Nothing today'],
    available: [
      'A placeholder',
      'A sample project',
      'Placeholder project',
      'Project title 1',
      'A project title',
      'Another placeholder',
      'A placeholder title here',
    ],
  },
  { name: 'Placeholder name', today: ['A project title'] },
  { name: 'Member name', today: ['Sample project 2', 'Project titles'] },
  { name: 'Placeholder name', today: ['Placeholder project'] },
  // Four more, so a tall screen is filled; the below-the-fold trim (D2,
  // lib/skeleton.ts) hides the members that don't fit.
  { name: 'Member name', today: ['A project title'] },
  { name: 'Placeholder name', today: ['Sample project 2', 'Project titles'] },
  { name: 'Member name', today: ['Placeholder project'] },
  { name: 'Placeholder name', today: ['A project title'] },
] as const;

function MemberSkeleton({ index }: { index: number }) {
  const m = MEMBERS[index];
  const isCurrentUser = index === 0;
  return (
    <div className={memberCardClass(isCurrentUser)} data-skel={`member-${index}`} {...{ [SK_FIT_ATTR]: `team-member-${index}` }}>
      <div className={MEMBER_HEADER_CLASS}>
        {/* Avatar size="lg": 48px */}
        <Mask className="inline-block w-12 h-12 rounded-full flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <Mask className={MEMBER_NAME_CLASS}>{m.name}</Mask>
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <p className={`${MEMBER_LABEL_CLASS} py-0.5`}>
              Working on today
              {isCurrentUser && <span className={HINT_CLASS}>— click to remove</span>}
            </p>
          </div>
          <div className={CHIPS_CLASS}>
            {m.today.map((title, i) => (
              <Mask key={i} className={CHIP_CLASS}>
                <span className="truncate">{title}</span>
              </Mask>
            ))}
          </div>
        </div>
        {'available' in m && (
          <div>
            <p className={`${MEMBER_LABEL_CLASS} mb-1.5`}>
              Available projects
              <span className={HINT_CLASS}>— click to add</span>
            </p>
            <div className={CHIPS_CLASS}>
              {m.available.map((title, i) => (
                <Mask key={i} className={CHIP_CLASS}>
                  <span className="opacity-60 leading-none shrink-0">+</span>
                  <span className="truncate">{title}</span>
                </Mask>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function TeamSkeleton({ variant = 'route' }: { variant?: SkeletonVariant }) {
  return (
    <SkeletonBody testId="team-skeleton" variant={variant}>
      <div className={TEAM_PAGE_CLASS}>
        <div className={TEAM_HEADER_CLASS}>
          <h1 className={TEAM_TITLE_CLASS} data-skel="team-title">
            <DisplayText>Team</DisplayText>
          </h1>
          <span className={TEAM_SETTINGS_LINK_CLASS} style={TEAM_SETTINGS_LINK_STYLE} data-skel="team-settings-link">
            {TEAM_SETTINGS_LINK_TEXT}
          </span>
        </div>
        <div className={TEAM_LIST_CLASS}>
          {MEMBERS.map((_, i) => (
            <MemberSkeleton key={i} index={i} />
          ))}
        </div>
      </div>
    </SkeletonBody>
  );
}
