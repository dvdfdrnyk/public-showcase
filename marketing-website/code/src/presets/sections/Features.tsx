import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import SectionLabel from "../../components/SectionLabel";
import { gsap } from "gsap";
import { animationFrameAt, debugMark } from "../../utils/animationFrame";

const TRIGGER_PCT = 82; // % from viewport top where IO fires (lower = fires deeper into view)

/* ─── Digit Ticker — ScrollNumber mechanic, $ slides as a sibling span ──
 *
 *  $ is NOT a column. It sits before the 7 fixed columns and slides
 *  left/right via GSAP transform when the digit count changes:
 *
 *  TICKER_TOTALS[0-1] = 3-digit (XXX.XX) — $ shifted right by one col width
 *  TICKER_TOTALS[2-5] = 4-digit (XXXX.XX) — $ at x:0 (natural position)
 *  Loop-back (5→0): all digits spin via shortest path, $ slides back right.
 * ─────────────────────────────────────────────────────────────────────────── */
const TICKER_TOTALS = [
  "962.47", // initial
  "966.84", // Whole Foods  +$4.37
  "1,003.78", // Delta        +$36.94   ← 3-digit → 4-digit (thousands comma appears)
  "1,014.24", // Per Se       +$10.46
  "1,019.33", // Equinox      +$5.09
  "1,110.79", // Hermès       +$91.46
];

const T_MAX = Math.max(...TICKER_TOTALS.map((v) => v.length)); // 7
const T_ROW = 32; // px — text-2xl line-height

function tRightAlign(str: string): string[] {
  const arr = new Array<string>(T_MAX).fill("");
  str.split("").forEach((ch, j) => {
    arr[T_MAX - str.length + j] = ch;
  });
  return arr;
}

const T_ALIGNED = TICKER_TOTALS.map(tRightAlign);

// Per-column special (non-digit) character: "." for the decimal column,
// "," for the thousands column. null for digit-only columns.
const T_COL_SPECIAL: (string | null)[] = Array.from(
  { length: T_MAX },
  (_, i) => {
    for (const a of T_ALIGNED) {
      const ch = a[i];
      if (ch && !/\d/.test(ch)) return ch;
    }
    return null;
  },
);

const T_STRIP = new Array(3).fill(null).flatMap(() => "0123456789".split(""));

// Per-side negative margin on special (non-digit) cols — see the col outer JSX.
// Used when computing the $ offset so we don't overshoot past those cols.
const SPECIAL_MARGIN_PX = 3;

// Shortest-path spin direction (negative = strip scrolls up, positive = down)
function tSteps(from: number, to: number): number {
  const down = (to - from + 10) % 10;
  const up = (from - to + 10) % 10;
  return down <= up ? -down : up;
}

type TCol = {
  outer: HTMLDivElement | null;
  wrapper: HTMLDivElement | null;
  strip: HTMLDivElement | null;
  special: HTMLDivElement | null;
};

function DigitTicker({ totalIndex }: Readonly<{ totalIndex: number }>) {
  const cols = useRef<TCol[]>(
    Array.from({ length: T_MAX }, () => ({
      outer: null,
      wrapper: null,
      strip: null,
      special: null,
    })),
  );
  const dollarRef = useRef<HTMLSpanElement | null>(null);
  const colWidthRef = useRef(0);
  const prevIdx = useRef(totalIndex);
  const checkerRef = useRef<gsap.core.Tween | null>(null);

  // Snap all columns to a known state instantly (no animation)
  function snapTo(index: number) {
    T_ALIGNED[index].forEach((ch, i) => {
      const col = cols.current[i];
      if (!col.outer) return;
      if (ch === "") {
        gsap.set(col.outer, { opacity: 0 });
        if (col.strip) gsap.set(col.strip, { y: -10 * T_ROW });
      } else if (/\d/.test(ch)) {
        gsap.set(col.outer, { opacity: 1 });
        if (col.wrapper) gsap.set(col.wrapper, { opacity: 1 });
        if (col.special) gsap.set(col.special, { opacity: 0 });
        if (col.strip)
          gsap.set(col.strip, { y: -(10 + Number.parseInt(ch)) * T_ROW });
      } else {
        // "." — show special overlay, hide digit strip
        gsap.set(col.outer, { opacity: 1 });
        if (col.wrapper) gsap.set(col.wrapper, { opacity: 0 });
        if (col.special) gsap.set(col.special, { opacity: 1 });
        if (col.strip) gsap.set(col.strip, { y: -10 * T_ROW });
      }
    });
  }

  // Sum the effective widths of the leading empty cols — this is where $
  // should sit so it lands flush with the leftmost visible character.
  // Special cols (., ,) have a -3px margin on each side, so their flex
  // contribution is colW - 2*SPECIAL_MARGIN_PX rather than colW. Ignoring
  // that caused the $ to overshoot into the first digit in 3-digit mode.
  const dollarOffset = (idx: number, colW: number) => {
    const aligned = T_ALIGNED[idx];
    let x = 0;
    for (let i = 0; i < aligned.length; i++) {
      if (aligned[i] !== "") break;
      x += T_COL_SPECIAL[i] !== null ? colW - 2 * SPECIAL_MARGIN_PX : colW;
    }
    return x;
  };

  // Mount: measure col width → position $ → snap columns
  useEffect(() => {
    const colW = cols.current[0].outer?.getBoundingClientRect().width ?? 16;
    colWidthRef.current = colW;
    if (dollarRef.current)
      gsap.set(dollarRef.current, { x: dollarOffset(totalIndex, colW) });
    snapTo(totalIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Animate transitions when totalIndex changes
  useEffect(() => {
    const fromChars = T_ALIGNED[prevIdx.current];
    const toChars = T_ALIGNED[totalIndex];

    // $ slide: animate when the value's length changed — 3-digit ↔ 4-digit,
    // or any other boundary if more values are added later.
    const fromX = dollarOffset(prevIdx.current, colWidthRef.current);
    const toX = dollarOffset(totalIndex, colWidthRef.current);
    if (fromX !== toX && dollarRef.current) {
      const isShrink = toX > fromX; // $ moves right ⇒ value got smaller
      gsap.to(dollarRef.current, {
        x: toX,
        duration: isShrink ? 0.35 : 0.4,
        ease: "power2.inOut",
        delay: isShrink ? 0.3 : 0, // delay shrink to sync with col fade-out
        overwrite: "auto",
      });
    }

    // Column animations. Cases handled: "" → digit, digit → "",
    // digit → digit, "" → special (e.g. comma fade-in), special → "".
    // "." → "." and "," → "," short-circuit via the `fromCh === toCh` check.
    fromChars.forEach((fromCh, i) => {
      const toCh = toChars[i];
      if (fromCh === toCh) return;
      const col = cols.current[i];
      if (!col.outer) return;
      const fromD = /\d/.test(fromCh) ? Number.parseInt(fromCh) : 0;
      const toD = /\d/.test(toCh) ? Number.parseInt(toCh) : 0;

      // "" → special (e.g. comma appearing when value crosses $999.99): fade in
      if (fromCh === "" && toCh !== "" && !/\d/.test(toCh)) {
        if (col.wrapper) gsap.set(col.wrapper, { opacity: 0 });
        if (col.special) gsap.set(col.special, { opacity: 1 });
        if (col.strip) gsap.set(col.strip, { y: -10 * T_ROW });
        gsap.to(col.outer, { opacity: 1, duration: 0.3, overwrite: "auto" });
        return;
      }

      // special → "" (e.g. comma disappearing on loop-back to 3-digit): fade out
      if (fromCh !== "" && !/\d/.test(fromCh) && toCh === "") {
        gsap.to(col.outer, {
          opacity: 0,
          duration: 0.3,
          overwrite: "auto",
        });
        return;
      }

      // "" → digit: col 0 fade-in + spin to leading digit
      if (fromCh === "" && /\d/.test(toCh)) {
        if (col.strip) gsap.set(col.strip, { y: -10 * T_ROW });
        if (col.wrapper) gsap.set(col.wrapper, { opacity: 1 });
        if (col.special) gsap.set(col.special, { opacity: 0 });
        gsap.to(col.outer, { opacity: 1, duration: 0.3, overwrite: "auto" });
        if (col.strip)
          gsap.fromTo(
            col.strip,
            { y: -10 * T_ROW },
            {
              y: -10 * T_ROW + tSteps(0, toD) * T_ROW,
              duration: 0.55,
              ease: "power2.inOut",
              overwrite: "auto",
              onComplete: () =>
                void (
                  col.strip && gsap.set(col.strip, { y: -(10 + toD) * T_ROW })
                ),
            },
          );
        return;
      }

      // digit → "": col 0 spin-to-0 + fade-out
      if (/\d/.test(fromCh) && toCh === "") {
        if (col.strip && fromD !== 0)
          gsap.fromTo(
            col.strip,
            { y: -(10 + fromD) * T_ROW },
            {
              y: -(10 + fromD) * T_ROW + tSteps(fromD, 0) * T_ROW,
              duration: 0.4,
              ease: "power2.inOut",
              overwrite: "auto",
              onComplete: () =>
                void (col.strip && gsap.set(col.strip, { y: -10 * T_ROW })),
            },
          );
        gsap.to(col.outer, {
          opacity: 0,
          duration: 0.3,
          delay: fromD !== 0 ? 0.35 : 0,
          overwrite: "auto",
        });
        return;
      }

      // digit → digit: spin via shortest path
      if (/\d/.test(fromCh) && /\d/.test(toCh) && fromD !== toD && col.strip) {
        gsap.fromTo(
          col.strip,
          { y: -(10 + fromD) * T_ROW },
          {
            y: -(10 + fromD) * T_ROW + tSteps(fromD, toD) * T_ROW,
            duration: 0.55,
            ease: "power2.inOut",
            overwrite: "auto",
            onComplete: () =>
              void (
                col.strip && gsap.set(col.strip, { y: -(10 + toD) * T_ROW })
              ),
          },
        );
      }
    });

    // Guard: after animations settle, verify col 0 visibility matches totalIndex
    const expectedCh = T_ALIGNED[totalIndex][0];
    checkerRef.current = gsap.delayedCall(0.7, () => {
      const col = cols.current[0];
      if (!col.outer) return;
      const shouldShow = /\d/.test(expectedCh);
      const opacity = gsap.getProperty(col.outer, "opacity") as number;
      if (shouldShow && opacity < 0.5) {
        if (col.wrapper) gsap.set(col.wrapper, { opacity: 1 });
        if (col.special) gsap.set(col.special, { opacity: 0 });
        if (col.strip)
          gsap.set(col.strip, {
            y: -(10 + Number.parseInt(expectedCh)) * T_ROW,
          });
        gsap.set(col.outer, { opacity: 1 });
      } else if (!shouldShow && opacity > 0.5) {
        gsap.set(col.outer, { opacity: 0 });
      }
    });

    prevIdx.current = totalIndex;
    return () => {
      checkerRef.current?.kill();
    };
  }, [totalIndex]);

  return (
    <div className="flex items-center">
      {/* $ sits outside the column system and slides left/right via GSAP */}
      <span
        ref={dollarRef}
        className="font-playfair text-ivory"
        style={{
          fontSize: "1.5rem",
          lineHeight: `${T_ROW}px`,
          display: "block",
          letterSpacing: 0,
        }}
      >
        $
      </span>
      {Array.from({ length: T_MAX }, (_, i) => (
        <div
          key={i}
          ref={(el) => {
            cols.current[i].outer = el;
          }}
          style={{
            position: "relative",
            opacity: 0,
            // Decimal column: pull flanking digits inward to close the excess gap
            ...(T_COL_SPECIAL[i] !== null ? { margin: "0 -3px" } : {}),
          }}
        >
          <div
            ref={(el) => {
              cols.current[i].wrapper = el;
            }}
            style={{ overflow: "hidden", height: T_ROW }}
          >
            <div
              ref={(el) => {
                cols.current[i].strip = el;
              }}
              style={{ display: "flex", flexDirection: "column" }}
            >
              {T_STRIP.map((d, si) => (
                <span
                  key={`t_strip_${si + 1}`}
                  className="font-playfair text-ivory"
                  style={{
                    fontSize: "1.5rem",
                    lineHeight: `${T_ROW}px`,
                    display: "block",
                    fontVariantNumeric: "tabular-nums",
                    letterSpacing: 0,
                    textAlign: "center",
                  }}
                >
                  {d}
                </span>
              ))}
            </div>
          </div>
          {/* "." overlay — col 4 only */}
          {T_COL_SPECIAL[i] !== null && (
            <div
              ref={(el) => {
                cols.current[i].special = el;
              }}
              style={{
                position: "absolute",
                inset: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                opacity: 0,
              }}
            >
              <span
                className="font-playfair text-ivory"
                style={{
                  fontSize: "1.5rem",
                  lineHeight: `${T_ROW}px`,
                  letterSpacing: 0,
                }}
              >
                {T_COL_SPECIAL[i]}
              </span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/* ─── Card 1: Diagnostic Shuffler ─────────────────────────────────────── */
const SHUFFLER_ITEMS = [
  { label: "Portfolio Risk", value: "A+", meta: "Low volatility detected" },
  { label: "Equity Value", value: "$284,063.00", meta: "Linked holdings" },
  { label: "Dynamic Limit", value: "$116,466.00", meta: "Active credit line" },
];

// Vertical offset that centers the card stack within the h-56 animation container.
// Stack height ≈ card_height (~100px) + 2 × 18px back offsets (36px) = ~136px.
// Centering: (224 - 136) / 2 ≈ 44px.
const STACK_TOP = 44;

function ShufflerCard() {
  const n = SHUFFLER_ITEMS.length;
  const cardRefs = useRef<(HTMLDivElement | null)[]>([null, null, null]);
  const frontRef = useRef(0); // which SHUFFLER_ITEMS index is at the front visual position
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function advance() {
      const front = frontRef.current;
      const mid = (front + 1) % n;
      const back = (front + 2) % n;

      const frontEl = cardRefs.current[front]; // dismisses, then re-enters as new back
      const midEl = cardRefs.current[mid]; // advances to front
      const backEl = cardRefs.current[back]; // advances to mid

      if (!frontEl || !midEl || !backEl) return;

      // Keep front card above everything while it exits so it visibly
      // slides off unobscured. Promote mid/back to their new z-order now —
      // they're moving downward so the change causes no visual conflict.
      gsap.set(frontEl, { zIndex: 4 });
      gsap.set(midEl, { zIndex: 3 });
      gsap.set(backEl, { zIndex: 2 });

      // Mid → Front
      gsap.to(midEl, {
        top: STACK_TOP,
        scale: 1,
        duration: 0.35,
        ease: "power2.inOut",
        overwrite: "auto",
      });

      // Back → Mid
      gsap.to(backEl, {
        top: STACK_TOP + 18,
        scale: 0.96,
        duration: 0.35,
        ease: "power2.inOut",
        overwrite: "auto",
      });

      // Front: dismiss toward top-left, then re-enter from bottom-right as new back
      gsap.to(frontEl, {
        x: -36,
        y: -24,
        opacity: 0,
        duration: 0.28,
        ease: "power2.in",
        overwrite: "auto",
        onComplete: () => {
          // Snap to offset below-right of the back position, fully invisible
          gsap.set(frontEl, {
            top: STACK_TOP + 50,
            x: 22,
            y: 0,
            scale: 0.86,
            opacity: 0,
            zIndex: 1,
          });
          // Slide diagonally into the back position
          gsap.to(frontEl, {
            top: STACK_TOP + 36,
            x: 0,
            scale: 0.92,
            opacity: 1,
            duration: 0.35,
            ease: "power2.out",
            overwrite: "auto",
          });
        },
      });

      frontRef.current = mid;
    }

    let intervalId: ReturnType<typeof setInterval> | null = null;

    function start() {
      if (intervalId !== null) return;
      intervalId = setInterval(advance, 2800);
    }

    function stop() {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    }

    start();

    const observer = new IntersectionObserver(
      ([entry]) => {
        entry.isIntersecting ? start() : stop();
      },
      { rootMargin: "400px 0px 400px 0px", threshold: 0 },
    );
    if (containerRef.current) observer.observe(containerRef.current);

    return () => {
      stop();
      observer.disconnect();
    };
  }, []);

  return (
    <div ref={containerRef} className="relative h-full overflow-hidden">
      {SHUFFLER_ITEMS.map((item, i) => (
        <div
          key={item.label}
          ref={(el) => {
            cardRefs.current[i] = el;
          }}
          className="absolute left-0 right-0"
          style={{
            top: `${i * 18 + STACK_TOP}px`,
            zIndex: n - i,
            transform: `scale(${1 - i * 0.04})`,
            transformOrigin: "top center",
          }}
        >
          <div
            className="bg-ash border border-smoke rounded-[4px] px-4 py-3 flex flex-col gap-1"
            style={{
              background: "rgba(18,18,18,1)",
              border: "1px solid rgba(56,56,56,0.8)",
            }}
          >
            <p className="font-inter text-stone text-xs uppercase tracking-widest whitespace-nowrap">
              {item.label}
            </p>
            <p
              className="font-playfair text-ivory text-2xl whitespace-nowrap"
              style={{
                letterSpacing: "0.1em",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {item.value}
            </p>
            <p className="font-inter text-stone/60 text-xs whitespace-nowrap">
              {item.meta}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ─── Card 2: Telemetry Typewriter ─────────────────────────────────────── */
const TW_MESSAGES = [
  "POSITION MAINTAINED: AAPL 1,200 SHS",
  "TRANSACTION APPROVED: $4,200.00",
  "CAPITAL GAINS EVENT: AVOIDED",
  "MARKET EXPOSURE: PRESERVED",
  "CREDIT UTILIZATION: 12%",
  "PORTFOLIO SYNC: COMPLETE",
];
// Keep DOM bounded: at most TW_MAX_COMPLETED completed lines + 1 in-progress.
// Once the feed exceeds this, the reel trims the oldest entry after each scroll.
const TW_MAX_COMPLETED = 7;

function TypewriterCard() {
  const [completed, setCompleted] = useState<string[]>([]);
  const [msgIdx, setMsgIdx] = useState(0);
  const [charIdx, setCharIdx] = useState(0);
  const [feedVersion, setFeedVersion] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const msg = TW_MESSAGES[msgIdx];
    if (charIdx < msg.length) {
      const t = setTimeout(() => setCharIdx((c) => c + 1), 30);
      return () => clearTimeout(t);
    } else {
      const t = setTimeout(() => {
        setCompleted((prev) => [...prev, msg]);
        setFeedVersion((v) => v + 1);
        setMsgIdx((m) => (m + 1) % TW_MESSAGES.length);
        setCharIdx(0);
      }, 1000);
      return () => clearTimeout(t);
    }
  }, [charIdx, msgIdx]);

  // Reel scroll: each completion animates the feed up to its new bottom-anchored
  // position (targetY = containerH - feedH). Once the feed reaches TW_MAX_COMPLETED
  // entries, onComplete trims the oldest entry and resets y by +rowH so the bottom
  // anchor is maintained. y oscillates between two bounded values — never accumulates.
  useEffect(() => {
    if (!feedRef.current || !containerRef.current) return;
    const feedEl = feedRef.current;
    const containerEl = containerRef.current;
    const targetY = containerEl.clientHeight - feedEl.scrollHeight;
    if (feedVersion === 0) {
      gsap.set(feedEl, { y: targetY });
      return;
    }
    gsap.to(feedEl, {
      y: targetY,
      duration: 0.45,
      ease: "power2.inOut",
      overwrite: true,
      onComplete: () => {
        const lines = feedEl.querySelectorAll("p");
        if (lines.length <= TW_MAX_COMPLETED + 1) return;
        // Measure the exact height of the row being removed (including its
        // trailing gap from space-y-1.5) so the y-correction is pixel-perfect.
        // Averaging scrollHeight / lineCount undershoots by gap/N each trim cycle,
        // causing the accumulated shift visible during looping.
        const firstLine = lines[0];
        const rowH = firstLine
          ? firstLine.getBoundingClientRect().height + 6
          : feedEl.scrollHeight / lines.length;
        // flushSync forces React to commit the trim synchronously so the DOM
        // node is removed before gsap.set fires. Without this, React's scheduler
        // (MessageChannel macrotask) lets the browser paint between the two
        // mutations, producing a one-frame flicker.
        flushSync(() => setCompleted((prev) => prev.slice(1)));
        gsap.set(feedEl, { y: targetY + rowH });
      },
    });
  }, [feedVersion]);

  return (
    <div className="bg-midnight border border-ash rounded-[4px] p-4 h-full overflow-hidden flex flex-col">
      {/* Opaque header so scrolling lines don't bleed behind the label */}
      <div className="relative z-10 bg-midnight flex items-center gap-2 mb-3 shrink-0">
        <div className="w-1.5 h-1.5 rounded-full bg-red-500/75 animate-pulse" />
        <span className="font-inter text-stone text-xs uppercase tracking-[0.2em]">
          Live Feed
        </span>
      </div>
      {/* Container sized to remaining height — clips the feed at both edges */}
      <div ref={containerRef} className="flex-1 overflow-hidden">
        <div ref={feedRef} className="space-y-1.5">
          {completed.map((line, i) => (
            <p
              key={`feed_item_${i + 1}`}
              className="font-inter text-stone/40 text-[10px] leading-relaxed whitespace-nowrap overflow-hidden"
            >
              {line}
            </p>
          ))}
          <p className="font-inter text-ivory text-[10px] leading-relaxed whitespace-nowrap overflow-hidden">
            {TW_MESSAGES[msgIdx].slice(0, charIdx)}
            <span className="inline-block w-1.5 h-3 bg-stone/80 ml-0.5 align-middle animate-pulse" />
          </p>
        </div>
      </div>
    </div>
  );
}

/* ─── Card 3: Cashback Feed ─────────────────────────────────────────────── */
function CashbackCard() {
  const PURCHASES = [
    { merchant: "Whole Foods Market", spend: "$218.73", back: "$4.37" },
    { merchant: "Delta Airlines", spend: "$1,847.22", back: "$36.94" },
    { merchant: "Per Se, New York", spend: "$523.18", back: "$10.46" },
    { merchant: "Equinox", spend: "$254.33", back: "$5.09" },
    { merchant: "Hermès", spend: "$4,572.75", back: "$91.46" },
  ];

  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<"purchase" | "reward" | "credit">(
    "purchase",
  );
  // 0 = initial ($960.40), 1–5 = after each reward (indexes into TICKER_TOTALS)
  const [totalIdx, setTotalIdx] = useState(0);
  const txCardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t1 = setTimeout(() => setPhase("reward"), 900);
    const t2 = setTimeout(() => {
      setPhase("credit");
      setTotalIdx(idx + 1); // advance to post-reward total
    }, 1800);
    // Close the cashback tag first, then switch entry after the 500ms transition finishes
    const t3 = setTimeout(() => setPhase("purchase"), 2800);
    const t4 = setTimeout(() => {
      const el = txCardRef.current;
      if (!el) return;
      // Slide current transaction up and out like a dismissed notification
      gsap.to(el, {
        y: -12,
        opacity: 0,
        duration: 0.22,
        ease: "power2.in",
        overwrite: "auto",
        onComplete: () => {
          const nextIdx = (idx + 1) % PURCHASES.length;
          setIdx(nextIdx);
          if (nextIdx === 0) setTotalIdx(0);
          // New transaction slides up into position from below
          gsap.fromTo(
            el,
            { y: 14, opacity: 0 },
            {
              y: 0,
              opacity: 1,
              duration: 0.28,
              ease: "power2.out",
              overwrite: "auto",
            },
          );
        },
      });
    }, 3300);
    return () => [t1, t2, t3, t4].forEach(clearTimeout);
  }, [idx]);

  const purchase = PURCHASES[idx];

  return (
    <div className="h-full flex flex-col justify-between">
      <div className="pb-8">
        {/* <div className="flex items-center gap-2 mb-3">
          <div className="w-1.5 h-1.5 rounded-full bg-stone animate-pulse" />
          <span className="font-inter text-stone text-xs uppercase tracking-[0.2em]">
            Live Transaction
          </span>
        </div> */}
        <div
          ref={txCardRef}
          className="border border-ash rounded-[4px] px-4 py-3"
          style={{ background: "rgba(18,18,18,1)" }}
        >
          <div className="flex justify-between items-center">
            <span className="font-inter text-stone text-xs">
              {purchase.merchant}
            </span>
            <span className="font-inter text-stone text-xs">
              {purchase.spend}
            </span>
          </div>
          <div
            className="overflow-hidden transition-all duration-500"
            style={{
              maxHeight: phase !== "purchase" ? "40px" : "0px",
              opacity: phase !== "purchase" ? 1 : 0,
            }}
          >
            <div className="flex justify-between items-center mt-2 pt-2 border-t border-ash/50">
              <span className="font-inter text-ivory text-[10px] uppercase tracking-widest">
                Cashback earned
              </span>
              <span className="font-inter text-ivory text-[10px]">
                + {purchase.back}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* flex-wrap + ml-auto: when the bar has room, label and value sit on
          one baseline-aligned row with the value right-aligned; when it
          doesn't, the value wraps to a new row and ml-auto keeps it pinned
          to the right edge. Responds to the bar's actual width, not the
          viewport. */}
      <div
        className="border border-ash rounded-[4px] px-4 pt-2.5 pb-5 flex flex-wrap items-baseline gap-x-4 gap-y-1"
        style={{ background: "rgba(18,18,18,1)" }}
      >
        <span className="font-inter text-ivory text-xs uppercase tracking-widest">
          Total Earned
        </span>
        <div className="ml-auto">
          <DigitTicker totalIndex={totalIdx} />
        </div>
      </div>
    </div>
  );
}

/* ─── Features Section ──────────────────────────────────────────────────── */
const CARDS = [
  {
    id: "shuffler",
    number: "01",
    title: "Quantitative Credit",
    description:
      "Quantitative underwriting resulting in a dynamic limit that moves with your portfolio at a structurally lower APR than unsecured cards.",
    component: <ShufflerCard />,
  },
  {
    id: "typewriter",
    number: "02",
    title: "Portfolio Loan Liquidity",
    description:
      "Every swipe draws against your connected portfolio. Not a single share sold. No capital gains event. No missed upside.",
    component: <TypewriterCard />,
  },
  {
    id: "scheduler",
    number: "03",
    title: "Credit Card Cashback",
    description:
      "Accepted everywhere. No draw process. No transfers. No waiting. Up to 2% cashback on every purchase.",
    component: <CashbackCard />,
  },
];

export default function Features() {
  const sectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let ctx: gsap.Context | null = null;
    const marker = debugMark(sectionRef.current, "Features", TRIGGER_PCT);

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      marker?.trigger();
      observer.disconnect();
      ctx = gsap.context(() => {
        gsap.fromTo(
          ".feature-card",
          { opacity: 0, y: 48 },
          {
            opacity: 1,
            y: 0,
            duration: 0.9,
            ease: "power3.out",
            stagger: 0.15,
          },
        );
      }, sectionRef);
    }, animationFrameAt(TRIGGER_PCT));

    if (sectionRef.current) observer.observe(sectionRef.current);

    return () => {
      observer.disconnect();
      ctx?.revert();
      marker?.cleanup();
    };
  }, []);

  return (
    <section ref={sectionRef} className="relative py-20 md:py-32 px-8 md:px-16">
      <div className="max-w-6xl mx-auto">
        {/* Header */}
        <div className="mb-16 flex items-end justify-between">
          <div>
            <SectionLabel text="The Standard" />
            {/* Crawler-only h2 prelude — visually hidden, anchors the section
                on the exact-match keyphrase without altering the typography. */}
            <h2 className="sr-only">Portfolio-Backed Credit Card Features</h2>
            <h2
              className="font-playfair text-ivory font-normal"
              style={{ fontSize: "clamp(36px, 5vw, 64px)" }}
            >
              <span className="whitespace-nowrap">Credit Backed</span>
              <br className="md:hidden" /> by Your Portfolio.
            </h2>
          </div>
          {/* <p className="hidden md:block font-inter text-stone/50 text-xs uppercase tracking-widest">
            3 core differentiators
          </p> */}
        </div>

        {/* Cards grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {CARDS.map((card) => (
            <div
              key={card.id}
              className="feature-card opacity-0 bg-charcoal border border-ash rounded-[4px] p-6 flex flex-col gap-5 hover:border-smoke transition-colors duration-300"
            >
              {/* Card number + rule */}
              <div className="flex items-center gap-3">
                <span className="font-inter text-stone text-xs uppercase tracking-[0.28em]">
                  {card.number}
                </span>
                <div className="h-px flex-1 bg-ash" />
              </div>

              {/* Interactive component */}
              <div className="h-56">{card.component}</div>

              {/* Text */}
              <div className="border-t border-ash pt-5">
                <h3 className="font-playfair text-ivory text-xl mb-2 font-normal">
                  {card.title}
                </h3>
                <p className="font-inter text-stone text-sm leading-relaxed">
                  {card.description}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
