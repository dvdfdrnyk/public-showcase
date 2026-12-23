import { useEffect, useRef } from "react";
import { gsap } from "gsap";
import SectionLabel from "../../components/SectionLabel";
import { SplitText } from "gsap/SplitText";
import { animationFrameAt, debugMark } from "../../utils/animationFrame";

const TRIGGER_PCT = 52; // % from viewport top where IO fires (lower = fires deeper into view)

export default function Philosophy() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const firstStmtRef = useRef<HTMLParagraphElement>(null);
  const dramaRef = useRef<HTMLParagraphElement>(null);
  const copyRef = useRef<HTMLParagraphElement>(null);
  const statsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Set initial opacity on elements that don't carry an opacity-0 Tailwind class,
    // so they aren't briefly visible at natural opacity before the IO fires
    const initCtx = gsap.context(() => {
      gsap.set([firstStmtRef.current, dramaRef.current, copyRef.current], {
        opacity: 0,
      });
    }, sectionRef);

    let animCtx: gsap.Context | null = null;
    const marker = debugMark(sectionRef.current, "Philosophy", TRIGGER_PCT);

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      marker?.trigger();
      observer.disconnect();

      animCtx = gsap.context(() => {
        // First statement — word-by-word reveal
        // Restore wrapper opacity before splitting — initCtx hid the parent,
        // but CSS opacity is multiplicative so children at opacity:1 inside a
        // opacity:0 parent are still invisible.
        if (firstStmtRef.current) {
          gsap.set(firstStmtRef.current, { opacity: 1 });
          const split = new SplitText(firstStmtRef.current, { type: "words" });
          gsap.fromTo(
            split.words,
            { opacity: 0, y: 24 },
            {
              opacity: 1,
              y: 0,
              duration: 0.55,
              ease: "power3.out",
              stagger: 0.05,
            },
          );
        }

        // Drama — line-by-line, cascades after first statement
        if (dramaRef.current) {
          gsap.set(dramaRef.current, { opacity: 1 });
          const split = new SplitText(dramaRef.current, { type: "lines" });
          gsap.fromTo(
            split.lines,
            { opacity: 0, y: 70 },
            {
              opacity: 1,
              y: 0,
              duration: 1.1,
              ease: "power3.out",
              stagger: 0.18,
              delay: 0.35,
            },
          );
        }

        // Supporting copy
        if (copyRef.current) {
          gsap.fromTo(
            copyRef.current,
            { opacity: 0, y: 24 },
            {
              opacity: 1,
              y: 0,
              duration: 0.7,
              ease: "power3.out",
              delay: 0.55,
            },
          );
        }

        // Stats
        gsap.fromTo(
          ".philosophy-stat",
          { opacity: 0, y: 24 },
          {
            opacity: 1,
            y: 0,
            duration: 0.7,
            ease: "power3.out",
            stagger: 0.1,
            delay: 0.75,
          },
        );
      }, sectionRef);
    }, animationFrameAt(TRIGGER_PCT));

    if (sectionRef.current) observer.observe(sectionRef.current);

    return () => {
      observer.disconnect();
      animCtx?.revert();
      initCtx.revert();
      marker?.cleanup();
    };
  }, []);

  return (
    <section ref={sectionRef} className="relative py-24 md:py-40 px-8 md:px-16">
      {/* Subtle texture — fades in from transparent at the top so the section
          boundary doesn't create a visible line against the incoming bg color */}
      <div
        className="absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 50% 0%, rgba(163,156,143,0.2) 0%, transparent 70%)",
          WebkitMaskImage:
            "linear-gradient(to bottom, transparent 0%, black 30%)",
          maskImage: "linear-gradient(to bottom, transparent 0%, black 30%)",
        }}
      />

      <div className="relative max-w-5xl mx-auto">
        {/* Section label */}
        <SectionLabel text="Our Philosophy" />

        {/* First statement */}
        <p
          ref={firstStmtRef}
          className="font-playfair text-stone font-normal leading-relaxed mb-7 sm:mb-14"
          style={{ fontSize: "clamp(22px, 3vw, 34px)" }}
        >
          Most credit cards focus on your credit history.
        </p>

        {/* Drama contrast */}
        <p
          ref={dramaRef}
          className="font-playfair italic text-ivory font-normal leading-[0.93]"
          style={{ fontSize: "clamp(30px, 6vw, 88px)" }}
        >
          We focus on
          <br />
          {"your\u00A0portfolio."}
        </p>

        {/* Supporting copy */}
        <p
          ref={copyRef}
          className="font-inter text-stone text-base leading-relaxed mt-5 sm:mt-8 max-w-lg"
        >
          Your portfolio speaks for itself. $80,000 in diversified equities is a
          more honest financial signal than a three-digit score built on credit
          history. We built The Standard Card on that premise.
        </p>

        {/* Stat row */}
        <div
          ref={statsRef}
          className="mt-4 sm:mt-8 pt-4 sm:pt-8 border-t border-ash grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-8"
        >
          {[
            { value: "$20T+", label: "In U.S. brokerage accounts" },
            { value: "$0", label: "Capital gains on your swipe" },
            { value: "<100ms", label: "Credit decisioning" },
          ].map((stat) => (
            <div key={stat.label} className="philosophy-stat opacity-0">
              <p
                className="font-playfair text-ivory font-normal mb-2"
                style={{ fontSize: "clamp(22px, 2.8vw, 36px)" }}
              >
                {stat.value}
              </p>
              <p className="font-inter text-stone text-xs uppercase tracking-[0.2em]">
                {stat.label}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
