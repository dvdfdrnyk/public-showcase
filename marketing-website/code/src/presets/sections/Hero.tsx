import { useEffect, useRef, lazy, Suspense, useCallback } from "react";
import { gsap } from "gsap";
import { WaitlistRequestForm } from "../waitlist";

// Chunk download begins immediately on mount so R3F + texture load runs
// in parallel with the text animation, not after it.
const CardScene = lazy(() => import("../../components/CardScene"));

// Triggers the card fade-in. Called by whichever of {handleCardReady, text
// onComplete} fires second, ensuring the card never appears before the text
// but also never waits longer than necessary.
function fadeInCard(el: HTMLDivElement) {
  requestAnimationFrame(() => {
    if (!el.isConnected) return;
    gsap.fromTo(
      el,
      { opacity: 0 },
      { opacity: 1, duration: 1.9, ease: "power2.out" },
    );
  });
}

export default function Hero() {
  const containerRef = useRef<HTMLDivElement>(null);
  const line1Ref = useRef<HTMLDivElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const decorRef = useRef<HTMLDivElement>(null);
  // Coordination flags — no state needed (no re-render on flip).
  const cardReadyRef = useRef(false); // set by handleCardReady
  const textDoneRef = useRef(false); // set by text timeline .call()

  // Triggered by CardMesh once useTexture has resolved and the scene is committed.
  // One requestAnimationFrame defers the GSAP fade until R3F has drawn the card
  // to the canvas — ensures the card is fully painted before it becomes visible.
  // If text is already done, fades immediately. If not, waits for text onComplete.
  const handleCardReady = useCallback(() => {
    cardReadyRef.current = true;
    if (textDoneRef.current && cardRef.current) fadeInCard(cardRef.current);
  }, []);

  // Hero height is set from window.innerHeight (not CSS dvh/svh) because a
  // body min-width of 375px wider than the viewport (e.g. 320px) skews CSS
  // viewport unit calculations.
  //
  // The resize handler updates height only when WIDTH changes — mobile-browser
  // chrome hide/show fires resize with height-only delta, which we intentionally
  // ignore so the section doesn't jump mid-scroll. Real viewport changes (window
  // resize, tablet rotation, exiting the DevTools device toolbar) shift width
  // too, so they correctly re-apply the height. Mirrors the App.tsx
  // ScrollTrigger.refresh handler.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let lastW = window.innerWidth;
    const setHeight = () => {
      el.style.height = `${window.innerHeight}px`;
    };
    setHeight();

    const handleResize = () => {
      if (window.innerWidth === lastW) return;
      lastW = window.innerWidth;
      setHeight();
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Headline (word-by-word) → CTA → [decor + card unlock] sequence.
  //
  // Timeline (t=0 is page load):
  //   t=0.30  words begin sliding up one-by-one (5 words × stagger 0.07 + dur 0.6 = ~0.88s)
  //   t=1.08  last word lands; CTA starts 0.20s before that (~t=0.98, overlap)
  //   t=1.58  CTA done → textDoneRef=true + decor fades in (0.8s)
  //            If card already painted: fadeInCard fires immediately.
  //            If card still loading: handleCardReady fires fadeInCard when ready.
  //   t=2.38  decor fully visible
  useEffect(() => {
    const ctx = gsap.context(() => {
      // Must set parent opacity to 1 before animating word children — CSS opacity is
      // multiplicative, so spans at opacity:1 inside an opacity:0 parent remain invisible.
      // The opacity-0 Tailwind class is overridden here; ctx.revert() restores it.
      if (line1Ref.current) gsap.set(line1Ref.current, { opacity: 1 });
      // Words are pre-split as JSX <span class="word"> in the headline below,
      // avoiding GSAP SplitText's runtime DOM read+write which contributed
      // ~50–120 ms of forced reflow inside the LCP window (C3).
      const words =
        line1Ref.current?.querySelectorAll<HTMLSpanElement>(".word");

      // delay 0.15: silk + headline backdrop now paint in static markup (C5),
      // so the 0.3s wait for backdrop to settle is no longer needed. Small
      // buffer for any final React commit work to land before the first word
      // starts animating.
      // stagger 0.045 + duration 0.35: tighter cadence than the original
      // 0.07/0.6 brings the LCP word ("Standard") visible sooner; tuned by
      // visual review (2026-05-13) to preserve word-by-word readability.
      const tl = gsap.timeline({ delay: 0.15 });

      if (words?.length) {
        tl.fromTo(
          words,
          { opacity: 0, y: 12 },
          {
            opacity: 1,
            y: 0,
            duration: 0.35,
            ease: "power3.out",
            stagger: 0.045,
          },
        );
      }

      tl.fromTo(
        ctaRef.current,
        { opacity: 0, y: 20 },
        { opacity: 1, y: 0, duration: 0.65, ease: "power3.out" },
        "-=0.20",
      )
        // Text sequence complete — unlock card fade (or let handleCardReady do it).
        .call(() => {
          textDoneRef.current = true;
          if (cardReadyRef.current && cardRef.current)
            fadeInCard(cardRef.current);
        })
        // Decor fades in at the same moment, independent of card load time.
        .fromTo(
          decorRef.current,
          { opacity: 0 },
          { opacity: 1, duration: 0.8, ease: "power2.out" },
          "<",
        );
    }, containerRef);

    return () => ctx.revert();
  }, []);

  return (
    <section
      ref={containerRef}
      id="waitlist-hero"
      data-section="hero"
      className="relative w-full overflow-hidden"
      style={{ height: "100svh" }}
    >
      {/* ── Backdrop layers (silk + color blend + vignette) ──────────────────
          Moved to static markup in index.html (C5) so the LCP element
          (silk div) paints when the preload arrives instead of waiting for
          this React component to mount. The static markup is scoped to
          the homepage via the `route-home` class on <html>, kept in sync
          by RouteScopeUpdater in App.tsx. */}

      {/* ── 3D Card ─────────────────────────────────────────────────────────
          Mobile:  full-width strip at the top of the viewport (60vh tall).
          Desktop: absolute right column, 55% wide, full height — unchanged.
          pointer-events-none: canvas never blocks scroll or tap events.
          Mounted immediately so chunk + R3F + texture load in parallel with
          the text animation. Visibility gated by opacity-0 + fadeInCard().  */}
      <div
        ref={cardRef}
        className="absolute top-0 left-0 right-0 h-[68vh] min-[425px]:bottom-0 min-[425px]:h-auto pointer-events-none select-none opacity-0"
        style={{
          WebkitTouchCallout: "none",
          WebkitTapHighlightColor: "transparent",
          // Isolates Canvas layout from parent — Three.js measurement reads
          // (q @ vendor-three.js) no longer force ancestor reflow (C3).
          contain: "layout style",
        }}
      >
        <Suspense fallback={null}>
          <CardScene onReady={handleCardReady} />
        </Suspense>
      </div>

      {/* ── Content ─────────────────────────────────────────────────────────
          Absolute bottom-% so position is relative to the container's height
          (set once in JS from window.innerHeight), not the live viewport.
          CSS bottom:% on absolute children is height-relative — unlike
          padding-bottom:% which is width-relative.                          */}
      <div className="absolute bottom-[10%] min-[425px]:bottom-[8%] left-0 right-0 z-10 w-full">
        {/* Site-width centered container — same as Features, Footer, Protocol */}
        <div className="w-full sm:max-w-7xl sm:mx-auto px-8">
          {/* Left-aligned hero content */}
          <div className="flex flex-col sm:items-start">
            {/* Crawler-only H1 — visually hidden, anchors the page on the
                target keyphrases without altering the typographic hero. */}
            <h1 className="sr-only">
              Portfolio-Backed Credit Card — The Standard Card by 23 STREET
            </h1>
            {/* Hero headline (visual). Demoted from h1 to div so the sr-only
                h1 above is the canonical page heading for crawlers. */}
            <div
              ref={line1Ref}
              role="heading"
              aria-level={2}
              className="font-playfair italic text-ivory font-normal leading-[0.92] mb-10 opacity-0"
              style={{ fontSize: "clamp(34px, 11.5vw, 136px)" }}
            >
              <span className="word inline-block">The</span>{" "}
              <span className="word inline-block">New</span>
              <br />
              <span className="word inline-block">Standard</span>
              <br />
              <span className="word inline-block">of</span>{" "}
              <span className="word inline-block">Credit.</span>
            </div>

            {/* CTA row */}
            <div
              ref={ctaRef}
              className="flex flex-col gap-6 opacity-0 w-full max-w-xl lg:max-w-3xl"
            >
              <WaitlistRequestForm ctaSource="hero" />
              {/* <div className="hidden sm:flex items-center gap-3">
                <span className="font-inter text-stone/70 text-xs uppercase tracking-[0.2em]">
                  Visa Issued
                </span>
                <div className="h-px w-6 bg-stone/30" />
                <span className="font-inter text-stone/70 text-xs uppercase tracking-[0.2em]">
                  Sample Bank, N.A.
                </span>
              </div> */}
            </div>
          </div>
        </div>
      </div>

      {/* Right decorative column — fades in with text sequence (not card load) */}
      <div
        ref={decorRef}
        className="absolute z-10 right-5 top-1/2 -translate-y-1/2 hidden sm:flex flex-col items-center gap-5 opacity-0"
      >
        <div
          className="h-28 w-px bg-stone/40"
          style={{
            WebkitMaskImage:
              "linear-gradient(to bottom, transparent, black, transparent)",
            maskImage:
              "linear-gradient(to bottom, transparent, black, transparent)",
          }}
        />
        <span
          className="font-inter text-stone/50 text-xs uppercase tracking-[0.3em] whitespace-nowrap"
          style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
        >
          Est. 2024 — New York
        </span>
        <div
          className="h-28 w-px bg-stone/40"
          style={{
            WebkitMaskImage:
              "linear-gradient(to bottom, transparent, black, transparent)",
            maskImage:
              "linear-gradient(to bottom, transparent, black, transparent)",
          }}
        />
      </div>

      {/* Scroll hint */}
      <div className="absolute z-10 bottom-8 right-8 flex items-center gap-2 opacity-60">
        <span className="font-inter text-stone text-xs uppercase tracking-widest">
          Scroll
        </span>
        <div className="h-px w-6 bg-stone/40" />
      </div>
    </section>
  );
}
