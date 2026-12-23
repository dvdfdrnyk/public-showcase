import { useEffect, useRef, useState } from "react";
import { gsap } from "gsap";
import { useWaitlist, type CtaSource } from "./WaitlistContext";

type FormStatus = "idle" | "submitting" | "success" | "error";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface WaitlistRequestFormProps {
  ctaSource: CtaSource;
  className?: string;
}

// Inline hero/closing CTA form. Visual + animation design matches the
// pre-revamp `WaitlistForm` (spinner → check/X icon → simultaneous collapse
// to width 0 → "You're on the list." fade-in). Post-revamp integration
// layered on top: submitInitial (two-phase) + opening the modal at the
// details step once the collapse animation lands. submitInitial does NOT
// flip `submitted` — this component owns that transition so it fires
// exactly when the UX completes.
export function WaitlistRequestForm({
  ctaSource,
  className,
}: Readonly<WaitlistRequestFormProps>) {
  const {
    open,
    submitInitial,
    submitted,
    setSubmitted,
    initialBaseline,
    triggerRef,
    // devInlineStatus,          // dev-only override — DISABLED
  } = useWaitlist();

  const [status, setStatus] = useState<FormStatus>("idle");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Dev-panel override — DISABLED. `effectiveStatus` / `effectiveFormError`
  // are retained as aliases so the 14 downstream call sites keep working
  // unchanged; they now simply pass through the form's real local state.
  // Re-enable by restoring devInlineStatus to the destructure above and
  // reverting these two lines to `devInlineStatus ?? status` / the ternary.
  const effectiveStatus: FormStatus = status;
  const effectiveFormError = formError;

  // Layout refs — used by the collapse animation to freeze and shrink each
  // column's width independently.
  const rowRef = useRef<HTMLDivElement>(null);
  const rowHeightRef = useRef<number>(0);
  const nameWrapRef = useRef<HTMLDivElement>(null);
  const emailWrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Button icon slot + SVG path refs
  const btnIconRef = useRef<HTMLSpanElement>(null);
  const btnSpinnerRef = useRef<SVGSVGElement>(null);
  const btnCheckRef = useRef<SVGPathElement>(null);
  const btnXLine1Ref = useRef<SVGLineElement>(null);
  const btnXLine2Ref = useRef<SVGLineElement>(null);
  const btnTextRef = useRef<HTMLSpanElement>(null);

  // Post-submit refs. successRef points at the success-view wrapper (not the
  // text alone) so the fade-in tween covers both the "You're on the list."
  // line and the conditional "Add details" CTA together.
  const successRef = useRef<HTMLDivElement>(null);
  const errTextRef = useRef<HTMLParagraphElement>(null);

  // Fade in the success text whenever this instance flips to the success
  // view — whether via our own collapse animation completing, or via the
  // sibling instance's success propagating through `submitted`.
  useEffect(() => {
    if (submitted && successRef.current) {
      gsap.fromTo(
        successRef.current,
        { opacity: 0 },
        { opacity: 1, duration: 0.5, ease: "power2.out" },
      );
    }
  }, [submitted]);

  // Icon + state animations for the submit button. Driven by
  // effectiveStatus so dev-panel previews exercise the real animation
  // paths. On "success", the final onComplete chains into
  // runCollapseAnimation — that is what eventually flips `submitted`.
  useEffect(() => {
    // Skip when the success view has taken over (hydration from
    // localStorage on mount, or post-submit propagation from the sibling
    // instance). The form JSX is unmounted in that branch, so every ref
    // below is null — calling gsap.killTweensOf / gsap.set against null
    // throws "Cannot read properties of null (reading '_gsap')" and
    // crashes the React tree. There is nothing to animate when the
    // form fields don't exist, so this is a clean no-op.
    if (submitted) return;
    // Cancel any in-flight tweens from the previous state before starting
    // the new animation. Otherwise a mid-animation state change (e.g. dev
    // panel clicking Idle while the Success collapse is running) would let
    // the old tween's onComplete fire — and that onComplete calls
    // setSubmitted(true) + open(), clobbering the user's new intent.
    // clearProps also removes inline styles the collapse tween wrote onto
    // the layout refs (flex/width/overflow/opacity) so transitioning out
    // of success doesn't leave the form stuck at width 0.
    const animTargets = [
      btnIconRef.current,
      btnSpinnerRef.current,
      btnCheckRef.current,
      btnXLine1Ref.current,
      btnXLine2Ref.current,
      btnTextRef.current,
      errTextRef.current,
      nameWrapRef.current,
      emailWrapRef.current,
      buttonRef.current,
    ];
    gsap.killTweensOf(animTargets);
    gsap.set(
      [nameWrapRef.current, emailWrapRef.current, buttonRef.current],
      { clearProps: "flex,width,overflow,opacity" },
    );
    gsap.set(btnTextRef.current, { clearProps: "opacity" });

    if (effectiveStatus === "submitting") {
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

    if (effectiveStatus === "error") {
      // Ensure the icon slot is visible. In real flow the prior "submitting"
      // phase already faded btnIconRef to opacity 1; dev-panel previews can
      // jump directly to "error" from idle, where btnIconRef is still 0 —
      // without this set, the X-mark draws behind an invisible parent.
      gsap.set(btnIconRef.current, { opacity: 1 });
      gsap.fromTo(
        errTextRef.current,
        { opacity: 0 },
        { opacity: 1, duration: 0.25, ease: "power2.out" },
      );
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
          // Hold l2 at opacity 0 during the 0.28s delay. With a rounded
          // linecap + stroke-dashoffset === stroke-dasharray, browsers can
          // render a faint dot at the line's endpoint (bottom-left),
          // causing a visible flicker before the draw starts. Flipping to
          // opacity 1 in `onStart` keeps the line truly invisible until
          // its draw begins.
          gsap.set(l2, {
            opacity: 0,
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
            onStart() {
              gsap.set(l2, { opacity: 1 });
            },
          });
        },
      });
      return;
    }

    if (effectiveStatus === "success") {
      // Same reason as "error" above — guarantee icon-slot visibility when
      // dev panel jumps straight from idle to success.
      gsap.set(btnIconRef.current, { opacity: 1 });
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
            onComplete: runCollapseAnimation,
          });
        },
      });
      return;
    }

    if (effectiveStatus === "idle") {
      gsap.set(btnIconRef.current, { opacity: 0 });
      gsap.set(btnSpinnerRef.current, { opacity: 1 });
      gsap.set(
        [btnCheckRef.current, btnXLine1Ref.current, btnXLine2Ref.current],
        { opacity: 0 },
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveStatus, submitted]);

  function runCollapseAnimation() {
    const nameWrap = nameWrapRef.current;
    const emailWrap = emailWrapRef.current;
    const btn = buttonRef.current;
    if (!nameWrap || !emailWrap || !btn) return;

    // Snapshot row height before elements collapse so the success view can
    // match it and the layout doesn't jump.
    rowHeightRef.current = rowRef.current?.offsetHeight ?? 0;

    // Freeze each column's current width so GSAP can animate from a
    // concrete pixel value down to 0 (flex children aren't directly
    // tweenable without this).
    gsap.set(nameWrap, {
      flex: "none",
      width: nameWrap.offsetWidth,
      overflow: "hidden",
    });
    gsap.set(emailWrap, {
      flex: "none",
      width: emailWrap.offsetWidth,
      overflow: "hidden",
    });
    gsap.set(btn, {
      flex: "none",
      width: btn.offsetWidth,
      overflow: "hidden",
    });

    // Fade out the button text slightly ahead of the width collapse so the
    // label never looks clipped mid-shrink.
    gsap.to(btnTextRef.current, {
      opacity: 0,
      duration: 0.15,
      ease: "power2.out",
    });

    gsap.to([nameWrap, emailWrap, btn], {
      width: 0,
      opacity: 0,
      duration: 0.45,
      ease: "power2.inOut",
      onComplete: () => {
        // The inline form owns the decision of when the inline submission
        // flow "is done" from the user's perspective. Flip `submitted` now
        // (propagates to sibling instance + modal state), then let the
        // "You're on the list." fade-in land before the modal rises so the
        // two beats don't compete for attention. The delay matches the
        // fade-in `duration` in the `submitted` effect above (0.5s). Focus
        // returns to the inline row when the modal closes.
        triggerRef.current = rowRef.current;
        setSubmitted(true);
        window.setTimeout(() => open(ctaSource, { step: 1 }), 500);
      },
    });
  }

  function validate(): boolean {
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const nErr = trimmedName.length === 0 ? "Name is required." : null;
    const eErr =
      trimmedEmail.length === 0
        ? "Email is required."
        : !EMAIL_RE.test(trimmedEmail)
          ? "Enter a valid email address."
          : null;
    setNameError(nErr);
    setEmailError(eErr);
    return !nErr && !eErr;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Guard on effectiveStatus so dev-panel "Submitting" / "Error" overrides
    // block real submits — otherwise clicking Request Access during a
    // preview would run a submit that the UI is pretending not to be
    // making. (In this archived copy no submit sends anything.)
    if (effectiveStatus === "submitting" || submitted) return;
    if (!validate()) return;
    setStatus("submitting");
    setFormError(null);
    const res = await submitInitial({
      name: name.trim(),
      email: email.trim(),
      cta_source: ctaSource,
    });
    if (!res.ok) {
      setStatus("error");
      setFormError(res.error);
      return;
    }
    // The "success" useEffect above chains into runCollapseAnimation, which
    // calls setSubmitted(true) + open() when the collapse lands.
    setStatus("success");
  }

  // Post-submit success view. Driven by `submitted` (context) so both form
  // instances — hero AND closing — swap to the success view together when
  // the inline flow completes, regardless of which one the user submitted.
  if (submitted) {
    // The "Add details" CTA only renders when `initialBaseline` is set,
    // which is true exclusively when the user submitted in the current
    // browser session (it's populated by submitInitial and not persisted
    // to localStorage). On a hydrated success state from a previous
    // session the modal would open empty — letting the user submit
    // duplicate rows under different emails — so we hide the CTA in
    // that path. They've already had the chance to add details when
    // the modal auto-rose right after submit.
    const canReopenForDetails = initialBaseline !== null;
    return (
      <div
        ref={successRef}
        className={`flex flex-col md:flex-row md:items-center gap-3 md:gap-6 ${className ?? ""}`}
        style={{ height: rowHeightRef.current || undefined, opacity: 0 }}
      >
        <p className="font-inter text-ivory text-base uppercase tracking-[0.2em]">
          You're on the list.
        </p>
        {canReopenForDetails && (
          <button
            type="button"
            onClick={(e) => {
              triggerRef.current = e.currentTarget;
              open(ctaSource, { step: 1 });
            }}
            className="font-inter text-stone text-xs uppercase tracking-[0.2em] underline underline-offset-4 hover:text-ivory transition-colors self-start md:self-auto"
          >
            Add details →
          </button>
        )}
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={`relative flex flex-col gap-2 ${className ?? ""}`}
      noValidate
    >
      <div
        ref={rowRef}
        className="flex flex-col md:flex-row md:items-center gap-2"
      >
        <div ref={nameWrapRef} className="flex-1 min-w-0">
          <input
            name="name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (nameError) setNameError(null);
            }}
            placeholder="NAME"
            autoComplete="name"
            aria-label="Your name"
            aria-invalid={!!nameError}
            disabled={effectiveStatus === "submitting"}
            className="w-full bg-charcoal border border-ash text-ivory font-inter text-base px-4 py-3 placeholder:text-stone/50 placeholder:uppercase placeholder:tracking-[0.15em] placeholder:text-xs focus:border-stone focus:outline-none transition-colors duration-200"
            style={{ borderRadius: 0 }}
          />
        </div>

        <div ref={emailWrapRef} className="flex-1 min-w-0">
          <input
            name="email"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (emailError) setEmailError(null);
            }}
            placeholder="EMAIL"
            autoComplete="email"
            aria-label="Your email address"
            aria-invalid={!!emailError}
            disabled={effectiveStatus === "submitting"}
            className="w-full bg-charcoal border border-ash text-ivory font-inter text-base px-4 py-3 placeholder:text-stone/50 placeholder:uppercase placeholder:tracking-[0.15em] placeholder:text-xs focus:border-stone focus:outline-none transition-colors duration-200"
            style={{ borderRadius: 0 }}
          />
        </div>

        <button
          ref={buttonRef}
          type="submit"
          disabled={effectiveStatus === "submitting"}
          className="btn-primary flex-1 md:flex-none"
          style={{
            padding: "14px 12px",
            display: "grid",
            gridTemplateColumns: "28px 1fr 28px",
            columnGap: "4px",
            alignItems: "center",
            justifyItems: "center",
          }}
        >
          {/* Icon slot — left 28px column. Spinner / check / X crossfade via
              the status useEffect above. */}
          <span
            ref={btnIconRef}
            style={{
              width: "20px",
              height: "20px",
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
            Request Access
          </span>

          {/* Mirror column — keeps label optically centered */}
          <span aria-hidden="true" />
        </button>
      </div>

      {/* Below-row error slot. Client-side validation errors (name/email)
          and submit errors share this absolutely-positioned region —
          they're mutually exclusive in practice (validation failure blocks
          submit, so the submit-error path only runs after validation has
          passed). Keeping them in one slot preserves the old form's
          no-layout-shift behavior. */}
      {(nameError || emailError) && (
        <p
          role="alert"
          className="absolute top-full left-0 mt-1 font-inter text-error text-xs"
        >
          {nameError ?? emailError}
        </p>
      )}

      {effectiveStatus === "error" &&
        effectiveFormError &&
        !nameError &&
        !emailError && (
          <p
            ref={errTextRef}
            role="alert"
            className="absolute top-full left-0 mt-1 font-inter text-error text-xs"
            style={{ opacity: 0 }}
          >
            {effectiveFormError}
          </p>
        )}
    </form>
  );
}
