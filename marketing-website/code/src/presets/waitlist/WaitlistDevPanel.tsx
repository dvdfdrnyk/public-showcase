import { useState } from "react";
import { useWaitlist } from "./WaitlistContext";
import type { FormStatus } from "./WaitlistContext";

const STATUSES: FormStatus[] = ["idle", "submitting", "success", "error"];

// Inline-form preview targets. "success" isn't a FormStatus value on the
// inline form — it corresponds to `submitted: true`, which swaps the whole
// form out for the success view. The panel handles that transition here so
// the user sees the fade-in animation, not just a toggled flag.
type InlinePreview = "idle" | "submitting" | "success" | "error";
const INLINE_PREVIEWS: InlinePreview[] = [
  "idle",
  "submitting",
  "success",
  "error",
];

export function WaitlistDevPanel() {
  if (!import.meta.env.DEV) return null;

  return <DevPanelInner />;
}

function DevPanelInner() {
  const {
    isOpen,
    open,
    close,
    step,
    goToStep,
    status,
    setStatus,
    submitted,
    setSubmitted,
    setField,
    setErrors,
    setErrorMessage,
    devInlineStatus,
    setDevInlineStatus,
  } = useWaitlist();

  // Minimised state — collapses the panel to a small pill so it stops
  // blocking mobile viewport testing. No localStorage persistence; a fresh
  // reload reopens it, which matches how quickly you typically toggle
  // between desktop and mobile dev.
  const [collapsed, setCollapsed] = useState(false);

  // Which inline-preview button is currently "active". Derived from context
  // state — devInlineStatus covers idle/submitting/error, and the "success"
  // preview is simply when `submitted` is true AND no override is active.
  const inlineActive: InlinePreview | null = submitted
    ? "success"
    : devInlineStatus;

  const currentPage = !isOpen
    ? "closed"
    : step === 0
      ? "contact"
      : "details";

  function openAt(wizardStep: number) {
    if (!isOpen) {
      open("hero");
    } else {
      // open() already clears submit state on a fresh open. When we're only
      // teleporting between pages on an already-open modal, mirror that
      // reset so prior status/errorMessage/field-errors don't bleed into the
      // new page and fake a failure state that didn't actually happen here.
      setStatus("idle");
      setErrorMessage(null);
      setErrors({});
    }
    // defer so open() state settles first
    setTimeout(() => {
      goToStep(wizardStep);
    }, 0);
  }

  // Drive the inline form into a given visual state. The override always
  // goes through `devInlineStatus` so the form's animation useEffects run
  // the real animation paths (spinner fade, X/check SVG draw, column
  // collapse). In particular "success" kicks off the full chain — check
  // icon → collapse → setSubmitted(true) + open() — so previewing success
  // mirrors a real submit end-to-end. We first flip `submitted` back to
  // false so the form view re-mounts; the override's own animation then
  // drives it into the success view.
  //
  // Same-target click (e.g. hitting "Success" twice) needs a nudge through
  // `null` first — React bails on setState to the same value, which would
  // otherwise prevent the effectiveStatus useEffect from re-firing and
  // replaying the animation.
  function previewInline(target: InlinePreview) {
    setSubmitted(false);
    if (devInlineStatus === target) {
      setDevInlineStatus(null);
      setTimeout(() => setDevInlineStatus(target), 0);
    } else {
      setDevInlineStatus(target);
    }
  }

  function fillData() {
    setField("name", "Jane Smith");
    setField("email", "jane@example.com");
    setField("brokerage", "Fidelity");
    setField("portfolio_size", "100k_500k");
    setField("role", "finance");
    setSubmitted(true);
  }

  function reset() {
    setField("name", "");
    setField("email", "");
    setField("brokerage", "");
    setField("portfolio_size", "");
    setField("role", "");
    setErrors({});
    setStatus("idle");
    setErrorMessage(null);
    setDevInlineStatus(null);
    setSubmitted(false);
    close();
  }

  const btn =
    "px-2 py-1 bg-ash/60 hover:bg-ash text-ivory/70 hover:text-ivory transition-colors duration-150 text-[10px] leading-none";
  const activebtn =
    "px-2 py-1 bg-ivory text-midnight text-[10px] leading-none";
  const label =
    "text-[9px] uppercase tracking-[0.18em] text-stone/50 mb-1";

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        aria-label="Expand waitlist dev panel"
        className="fixed bottom-4 left-4 z-[200] font-ui bg-midnight border border-smoke/80 text-stone/60 hover:text-ivory transition-colors duration-150 px-3 py-1.5 text-[10px] uppercase tracking-[0.22em] select-none"
        style={{ backdropFilter: "blur(6px)" }}
      >
        Dev
      </button>
    );
  }

  return (
    <div
      className="fixed bottom-4 left-4 z-[200] font-ui bg-midnight border border-smoke/80 text-stone flex flex-col gap-3 p-3 select-none"
      style={{ width: 200, backdropFilter: "blur(6px)" }}
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <span className="text-[9px] uppercase tracking-[0.22em] text-stone/40">
          Waitlist Dev
        </span>
        <div className="flex items-center gap-3">
          <button
            onClick={isOpen ? close : () => open("hero")}
            className="text-[9px] uppercase tracking-widest text-stone/60 hover:text-ivory transition-colors duration-150"
          >
            {isOpen ? "Close" : "Open"}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Minimize panel"
            className="text-[9px] uppercase tracking-widest text-stone/60 hover:text-ivory transition-colors duration-150"
          >
            Min
          </button>
        </div>
      </div>

      {/* Current state */}
      <div className="flex flex-col gap-0.5 text-[10px] border-b border-smoke/40 pb-3">
        <div>
          page:{" "}
          <span className="text-ivory">{currentPage}</span>
        </div>
        <div>
          status: <span className="text-ivory">{status}</span>
        </div>
        <div>
          submitted:{" "}
          <span className="text-ivory">{submitted ? "yes" : "no"}</span>
        </div>
        <div>
          inline:{" "}
          <span className="text-ivory">{inlineActive ?? "—"}</span>
        </div>
      </div>

      {/* Page */}
      <div>
        <div className={label}>Page</div>
        <div className="flex gap-1">
          {(
            [
              { label: "Contact", s: 0 },
              { label: "Details", s: 1 },
            ] as { label: string; s: number }[]
          ).map(({ label: l, s }) => (
            <button
              key={l}
              onClick={() => openAt(s)}
              className={currentPage === l.toLowerCase() ? activebtn : btn}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {/* Status */}
      <div>
        <div className={label}>Status</div>
        <div className="flex flex-wrap gap-1">
          {STATUSES.map((s) => (
            <button
              key={s}
              onClick={() => setStatus(s)}
              className={status === s ? activebtn : btn}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Submitted toggle */}
      <div>
        <div className={label}>Submitted</div>
        <div className="flex gap-1">
          <button
            onClick={() => setSubmitted(true)}
            className={submitted ? activebtn : btn}
          >
            Yes
          </button>
          <button
            onClick={() => setSubmitted(false)}
            className={!submitted ? activebtn : btn}
          >
            No
          </button>
        </div>
      </div>

      {/* Inline form — hero/closing inline CTA preview. These override the
          form's real local status so we can eyeball each visual state without
          firing a network request. Success flips `submitted` to retrigger the
          GSAP fade-in on the success view. */}
      <div className="border-t border-smoke/40 pt-2">
        <div className={label}>Inline Form</div>
        <div className="flex flex-wrap gap-1">
          {INLINE_PREVIEWS.map((p) => (
            <button
              key={p}
              onClick={() => previewInline(p)}
              className={inlineActive === p ? activebtn : btn}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {/* Actions */}
      <div className="flex gap-1 border-t border-smoke/40 pt-2">
        <button onClick={fillData} className={btn}>
          Fill
        </button>
        <button onClick={reset} className={btn}>
          Reset
        </button>
      </div>
    </div>
  );
}
