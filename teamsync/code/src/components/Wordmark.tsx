/**
 * The TEAM-SYNC wordmark. In the demo copy it carries a small "DEMO" pill, set
 * apart from the letters, so a visitor always sees this is a representation
 * of the app and not the live version (David, 2026-12-20). The real copy's
 * wordmark is unchanged.
 *
 * Colors: the pill's text is #EFECE7 on the page's #121212 (17.3:1) inside a
 * #A39C8F border, the app's muted tone.
 *
 * Alignment: the wordmark is all capitals, so its visual center is half its
 * cap height above the baseline. `vertical-align: middle` centers on half the
 * x-height instead, which left the pill about 0.1em of the wordmark's size too
 * low (1.4px in the 14px header, 2.3px on the 24px sign-in page, measured in
 * the browser). The pill sits in an inline-flex box (no line-height strut of
 * its own) that keeps the wordmark's font size, so `top: -0.1em` scales with
 * the wordmark: measured afterwards, the pill's center is within 0.1px of the
 * letters' center at both sizes.
 *
 * The pill itself follows the rule for every button and pill (v2.0.10 row 7,
 * C7; globals.css `btn-trim`): square corners, the word trimmed to its
 * capitals, the space above, below and beside the capitals equal, and the
 * 0.2em of tracking after the final O taken off the right. It keeps its 16px
 * (one 1.4 line plus 0.1em above and below, `btn-pad-[0.1em]`), so it is a
 * little narrower than before. Everything is in em of the pill's own font, and
 * that font in rem, so the word stays centered at any size, zoom or font
 * setting.
 */
import DisplayText from './DisplayText';

export const DEMO_WORDMARK_LABEL = 'Demo';

/** How far the pill is raised, in the wordmark's own em (see above). */
export const DEMO_PILL_LIFT = '-0.1em';

/** The pill's type size, relative (see above); its spacing is the pill rule's. */
export const DEMO_PILL_STYLE = {
  fontSize: '0.625rem',
} as const;

/**
 * The pill: the pill rule at a 0.1em block padding (16px tall in all), 0.2em
 * tracking (the rule takes the trailing 0.2em off the right).
 */
export const DEMO_PILL_CLASS =
  'inline-block border border-[#A39C8F] font-sans font-semibold uppercase leading-[1.4] tracking-[0.2em] text-[#EFECE7] btn-trim btn-pad-[0.1em]';

export default function Wordmark({ demo = false, pillClassName = '' }: { demo?: boolean; pillClassName?: string }) {
  return (
    <>
      {/* B6a: the fallback at once, then a 200 ms crossfade to Playfair. The
          DEMO pill is not in the display font, so it stays outside it. */}
      <DisplayText testId="wordmark">team-sync</DisplayText>
      {demo && (
        <span
          data-testid="demo-wordmark-pill-box"
          className="relative ml-2 inline-flex align-middle"
          style={{ top: DEMO_PILL_LIFT }}
        >
          <span
            data-testid="demo-wordmark-pill"
            className={pillClassName ? `${DEMO_PILL_CLASS} ${pillClassName}` : DEMO_PILL_CLASS}
            style={DEMO_PILL_STYLE}
          >
            {DEMO_WORDMARK_LABEL}
          </span>
        </span>
      )}
    </>
  );
}
