import { useEffect, useRef } from "react";
import { gsap } from "gsap";

/**
 * ScrollNumber — animated numeric display.
 *
 * Renders a numeric value as a row of digit columns where each column
 * animates its strip via GSAP shortest-path y-transform when the value
 * changes. Non-digit characters (sign, comma, decimal) live on a sibling
 * overlay layer with fade transitions.
 *
 * Currency prefixes ($, €, etc.) are NOT rendered by ScrollNumber —
 * the parent should render them as a static sibling. This keeps the
 * column system focused on digits and lets the parent handle layout.
 *
 * Width is shrink-fit: the component renders exactly as many columns as
 * the current value needs, growing as the value's character count grows
 * (max-cols is grow-only across the component's lifetime so refs persist
 * and animations never break mid-render). Trailing empty cols are not
 * reserved.
 *
 * Ported from standard-website Features.tsx Digit Ticker + Protocol.tsx
 * Step Counter (font reference). The PARENT must wrap ScrollNumber in
 * a `.numeric-title` or `.numeric-supporting` container so the canonical
 * numeric font cascades down to the digit columns. ScrollNumber itself
 * does not apply a font class — keeps the tier choice at the call site.
 */

type ScrollNumberProps = {
  /** The numeric value to display. Pass `Math.abs(value)` and prepend a sign in the parent if you want to control where the sign sits. */
  value: number;
  /** Decimal places. Default: 2. */
  decimals?: number;
  /** Show explicit + sign on positive values. Default: false. */
  showSign?: boolean;
  /** Tailwind size utility for the digit text. Default: "text-base". */
  sizeClassName?: string;
  /** Line-height ratio (multiplied by font-size). Default: 1.2 — gives Inter
   *  ~20% breathing room above/below glyphs so ascenders don't clip. */
  rowHeight?: number;
  /** Extra className applied to the outer flex container. */
  className?: string;
  /** Locale, used by Intl.NumberFormat. Default: "en-US". */
  locale?: string;
};

const STRIP_DIGITS = "0123456789".repeat(3).split("");

function formatBody(value: number, decimals: number, showSign: boolean, locale: string): string {
  const abs = Math.abs(value);
  const body = new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(abs);
  if (value < 0) return `-${body}`;
  if (value > 0 && showSign) return `+${body}`;
  return body;
}

function shortestSteps(from: number, to: number): number {
  const down = (to - from + 10) % 10;
  const up = (from - to + 10) % 10;
  return down <= up ? -down : up;
}

type Col = {
  outer: HTMLDivElement | null;
  wrapper: HTMLDivElement | null;
  strip: HTMLDivElement | null;
  special: HTMLDivElement | null;
};

export default function ScrollNumber({
  value,
  decimals = 2,
  showSign = false,
  sizeClassName = "text-base",
  rowHeight = 1.2,
  className = "",
  locale = "en-US",
}: ScrollNumberProps) {
  const target = formatBody(value, decimals, showSign, locale);
  const targetChars = target.split("");
  const numCols = targetChars.length;

  // maxCols is grow-only — column refs persist across value changes so
  // GSAP animations don't lose their elements when the value temporarily
  // shortens. Once the value reaches a maximum length, that's the
  // permanent column count for the component's lifetime.
  const maxColsRef = useRef(numCols);
  if (numCols > maxColsRef.current) maxColsRef.current = numCols;
  const maxCols = maxColsRef.current;

  const cols = useRef<Col[]>([]);
  while (cols.current.length < maxCols) {
    cols.current.push({ outer: null, wrapper: null, strip: null, special: null });
  }

  // Pad target to maxCols with trailing "" so the animation logic can
  // diff against prevChars (also padded to maxCols).
  const paddedChars: string[] = [];
  for (let i = 0; i < maxCols; i++) {
    paddedChars[i] = i < numCols ? targetChars[i] : "";
  }

  const colHeightPx = useRef(0);
  const prevChars = useRef<string[]>(paddedChars);
  const initialAlignedRef = useRef<string[]>([]);
  if (initialAlignedRef.current.length === 0) {
    initialAlignedRef.current = paddedChars;
  }

  function snapCol(col: Col, ch: string) {
    if (!col.outer) return;
    if (ch === "") {
      gsap.set(col.outer, { opacity: 0 });
      if (col.strip) gsap.set(col.strip, { y: -10 * colHeightPx.current });
    } else if (/\d/.test(ch)) {
      gsap.set(col.outer, { opacity: 1 });
      if (col.wrapper) gsap.set(col.wrapper, { opacity: 1 });
      if (col.special) gsap.set(col.special, { opacity: 0 });
      if (col.strip)
        gsap.set(col.strip, { y: -(10 + Number.parseInt(ch, 10)) * colHeightPx.current });
    } else {
      gsap.set(col.outer, { opacity: 1 });
      if (col.wrapper) gsap.set(col.wrapper, { opacity: 0 });
      if (col.special) {
        col.special.textContent = ch;
        gsap.set(col.special, { opacity: 1 });
      }
      if (col.strip) gsap.set(col.strip, { y: -10 * colHeightPx.current });
    }
  }

  // Mount: measure char height, snap initial state.
  useEffect(() => {
    const stripEl = cols.current.find(c => c.strip)?.strip;
    const sample = stripEl?.children[0] as HTMLElement | undefined;
    colHeightPx.current = sample?.getBoundingClientRect().height || 16;
    initialAlignedRef.current.forEach((ch, i) => snapCol(cols.current[i], ch));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Animate when target changes.
  //
  // Opacity changes are INSTANT (duration: 0). Per-frame tween restarts
  // during sustained scrubbing meant fade tweens never completed —
  // overwrite:"auto" re-targets the tween from "current opacity" to "1"
  // with 0.3s remaining each frame, asymptotically approaching 1 but
  // never reaching it. Result: columns visibly stuck at low opacity
  // for the duration of the scrub, snapping to 1 only when scrubbing
  // stopped (via the no-change pin path).
  //
  // Going instant for opacity removes the bug at the root. The visual
  // delight of ScrollNumber is the strip-spin for digit→digit changes
  // (which is preserved at 0.55s), not opacity fades. Trade-off at rest:
  // single value changes no longer have a soft fade-in for new columns,
  // but the snap is brand-appropriate (institutional, sharp).
  useEffect(() => {
    const fromChars = prevChars.current;
    const toChars = paddedChars;
    if (colHeightPx.current === 0) return;

    const h = colHeightPx.current;

    const fromPadded: string[] = [];
    for (let i = 0; i < maxCols; i++) {
      fromPadded[i] = i < fromChars.length ? fromChars[i] : "";
    }

    fromPadded.forEach((fromCh, i) => {
      const toCh = toChars[i];
      const col = cols.current[i];
      if (!col.outer) return;

      const fromIsDigit = /\d/.test(fromCh);
      const toIsDigit = /\d/.test(toCh);
      const toIsSpecial = toCh !== "" && !toIsDigit;
      const fromD = fromIsDigit ? Number.parseInt(fromCh, 10) : 0;
      const toD = toIsDigit ? Number.parseInt(toCh, 10) : 0;
      const isChange = fromCh !== toCh;

      // ── col.outer opacity ── instant
      gsap.to(col.outer, {
        opacity: toCh === "" ? 0 : 1,
        duration: 0,
        overwrite: "auto",
      });

      // ── col.wrapper / col.special opacity ── instant
      if (toIsDigit) {
        if (col.wrapper) gsap.to(col.wrapper, { opacity: 1, duration: 0, overwrite: "auto" });
        if (col.special) gsap.to(col.special, { opacity: 0, duration: 0, overwrite: "auto" });
      } else if (toIsSpecial) {
        if (col.wrapper) gsap.to(col.wrapper, { opacity: 0, duration: 0, overwrite: "auto" });
        if (col.special) {
          col.special.textContent = toCh;
          gsap.to(col.special, { opacity: 1, duration: 0, overwrite: "auto" });
        }
      }

      // ── col.strip y ── animated only for digit→digit, instant otherwise.
      // (digit→empty no longer spins — col.outer disappears instantly,
      // so a spin-before-disappear would show ~0.4s of rolling then poof.)
      if (col.strip) {
        if (isChange && toIsDigit && fromIsDigit && fromD !== toD) {
          // Real digit→digit change: spin via shortest path.
          const fromY = -(10 + fromD) * h;
          const finalY = -(10 + toD) * h;
          gsap.fromTo(
            col.strip,
            { y: fromY },
            {
              y: fromY + shortestSteps(fromD, toD) * h,
              duration: 0.55,
              ease: "power2.inOut",
              overwrite: "auto",
              onComplete: () => col.strip && gsap.set(col.strip, { y: finalY }),
            },
          );
        } else {
          // No animation: snap strip to the canonical position for toCh.
          // overwrite:"auto" + duration:0 instantly kills any prior tween
          // (running spin, etc.) and asserts the right y position.
          const canonicalY = toIsDigit ? -(10 + toD) * h : -10 * h;
          gsap.to(col.strip, { y: canonicalY, duration: 0, overwrite: "auto" });
        }
      }
    });

    prevChars.current = toChars;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, maxCols]);

  // Settle safety net.
  //
  // Animations get killed mid-flight under fast scrubs (chart scrubbing
  // at 60fps, pointer-leave triggers, etc.). When killed, gsap.fromTo's
  // onComplete doesn't run — the strip y can be left at an intermediate
  // value, or a layer's opacity can be stuck at a partial fade. Render
  // cycles can also race with React's style-prop diffing in ways that
  // strand inline width:0 from a brief trailing-empty state.
  //
  // After ~800ms of idle on the same target (no further value changes),
  // force-snap every column to its canonical state for the current char.
  // This guarantees the user-visible state always converges to the truth
  // of `paddedChars` once scrubbing settles, regardless of how chaotic
  // the in-flight tweens were.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (colHeightPx.current === 0) return;
      const h = colHeightPx.current;
      paddedChars.forEach((ch, i) => {
        const col = cols.current[i];
        if (!col.outer) return;
        if (ch === "") {
          gsap.set(col.outer, { opacity: 0 });
          if (col.strip) gsap.set(col.strip, { y: -10 * h });
        } else if (/\d/.test(ch)) {
          gsap.set(col.outer, { opacity: 1 });
          if (col.wrapper) gsap.set(col.wrapper, { opacity: 1 });
          if (col.special) gsap.set(col.special, { opacity: 0 });
          if (col.strip) gsap.set(col.strip, { y: -(10 + Number.parseInt(ch, 10)) * h });
        } else {
          gsap.set(col.outer, { opacity: 1 });
          if (col.wrapper) gsap.set(col.wrapper, { opacity: 0 });
          if (col.special) {
            col.special.textContent = ch;
            gsap.set(col.special, { opacity: 1 });
          }
          if (col.strip) gsap.set(col.strip, { y: -10 * h });
        }
      });
    }, 800);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, maxCols]);

  return (
    // sizeClassName cascades font-size to wrapper/spans uniformly so all
    // em-based heights resolve consistently. font-family + tabular-nums
    // come from the parent's .numeric-title / .numeric-supporting wrapper.
    <div
      className={`inline-flex items-baseline ${sizeClassName} ${className}`}
      style={{ lineHeight: `${rowHeight}em`, fontVariantNumeric: "tabular-nums" }}
    >
      {Array.from({ length: maxCols }, (_, i) => {
        const ch = paddedChars[i];
        // Trailing empty cols (i >= numCols) collapse to width 0 so the
        // component shrink-fits to the active value with no padding gap.
        const isTrailingEmpty = i >= numCols;
        return (
          <div
            key={i}
            ref={el => {
              cols.current[i].outer = el;
            }}
            style={{
              position: "relative",
              opacity: 0,
              height: `${rowHeight}em`,
              // Explicit "auto" instead of undefined so React's style-diffing
              // always emits a value when isTrailingEmpty toggles. Setting a
              // key to undefined relies on React removing the inline property,
              // which can leak the prior render's width:0 in some reconciler
              // paths.
              width: isTrailingEmpty ? 0 : "auto",
              overflow: isTrailingEmpty ? "hidden" : "visible",
              margin: ch === "." ? "0 -3px 0 -2px" : ch && !/\d/.test(ch) ? "0 -3px" : "0",
            }}
          >
            <div
              ref={el => {
                cols.current[i].wrapper = el;
              }}
              style={{ overflow: "hidden", height: `${rowHeight}em`, lineHeight: `${rowHeight}em` }}
            >
              <div
                ref={el => {
                  cols.current[i].strip = el;
                }}
                style={{ display: "flex", flexDirection: "column" }}
              >
                {STRIP_DIGITS.map((d, si) => (
                  <span
                    key={`scroll_strip_${si}`}
                    style={{
                      lineHeight: `${rowHeight}em`,
                      height: `${rowHeight}em`,
                      display: "block",
                      textAlign: "center",
                    }}
                  >
                    {d}
                  </span>
                ))}
              </div>
            </div>
            <div
              ref={el => {
                cols.current[i].special = el;
              }}
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                opacity: 0,
                lineHeight: `${rowHeight}em`,
              }}
            />
          </div>
        );
      })}
    </div>
  );
}
