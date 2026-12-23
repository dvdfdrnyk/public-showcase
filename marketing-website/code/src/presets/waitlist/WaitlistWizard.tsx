import { useEffect, useRef } from "react";
import { gsap } from "gsap";
import { useWaitlist } from "./WaitlistContext";
import { waitlistSchema, validateStep } from "./schema";
import { FieldRenderer } from "./fields/FieldRenderer";

interface WaitlistWizardProps {
  // Called after a successful submit's check animation has played, so the
  // Modal can run its exit transition. Keeps success-moment orchestration
  // here while close logic lives on the Modal.
  onDone?: () => void;
}

export function WaitlistWizard({ onDone }: Readonly<WaitlistWizardProps>) {
  const {
    step,
    totalSteps,
    next,
    prev,
    data,
    setField,
    errors,
    setErrors,
    status,
    setStatus,
    submitDetails,
    submitContactUpdate,
    errorMessage,
    setErrorMessage,
    initialBaseline,
    ctaSource,
  } = useWaitlist();

  const current = waitlistSchema[step];
  const isFirst = step === 0;
  const isLast = step === totalSteps - 1;
  const submitting = status === "submitting";
  const succeeded = status === "success";
  // Contact tab drifts from the saved values when either field leaves the baseline.
  // Drives the primary-button label (Save changes vs. Next) and whether
  // Next fires a network call before advancing.
  const contactChanged =
    !!initialBaseline &&
    (data.name !== initialBaseline.name ||
      data.email !== initialBaseline.email);

  // Step swap: two things happen in parallel on step change —
  //   1. The step content (`stepRef`) cross-fades opacity 0 → 1 over 500ms.
  //   2. The content block (`stepContentRef`) transitions height via plain
  //      CSS `transition: height 0.5s`; a ResizeObserver on `stepRef` writes
  //      the new natural height onto `stepContentRef` so the browser eases
  //      between sizes.
  //
  // Because the growth is on the content block — not the Modal Container —
  // the footer (a sibling of `stepContentRef`) stays planted at the bottom
  // of the container throughout the animation. The container just flows
  // naturally around its children.
  const stepContentRef = useRef<HTMLDivElement>(null);
  const stepRef = useRef<HTMLDivElement>(null);
  const firstHeightMeasureRef = useRef(true);

  useEffect(() => {
    const el = stepRef.current;
    if (!el) return;
    gsap.fromTo(
      el,
      { opacity: 0 },
      { opacity: 1, duration: 0.5, ease: "power2.out" },
    );
  }, [step]);

  useEffect(() => {
    const content = stepContentRef.current;
    const measure = stepRef.current;
    if (!content || !measure) return;

    const applyHeight = () => {
      const h = measure.offsetHeight;
      if (firstHeightMeasureRef.current) {
        const prev = content.style.transition;
        content.style.transition = "none";
        content.style.height = `${h}px`;
        // Force the style to apply before re-enabling transition
        void content.offsetHeight;
        content.style.transition = prev;
        firstHeightMeasureRef.current = false;
      } else {
        content.style.height = `${h}px`;
      }
    };

    applyHeight();
    const ro = new ResizeObserver(applyHeight);
    ro.observe(measure);
    return () => ro.disconnect();
  }, []);

  // ── Submit-button icon refs (spinner / check / X) ───────────────────────
  const btnTextRef = useRef<HTMLSpanElement>(null);
  const btnIconRef = useRef<HTMLSpanElement>(null);
  const btnSpinnerRef = useRef<SVGSVGElement>(null);
  const btnCheckRef = useRef<SVGPathElement>(null);
  const btnXLine1Ref = useRef<SVGLineElement>(null);
  const btnXLine2Ref = useRef<SVGLineElement>(null);

  // Icon + state animations for submit button
  useEffect(() => {
    if (!isLast) return;

    if (status === "submitting") {
      gsap.to(btnIconRef.current, {
        opacity: 1,
        duration: 0.25,
        ease: "power2.out",
      });
      gsap.set(btnSpinnerRef.current, { opacity: 1 });
      gsap.set(
        [btnCheckRef.current, btnXLine1Ref.current, btnXLine2Ref.current],
        { opacity: 0 },
      );
      return;
    }

    if (status === "error") {
      gsap.to(btnSpinnerRef.current, {
        opacity: 0,
        duration: 0.2,
        onComplete() {
          const l1 = btnXLine1Ref.current;
          const l2 = btnXLine2Ref.current;
          if (!l1 || !l2) return;
          const len1 = l1.getTotalLength();
          const len2 = l2.getTotalLength();
          gsap.set(l1, {
            opacity: 1,
            strokeDasharray: len1,
            strokeDashoffset: len1,
          });
          gsap.set(l2, {
            opacity: 1,
            strokeDasharray: len2,
            strokeDashoffset: len2,
          });
          gsap.to(l1, {
            strokeDashoffset: 0,
            duration: 0.28,
            ease: "power2.out",
          });
          gsap.to(l2, {
            strokeDashoffset: 0,
            duration: 0.28,
            delay: 0.28,
            ease: "power2.out",
          });
        },
      });
      return;
    }

    if (status === "success") {
      gsap.to(btnSpinnerRef.current, {
        opacity: 0,
        duration: 0.2,
        onComplete() {
          const path = btnCheckRef.current;
          if (!path) return;
          const len = path.getTotalLength();
          gsap.set(path, {
            opacity: 1,
            strokeDasharray: len,
            strokeDashoffset: len,
          });
          gsap.to(path, {
            strokeDashoffset: 0,
            duration: 0.45,
            ease: "power2.out",
            onComplete: () => {
              // Linger on the checkmark then let the modal close
              window.setTimeout(() => {
                onDone?.();
              }, 650);
            },
          });
        },
      });
      return;
    }

    // idle — reset icon slot
    gsap.set(btnIconRef.current, { opacity: 0 });
    gsap.set(btnSpinnerRef.current, { opacity: 1 });
    gsap.set(
      [btnCheckRef.current, btnXLine1Ref.current, btnXLine2Ref.current],
      { opacity: 0 },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, isLast]);

  async function handleNext() {
    const stepErrors = validateStep(current, data);
    if (Object.keys(stepErrors).length > 0) {
      setErrors(stepErrors);
      return;
    }
    setErrors({});

    // Contact tab with changes — push them before advancing. Clean fields
    // skip the network hop entirely (no server round-trip, no error surface).
    if (isFirst && contactChanged && initialBaseline && ctaSource) {
      setStatus("submitting");
      setErrorMessage(null);
      const res = await submitContactUpdate({
        oldEmail: initialBaseline.email,
        name: data.name.trim(),
        email: data.email.trim(),
        cta_source: ctaSource,
      });
      if (!res.ok) {
        setStatus("error");
        setErrorMessage(res.error);
        return;
      }
      setStatus("idle");
    }

    next();
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || succeeded) return;
    // Enter pressed inside a text input fires the form's onSubmit on every
    // step. Without this guard, Enter on step 0 would skip past the intended
    // review and try to submit the details payload immediately.
    if (!isLast) {
      void handleNext();
      return;
    }
    const stepErrors = validateStep(current, data);
    if (Object.keys(stepErrors).length > 0) {
      setErrors(stepErrors);
      return;
    }
    setErrors({});
    void submitDetails();
  }

  const submitLabel = submitting
    ? "Submitting"
    : succeeded
      ? "Submitted"
      : status === "error"
        ? "Try Again"
        : "Submit";

  return (
    <form onSubmit={handleSubmit} className="flex flex-col" noValidate>
      {/* Modal Content — the growth surface. CSS `transition: height 0.5s`
          runs here, driven by a ResizeObserver watching the natural-height
          child below. The modal container flows naturally around this, so
          the footer (its sibling) rides along without being animated itself. */}
      <div
        ref={stepContentRef}
        className="overflow-hidden"
        style={{ transition: "height 0.5s ease-in-out" }}
      >
        <div
          ref={stepRef}
          className="flex flex-col gap-6 px-6 md:px-10 pt-12 md:pt-14 pb-6"
        >
          {/* Progress indicator — hidden while the user-facing flow is one step.
            Kept in source for reuse if the wizard grows back to multiple steps.
        <div className="flex items-center gap-3 pr-4">
          <span className="font-inter text-stone text-[10px] uppercase tracking-[0.28em] whitespace-nowrap">
            Step {step + 1} of {totalSteps}
          </span>
          <div className="flex-1 h-px bg-ash relative overflow-hidden">
            <div
              className="absolute inset-y-0 left-0 bg-ivory transition-[width] duration-500 ease-out"
              style={{ width: `${((step + 1) / totalSteps) * 100}%` }}
            />
          </div>
        </div>
        */}

          {/* Step header + fields */}
          <header className="flex flex-col gap-2">
            <h2
              id="waitlist-modal-title"
              className="font-playfair italic text-ivory font-normal leading-tight"
              style={{ fontSize: "clamp(26px, 3.4vw, 40px)" }}
            >
              {current.title}
            </h2>
            {current.subtitle && (
              <p className="font-inter text-ivory/80 text-[11px] uppercase tracking-[0.22em]">
                {current.subtitle}
              </p>
            )}
          </header>

          <div
            className={
              current.fieldsLayout === "row"
                ? "flex flex-col gap-5 md:flex-row md:gap-4"
                : "flex flex-col gap-5"
            }
          >
            {current.fields.map((field, i) => (
              <div
                key={field.name}
                className={
                  current.fieldsLayout === "row" ? "flex-1" : undefined
                }
              >
                <FieldRenderer
                  field={field}
                  value={data[field.name] ?? ""}
                  onChange={(v) => setField(field.name, v)}
                  error={errors[field.name]}
                  disabled={submitting || succeeded}
                  autoFocus={i === 0}
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Footer — permanent. Outside the transitioning content block so it
          doesn't fade or resize; it simply rides along as the content block
          grows or shrinks above it. */}
      <footer className="px-6 md:px-10 py-5 border-t border-ash/60 flex flex-col gap-3">
        <div className="grid grid-cols-3 items-center gap-2">
          <div className="flex justify-start">
            {!isFirst && (
              <button
                type="button"
                onClick={prev}
                disabled={submitting || succeeded}
                className="font-inter text-stone hover:text-ivory text-[11px] uppercase tracking-[0.22em] transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Edit My Info
              </button>
            )}
          </div>

          <div className="col-span-2">
            {isLast ? (
              <button
                type="submit"
                disabled={submitting || succeeded}
                className="btn-primary w-full"
                style={{
                  padding: "14px 20px",
                  display: "grid",
                  gridTemplateColumns: "24px 1fr 24px",
                  columnGap: "10px",
                  alignItems: "center",
                  justifyItems: "center",
                }}
              >
                {/* Icon slot — spinner / check / X */}
                <span
                  ref={btnIconRef}
                  style={{
                    width: 20,
                    height: 20,
                    position: "relative",
                    opacity: 0,
                  }}
                >
                  <svg
                    ref={btnSpinnerRef}
                    viewBox="0 0 20 20"
                    fill="none"
                    className="absolute inset-0 w-5 h-5 animate-spin"
                  >
                    <circle
                      cx="10"
                      cy="10"
                      r="7"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeDasharray="33 11"
                      strokeLinecap="round"
                    />
                  </svg>

                  <svg
                    viewBox="0 0 20 20"
                    fill="none"
                    className="absolute inset-0 w-5 h-5"
                  >
                    <path
                      ref={btnCheckRef}
                      d="M 3 10 L 7.5 14.5 L 17 5"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ opacity: 0 }}
                    />
                  </svg>

                  <svg
                    viewBox="0 0 20 20"
                    fill="none"
                    className="absolute inset-0 w-5 h-5"
                  >
                    <line
                      ref={btnXLine1Ref}
                      x1="4"
                      y1="4"
                      x2="16"
                      y2="16"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      style={{ opacity: 0 }}
                    />
                    <line
                      ref={btnXLine2Ref}
                      x1="16"
                      y1="4"
                      x2="4"
                      y2="16"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      style={{ opacity: 0 }}
                    />
                  </svg>
                </span>

                <span ref={btnTextRef} style={{ whiteSpace: "nowrap" }}>
                  {submitLabel}
                </span>

                {/* Mirror column — keeps label optically centered */}
                <span aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                // preventDefault is mandatory even though type="button". When
                // handleNext advances step to the last step, React flushes
                // the state update inside the same click tick — the button's
                // type attribute becomes "submit" before the browser reaches
                // the click's default-action phase. Without this, the browser
                // then fires form submission on what is now a submit button,
                // and `handleSubmit` runs with the post-step closure (isLast
                // = true), which submits an empty details payload.
                onClick={(e) => {
                  e.preventDefault();
                  void handleNext();
                }}
                disabled={submitting}
                className="btn-primary w-full"
                style={{
                  padding: "14px 20px",
                  display: "grid",
                  gridTemplateColumns: "24px 1fr 24px",
                  columnGap: "10px",
                  alignItems: "center",
                  justifyItems: "center",
                }}
              >
                <span aria-hidden="true" />
                <span style={{ whiteSpace: "nowrap" }}>
                  {contactChanged
                    ? submitting
                      ? "Saving Changes…"
                      : "Save Changes"
                    : "Next →"}
                </span>
                <span aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        {errorMessage && !succeeded && (
          <p
            role="alert"
            className="font-inter text-error text-[11px] text-center"
          >
            {errorMessage}
          </p>
        )}
      </footer>
    </form>
  );
}
