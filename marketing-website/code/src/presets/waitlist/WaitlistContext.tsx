import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  hasWaitlistSubmitted,
  markWaitlistSubmitted,
} from "../../hooks/waitlistSubmission";
import { initialFormData, waitlistSchema, type FormData } from "./schema";
import ClosedNoticeToast from "./ClosedNoticeToast";

// Archived portfolio copy. 23 Street is no longer operating, so the waitlist
// is closed and this build has no backend: every submit below resolves
// locally after a short delay so the forms, wizard and success animations
// behave exactly as they did in production. Nothing leaves the browser.
// After each would-be request, a temporary toast says the request was not
// sent anywhere.
const SIMULATED_LATENCY_MS = 700;
const NOTICE_DURATION_MS = 6000;

const simulateRequest = () =>
  new Promise<void>((resolve) => setTimeout(resolve, SIMULATED_LATENCY_MS));

export type CtaSource = "hero" | "closing";
export type FormStatus = "idle" | "submitting" | "success" | "error";

export interface InitialPayload {
  name: string;
  email: string;
  cta_source: CtaSource;
}

export interface ContactUpdatePayload {
  // The email the contact step last saved. Kept so an edited email is
  // treated as an update to the same entry rather than a new one.
  oldEmail: string;
  name: string;
  email: string;
  cta_source: CtaSource;
}

export type SubmitResult = { ok: true } | { ok: false; error: string };

interface WaitlistContextValue {
  // Modal
  isOpen: boolean;
  open: (ctaSource: CtaSource, options?: { step?: number }) => void;
  close: () => void;

  // Wizard
  step: number;
  totalSteps: number;
  goToStep: (n: number) => void;
  next: () => void;
  prev: () => void;

  // Data
  data: FormData;
  setField: (name: string, value: string) => void;
  errors: Record<string, string>;
  setErrors: (e: Record<string, string>) => void;

  // Two-phase submit. submitInitial is fired from the inline hero/closing
  // CTA form with just name+email. submitDetails is fired from the modal
  // wizard with the optional extra fields.
  status: FormStatus;
  setStatus: (s: FormStatus) => void;
  submitInitial: (payload: InitialPayload) => Promise<SubmitResult>;
  submitContactUpdate: (payload: ContactUpdatePayload) => Promise<SubmitResult>;
  submitDetails: () => Promise<void>;
  errorMessage: string | null;
  setErrorMessage: (m: string | null) => void;

  // Snapshot of the last saved contact info. Drives the Modal's
  // dirty-check (detects unsaved edits to name/email) and the Wizard's
  // "Save changes" vs "Next" label on the Contact tab.
  initialBaseline: { name: string; email: string } | null;

  // Post-submit flag: drives CTA swap to "You're on the list" at both sites.
  // Flips true as soon as submitInitial succeeds; details submission is
  // optional and does not alter this.
  submitted: boolean;
  setSubmitted: (b: boolean) => void;

  // Source of the last click; may be null when modal closed
  ctaSource: CtaSource | null;

  // Focus restoration (trigger element that opened the modal)
  triggerRef: React.MutableRefObject<HTMLElement | null>;

  // Registry of custom dropdowns (MultiSelect) that are currently open. Keyed
  // by field id. The Modal reads the set to decide whether a backdrop click
  // should close a dropdown or close the modal; MultiSelect reads its own id
  // to derive its open state and re-renders when the set changes (so calling
  // closeAllDropdowns from anywhere collapses every open dropdown).
  openDropdowns: ReadonlySet<string>;
  registerDropdownOpen: (id: string) => void;
  registerDropdownClose: (id: string) => void;
  closeAllDropdowns: () => void;
}

const WaitlistContext = createContext<WaitlistContextValue | null>(null);

export function WaitlistProvider({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [isOpen, setIsOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [data, setData] = useState<FormData>(() => initialFormData());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<FormStatus>("idle");
  // Hydrate from localStorage: if this browser has a prior submission flag,
  // the inline forms render their success view directly and the user cannot
  // re-enter the submission surface. See src/hooks/waitlistSubmission.ts.
  const [submitted, setSubmitted] = useState(() => hasWaitlistSubmitted());
  const [ctaSource, setCtaSource] = useState<CtaSource | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [initialBaseline, setInitialBaseline] = useState<{
    name: string;
    email: string;
  } | null>(null);
  const [openDropdowns, setOpenDropdowns] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  // Closed-waitlist notice: shown after every would-be request, then hidden.
  const [noticeVisible, setNoticeVisible] = useState(false);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showClosedNotice = useCallback(() => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNoticeVisible(true);
    noticeTimer.current = setTimeout(
      () => setNoticeVisible(false),
      NOTICE_DURATION_MS,
    );
  }, []);
  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  const registerDropdownOpen = useCallback((id: string) => {
    setOpenDropdowns((s) => {
      if (s.has(id)) return s;
      const next = new Set(s);
      next.add(id);
      return next;
    });
  }, []);

  const registerDropdownClose = useCallback((id: string) => {
    setOpenDropdowns((s) => {
      if (!s.has(id)) return s;
      const next = new Set(s);
      next.delete(id);
      return next;
    });
  }, []);

  const closeAllDropdowns = useCallback(() => {
    setOpenDropdowns((s) => (s.size === 0 ? s : new Set()));
  }, []);

  const triggerRef = useRef<HTMLElement | null>(null);

  const totalSteps = waitlistSchema.length;

  const open = useCallback(
    (source: CtaSource, options?: { step?: number }) => {
      setCtaSource(source);
      setStep(options?.step ?? 0);
      setErrors({});
      setStatus("idle");
      setErrorMessage(null);
      setIsOpen(true);
    },
    [],
  );

  const close = useCallback(() => {
    setIsOpen(false);
  }, []);

  const goToStep = useCallback(
    (n: number) => {
      if (n < 0 || n >= totalSteps) return;
      setStep(n);
    },
    [totalSteps],
  );

  const next = useCallback(() => {
    setStep((s) => Math.min(s + 1, totalSteps - 1));
  }, [totalSteps]);

  const prev = useCallback(() => {
    setStep((s) => Math.max(s - 1, 0));
    setErrorMessage(null);
    // Also drop the error *status*: otherwise the submit button stays stuck
    // on "Try Again" + X-mark after a back-navigation, creating a stale
    // failure signal when the user returns to the last step.
    setStatus((s) => (s === "error" ? "idle" : s));
  }, []);

  const setField = useCallback((name: string, value: string) => {
    setData((d) => ({ ...d, [name]: value }));
    // Clear this field's error on edit: the user is actively correcting it
    setErrors((e) => {
      if (!(name in e)) return e;
      const { [name]: _, ...rest } = e;
      return rest;
    });
  }, []);

  // Inline hero/closing form: name + email. Returns a result the caller uses
  // to drive its own local status UI, so form-level loading state stays
  // co-located with the form rather than bleeding into the modal's status
  // machine.
  const submitInitial = useCallback(
    async (payload: InitialPayload): Promise<SubmitResult> => {
      await simulateRequest();
      showClosedNotice();
      // Persist the "this browser already submitted" flag right away, so a
      // refresh mid-animation still hydrates the inline form straight into
      // the success view rather than re-exposing the submission surface.
      markWaitlistSubmitted();
      // Mirror into wizard state so the modal's step-0 review pre-fills.
      setData((d) => ({ ...d, name: payload.name, email: payload.email }));
      setCtaSource(payload.cta_source);
      // Snapshot what was just saved: Modal dirty-check and Wizard
      // "Save changes" detection compare against this.
      setInitialBaseline({ name: payload.name, email: payload.email });
      // `submitted` is intentionally NOT flipped here. The inline form runs
      // a multi-stage success animation (spinner → check icon → row
      // collapse → success text fade-in) and flips `submitted` itself in
      // the final collapse `onComplete` so the post-submit render branch
      // switches only after the animation lands. Flipping here would cut
      // the animation short on every success.
      return { ok: true };
    },
    [showClosedNotice],
  );

  // Modal details step: the optional extras. Uses the shared
  // status/errorMessage machine so the existing submit-button animation
  // and error-text render paths don't need to change.
  const submitDetails = useCallback(async () => {
    if (!data.email) {
      setStatus("error");
      setErrorMessage("Missing email — restart from the hero form.");
      return;
    }
    // Only the fields the user actually filled in count as details.
    const filled = Object.entries(data).filter(
      ([key, value]) =>
        key !== "name" && key !== "email" && value.trim().length > 0,
    );
    // Nothing to save: all details are optional ("All questions are
    // optional."), so a blank submit is a no-op that lands on success.
    if (filled.length === 0) {
      setErrorMessage(null);
      setStatus("success");
      return;
    }
    setStatus("submitting");
    setErrorMessage(null);
    await simulateRequest();
    showClosedNotice();
    setStatus("success");
  }, [data, showClosedNotice]);

  // Wizard Contact tab: name/email edits.
  const submitContactUpdate = useCallback(
    async (payload: ContactUpdatePayload): Promise<SubmitResult> => {
      await simulateRequest();
      showClosedNotice();
      setData((d) => ({ ...d, name: payload.name, email: payload.email }));
      setInitialBaseline({ name: payload.name, email: payload.email });
      return { ok: true };
    },
    [showClosedNotice],
  );

  const value = useMemo<WaitlistContextValue>(
    () => ({
      isOpen,
      open,
      close,
      step,
      totalSteps,
      goToStep,
      next,
      prev,
      data,
      setField,
      errors,
      setErrors,
      status,
      setStatus,
      submitInitial,
      submitContactUpdate,
      submitDetails,
      errorMessage,
      setErrorMessage,
      initialBaseline,
      submitted,
      setSubmitted,
      ctaSource,
      triggerRef,
      openDropdowns,
      registerDropdownOpen,
      registerDropdownClose,
      closeAllDropdowns,
    }),
    [
      isOpen,
      open,
      close,
      step,
      totalSteps,
      goToStep,
      next,
      prev,
      data,
      setField,
      errors,
      status,
      submitInitial,
      submitContactUpdate,
      submitDetails,
      errorMessage,
      initialBaseline,
      submitted,
      ctaSource,
      openDropdowns,
      registerDropdownOpen,
      registerDropdownClose,
      closeAllDropdowns,
    ],
  );

  return (
    <WaitlistContext.Provider value={value}>
      {children}
      <ClosedNoticeToast visible={noticeVisible} />
    </WaitlistContext.Provider>
  );
}

export function useWaitlist() {
  const ctx = useContext(WaitlistContext);
  if (!ctx) {
    throw new Error("useWaitlist must be used inside <WaitlistProvider>");
  }
  return ctx;
}
