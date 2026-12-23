/* ─── Q&A Section ──────────────────────────────────────────────────────────
 * Accordion format. Click to expand/collapse. Chevron indicates state.
 * Edit QA_ENTRIES to change questions and answers — layout auto-generates.
 * ─────────────────────────────────────────────────────────────────────────── */
import { useEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import SectionLabel from "../../components/SectionLabel";
import { animationFrameAt, debugMark } from "../../utils/animationFrame";

const TRIGGER_PCT = 48;

const QA_ENTRIES: { question: string; answer: string }[] = [
  {
    question: "How does a portfolio-backed credit card determine my credit line?",
    answer:
      "As an investment-backed credit card, your limit is set by the risk profile of your investment portfolio, not your FICO score. We assess the composition and volatility of your holdings to arrive at a credit line that reflects what your portfolio is actually worth. As your portfolio grows, your limit grows with it.",
  },
  {
    question: "Do I need a good credit score to qualify?",
    answer:
      "No. The Standard Card is underwritten with your investment portfolio, not your credit history. FICO is not a qualifying criterion. If you hold at least $25,000 in an investment portfolio, that is the signal that matters.",
  },
  {
    question: "What happens to my investments when I use the card?",
    answer:
      "Nothing changes. Your portfolio stays exactly where it is. You continue to own your positions, collect dividends, and participate in market movements as normal. The card is collateralised with your portfolio; your holdings are never sold, transferred, or locked.",
  },
  {
    question:
      "How is this different from borrowing against my portfolio at a bank?",
    answer:
      "Securities-backed lines of credit (SBLOCs) require you to draw funds, move them to a bank account, and spend from there. The process takes days and often requires $100K+ minimums. The Standard Card is a credit card. You swipe it anywhere credit cards are accepted and the transaction settles immediately. No draw requests, no wire transfers, no waiting. The credit is portfolio-backed; the experience is just a card.",
  },
  {
    question: "What if my portfolio loses value?",
    answer:
      "Your credit limit moves with your portfolio, in both directions. If your holdings decline materially, your limit may adjust downward. You will always be notified of any change and the reason for it. This is the tradeoff for credit that actually reflects your wealth: it is a live signal, not a one-time snapshot.",
  },
];

function ChevronIcon({ open }: Readonly<{ open: boolean }>) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 transition-transform duration-300 ease-out"
      style={{ transform: open ? "rotate(180deg)" : "rotate(0deg)" }}
    >
      <path
        d="M5 7.5L10 12.5L15 7.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function QAItem({
  question,
  answer,
  isOpen,
  onToggle,
}: Readonly<{
  question: string;
  answer: string;
  isOpen: boolean;
  onToggle: () => void;
}>) {
  const answerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const el = answerRef.current;
    const content = contentRef.current;
    if (!el || !content) return;

    if (isOpen) {
      const h = content.offsetHeight;
      gsap.fromTo(
        el,
        { height: 0, opacity: 0 },
        { height: h, opacity: 1, duration: 0.35, ease: "power2.out" },
      );
    } else {
      gsap.to(el, { height: 0, opacity: 0, duration: 0.25, ease: "power2.in" });
    }
  }, [isOpen]);

  return (
    <div className="qa-item opacity-0 border-b border-ash/40 first:border-t">
      <button
        onClick={onToggle}
        className="w-full flex items-center justify-between gap-6 py-8 text-left group"
      >
        <span
          className="font-playfair font-normal leading-snug text-sm md:text-xl lg:text-3xl transition-colors duration-300"
          style={{ color: isOpen ? "#6b6b6b" : "#efece7" }}
        >
          {question}
        </span>
        <span
          className="transition-colors duration-300"
          style={{ color: isOpen ? "#6b6b6b" : "#efece7" }}
        >
          <ChevronIcon open={isOpen} />
        </span>
      </button>

      <div
        ref={answerRef}
        style={{ height: 0, overflow: "hidden", opacity: 0 }}
      >
        <p
          ref={contentRef}
          className="font-inter text-ivory text-sm md:text-lg leading-relaxed pb-8"
        >
          {answer}
        </p>
      </div>
    </div>
  );
}

export default function QA() {
  const sectionRef = useRef<HTMLDivElement>(null);
  const [openSet, setOpenSet] = useState<Set<number>>(new Set());

  useEffect(() => {
    let ctx: gsap.Context | null = null;
    const marker = debugMark(sectionRef.current, "QA", TRIGGER_PCT);

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      marker?.trigger();
      observer.disconnect();
      ctx = gsap.context(() => {
        gsap.fromTo(
          ".qa-item",
          { opacity: 0, y: 40 },
          {
            opacity: 1,
            y: 0,
            duration: 0.8,
            ease: "power3.out",
            stagger: 0.12,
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

  function handleToggle(index: number) {
    setOpenSet((prev) => {
      const next = new Set(prev);
      next.has(index) ? next.delete(index) : next.add(index);
      return next;
    });
  }

  return (
    <section
      ref={sectionRef}
      data-section="qa"
      className="px-8 md:px-16 pt-40 pb-32"
    >
      <div className="max-w-4xl lg:max-w-6xl mx-auto">
        {/* Section label */}
        <SectionLabel text="Questions" />

        {/* Accordion rows */}
        <div>
          {QA_ENTRIES.map(({ question, answer }, i) => (
            <QAItem
              key={question}
              question={question}
              answer={answer}
              isOpen={openSet.has(i)}
              onToggle={() => handleToggle(i)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
