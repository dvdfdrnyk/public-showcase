import { useEffect, useRef } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Hero from "./sections/Hero";
import Features from "./sections/Features";
import Philosophy from "./sections/Philosophy";
import Protocol from "./sections/Protocol";
import QA from "./sections/QA";
import WaitlistClosingSection from "./WaitlistClosingSection";
import { WaitlistProvider, WaitlistModal } from "./waitlist";
// Dev panel disabled: closes the manipulation
// surface so the waitlist flow can only be exercised through its real UX path.
// Re-enable by restoring the import above and the <WaitlistDevPanel /> render
// below (and reviving the devInlineStatus plumbing in WaitlistContext +
// WaitlistRequestForm). File kept at ./waitlist/WaitlistDevPanel.tsx.
// import { WaitlistDevPanel } from "./waitlist";

/* ─── Background color map ──────────────────────────────────────────────────
 * Single source of truth for all scroll-driven background transitions.
 * bgRef (the fixed full-screen backdrop) is driven by a single onUpdate
 * callback that computes the exact color from scroll position.
 *
 * Using two separate fromTo scrubs on the same element causes a conflict:
 * both apply their `from` state at scroll=0, and the last one created wins
 * — corrupting the initial midnight color. A single computation avoids this.
 *
 *  Hero / Features      #121212  midnight  (initial / default)
 *  Philosophy entering  #121212 → #232323  (scrubbed: "top bottom" → "top top")
 *  Protocol (3.3 screens) #232323 → #121212 (scrubbed: "top top" → "bottom top")
 *  QA / Waitlist        #121212  midnight  (no further transition needed)
 * ─────────────────────────────────────────────────────────────────────────── */

export default function TheFinal() {
  const bgRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const container = containerRef.current;
    const bg = bgRef.current;
    if (!container || !bg) return;

    const midnightToCharcoal = gsap.utils.interpolate("#121212", "#232323");
    const charcoalToMidnight = gsap.utils.interpolate("#232323", "#121212");

    // Section scroll positions — cached here and recomputed on every
    // ScrollTrigger.refresh() so GSAP pin spacers are always accounted for.
    let philStart = 0,
      philEnd = 0,
      protStart = 0,
      protEnd = 0;

    function computePositions() {
      const vh = window.innerHeight;
      const philEl = container!.querySelector('[data-section="philosophy"]');
      const protEl = container!.querySelector('[data-section="protocol"]');
      if (!philEl || !protEl) return;

      // Philosophy: "top bottom" → "top top"
      const philTop = philEl.getBoundingClientRect().top + window.scrollY;
      philStart = philTop - vh;
      philEnd = philTop;

      // Protocol: "top top" → "bottom top" (protEl includes GSAP's pin spacer)
      const protTop = protEl.getBoundingClientRect().top + window.scrollY;
      const protH = (protEl as HTMLElement).offsetHeight;
      protStart = protTop;
      protEnd = protTop + protH - vh;
    }

    function applyBg() {
      const y = window.scrollY;
      const b = bg!;
      if (y <= philStart) {
        b.style.backgroundColor = "#121212";
      } else if (y <= philEnd) {
        b.style.backgroundColor = midnightToCharcoal(
          (y - philStart) / (philEnd - philStart),
        );
      } else if (y <= protStart) {
        b.style.backgroundColor = "#232323";
      } else if (y <= protEnd) {
        b.style.backgroundColor = charcoalToMidnight(
          (y - protStart) / (protEnd - protStart),
        );
      } else {
        b.style.backgroundColor = "#121212";
      }
    }

    // Compute once immediately (positions without pin spacer — corrected on first refresh)
    computePositions();
    applyBg();

    const ctx = gsap.context(() => {
      // Single ScrollTrigger spanning the whole page drives applyBg on every
      // scroll frame. onRefresh recomputes positions after GSAP pin spacers settle.
      ScrollTrigger.create({
        trigger: container,
        start: "top top",
        end: "bottom bottom",
        onUpdate: applyBg,
        onRefresh() {
          computePositions();
          applyBg();
        },
      });
    });

    return () => ctx.revert();
  }, []);

  return (
    <>
      {/* Global background — color driven by the tweens above */}
      {/* Intentionally oversized: extends 25vh past top/bottom and 10vw past
          left/right so mobile browser chrome hide/show never exposes the body
          background behind this element (during rubber-band overscroll or
          viewport resize as the address bar disappears). */}
      <div
        ref={bgRef}
        className="fixed -z-10 -top-[100vh] -bottom-[100vh] -left-[10vw] -right-[10vw]"
        style={{ backgroundColor: "#121212" }}
      />
      <div ref={containerRef} className="text-ivory relative overflow-x-hidden">
        <WaitlistProvider>
          <Hero />
          <div data-section="features">
            <Features />
          </div>
          <div data-section="philosophy">
            <Philosophy />
          </div>
          <div data-section="protocol">
            <Protocol />
          </div>
          <div data-section="qa">
            <QA />
          </div>
          <WaitlistClosingSection />
          <WaitlistModal />
          {/* <WaitlistDevPanel /> */}
        </WaitlistProvider>
      </div>
    </>
  );
}
