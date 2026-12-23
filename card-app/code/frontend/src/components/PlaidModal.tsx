// Plaid-flow mockup. In this portfolio copy it stands in for Plaid's hosted
// Link screen in both modes, so the app never loads Plaid's script or calls
// Plaid. The sheet is labelled as a demo mockup. Three steps overlaid on the
// dark app:
//   1. Intro — "23 Street uses Plaid to connect your accounts"
//   2. Institution select — only currently-unlinked brokerages are shown
//   3. Authenticate — copy reflects the chosen brokerage; Continue links it
//
// Visual language matches the real Plaid Hosted Link surface (white sheet,
// black CTA, brokerage tiles) so it reads as a guest UI rather than as
// part of the 23 Street design system. SVGs are inlined here rather than
// added to the brand icon registry — they're consumed only by this modal.
import {
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useLinkedAccounts } from "@/lib/LinkedAccountsContext";
import { SAMPLE_DATA } from "@/lib/appMode";
import { accounts as ALL_ACCOUNTS } from "@/lib/mockData";

type Step = 1 | 2 | 3;
type AccountRow = (typeof ALL_ACCOUNTS)[number];

interface PlaidModalProps {
  open: boolean;
  onClose: () => void;
  /** Live mode: called with the chosen brokerage instead of linking it
   *  locally, so the caller can run the API's exchange flow. */
  onComplete?: (accountId: string) => void;
}

// Fallback monogram colors for any unknown account id (the real brokerage
// tiles below cover ids 1/2/3). Outside the 23 Street brand palette on
// purpose — the modal is a third-party guest sheet, not a continuation
// of the dark app UI.
const BROKERAGE_AVATAR_COLORS: Record<string, string> = {
  "1": "#22C55E",
  "2": "#6366F1",
  "3": "#F97316",
};

// Real brokerage domains keyed by account id (matches ACCOUNT_META in
// mockData.ts: 1 = Interactive Brokers, 2 = Robinhood, 3 = Schwab).
const BROKERAGE_DOMAINS: Record<string, string> = {
  "1": "www.interactivebrokers.com",
  "2": "www.robinhood.com",
  "3": "www.schwab.com",
};

export function PlaidModal({ open, onClose, onComplete }: PlaidModalProps) {
  const { linkedIds, linkAccount, linkedAccounts } = useLinkedAccounts();

  const [step, setStep] = useState<Step>(1);
  const [selected, setSelected] = useState<AccountRow | null>(null);

  // Reset every time the modal opens so a previous half-completed flow
  // doesn't leak into the next session.
  useEffect(() => {
    if (open) {
      setStep(1);
      setSelected(null);
    }
  }, [open]);

  // Lock body scroll while open so the dark app surface behind the sheet
  // doesn't scroll on touch devices / trackpad. Restore previous value on
  // close + on unmount so other modals or routes don't inherit a locked body.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // Sample mode tracks linked brokerages locally; live mode asks the API
  // which institutions this cardholder has already linked.
  const unlinked = useMemo(
    () =>
      SAMPLE_DATA
        ? ALL_ACCOUNTS.filter(a => !linkedIds.includes(a.id))
        : ALL_ACCOUNTS.filter(
            a => !linkedAccounts.some(l => l.institutionName === a.institution),
          ),
    [linkedIds, linkedAccounts],
  );

  const reset = () => {
    setStep(1);
    setSelected(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleContinue = () => {
    if (step === 1) {
      setStep(2);
    } else if (step === 3 && selected) {
      if (onComplete) {
        const id = selected.id;
        reset();
        onComplete(id);
      } else {
        linkAccount(selected.id);
        handleClose();
      }
    }
  };

  const handleBack = () => {
    if (step === 3) {
      setSelected(null);
      setStep(2);
    } else if (step === 2) {
      setStep(1);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="plaid-backdrop"
          className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center bg-black/60"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={handleClose}
        >
          <motion.div
            key="plaid-sheet"
            className="relative w-full sm:max-w-sm bg-white sm:rounded-2xl rounded-t-2xl overflow-hidden flex flex-col"
            style={{
              fontFamily: "ui-sans-serif, system-ui, sans-serif",
              maxHeight: "92vh",
              minHeight: "560px",
            }}
            initial={{ y: 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 24, opacity: 0 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            onClick={e => e.stopPropagation()}
          >
            <Header
              showBack={step !== 1}
              onBack={handleBack}
              onClose={handleClose}
            />
            <p className="mx-5 -mt-1 mb-1 rounded bg-neutral-100 px-2 py-1 text-center text-[10px] uppercase tracking-[0.12em] text-neutral-500">
              Demo mockup · nothing is sent to Plaid
            </p>

            {step === 1 && <IntroBody />}
            {step === 2 && (
              <InstitutionSelectBody
                accounts={unlinked}
                onSelect={(a) => {
                  setSelected(a);
                  setStep(3);
                }}
              />
            )}
            {step === 3 && selected && <AuthBody account={selected} />}

            {(step === 1 || step === 3) && (
              <Footer
                step={step}
                onContinue={handleContinue}
                disabled={step === 3 && !selected}
              />
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ─── Header / Footer ────────────────────────────────────────────────────────

function Header({
  showBack,
  onBack,
  onClose,
}: {
  showBack: boolean;
  onBack: () => void;
  onClose: () => void;
}) {
  return (
    <div className="flex items-center justify-between px-5 py-4">
      <button
        type="button"
        onClick={onBack}
        aria-label="Back"
        className={`w-6 h-6 flex items-center justify-center text-black ${
          showBack ? "" : "invisible"
        }`}
      >
        <BackArrowIcon />
      </button>
      <div className="flex items-center text-black">
        <PlaidFullLogo height={22} />
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="w-6 h-6 flex items-center justify-center text-black"
      >
        <CloseIcon />
      </button>
    </div>
  );
}

function Footer({
  step,
  onContinue,
  disabled,
}: {
  step: Step;
  onContinue: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="px-5 pt-2 pb-5 mt-auto">
      {step === 1 && (
        <p className="text-[11px] text-gray-500 text-center mb-3 leading-snug">
          Tapping Continue acknowledges Plaid's{" "}
          <span className="underline text-gray-700">
            End-User Privacy Policy
          </span>
          .
        </p>
      )}
      <button
        type="button"
        onClick={onContinue}
        disabled={disabled}
        className="w-full bg-black text-white py-4 rounded-md text-base font-medium transition-opacity disabled:opacity-50 hover:bg-black/90"
      >
        Continue
      </button>
    </div>
  );
}

// ─── Step bodies ────────────────────────────────────────────────────────────

function IntroBody() {
  const appName = "23 Street";
  return (
    <div className="flex-1 flex flex-col items-center px-6 pt-2 pb-2 overflow-y-auto">
      <div className="flex items-center gap-2 mt-4 mb-6">
        <TwentyThreeStreetMark />
        <PlaidIconMark size={56} />
      </div>
      <h2 className="text-[22px] text-black text-center mb-8 leading-snug font-normal">
        <span className="font-bold">{appName}</span> uses{" "}
        <span className="font-bold">Plaid</span>
        <br />
        to connect your accounts
      </h2>
      <div className="w-full space-y-5">
        <BulletRow
          icon={<LinkIcon />}
          title="Connect effortlessly"
          body="Securely link your financial accounts in seconds."
        />
        <BulletRow
          icon={<EyeOffIcon />}
          title="Your data stays yours"
          body="Personal information is never sold, and is used only with your permission."
        />
      </div>
    </div>
  );
}

function BulletRow({
  icon,
  title,
  body,
}: {
  icon: ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div className="flex gap-3">
      <div className="flex-shrink-0 mt-0.5 text-black">{icon}</div>
      <div>
        <p className="font-semibold text-black text-sm mb-1">{title}</p>
        <p className="text-sm text-gray-600 leading-snug">{body}</p>
      </div>
    </div>
  );
}

function InstitutionSelectBody({
  accounts,
  onSelect,
}: {
  accounts: AccountRow[];
  onSelect: (a: AccountRow) => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = accounts.filter(a =>
    a.shortName.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div className="flex-1 flex flex-col px-6 pt-2 pb-4 overflow-y-auto">
      <h2 className="text-[22px] font-bold text-black mb-4 leading-tight">
        Select your institution
      </h2>
      <div className="relative mb-3">
        <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500">
          <SearchIcon />
        </div>
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search"
          className="w-full pl-10 pr-3 py-2.5 border border-gray-300 rounded-md text-sm text-black placeholder-gray-400 focus:outline-none focus:border-gray-500"
        />
      </div>
      <div className="-mx-2">
        {filtered.map(account => (
          <button
            key={account.id}
            type="button"
            onClick={() => onSelect(account)}
            className="w-full flex items-center gap-3 px-3 py-3 hover:bg-gray-50 active:bg-gray-100 text-left rounded-md transition-colors"
          >
            <BrokerageMonogram account={account} />
            <div className="min-w-0">
              <p className="font-semibold text-black text-sm truncate">
                {account.shortName}
              </p>
              <p className="text-xs text-gray-500 truncate">
                {BROKERAGE_DOMAINS[account.id] ?? "—"}
              </p>
            </div>
          </button>
        ))}
        {filtered.length === 0 && (
          <p className="text-center text-gray-500 text-sm py-8">
            No institutions found
          </p>
        )}
      </div>
    </div>
  );
}

function AuthBody({ account }: { account: AccountRow }) {
  const name = account.shortName;
  return (
    <div className="flex-1 flex flex-col px-6 pt-2 pb-4 overflow-y-auto">
      <div className="flex items-center mt-2 mb-6">
        <div className="relative w-10 h-10">
          <PlaidIconMark size={40} />
        </div>
        <div
          className="-ml-2"
          style={{
            filter: "drop-shadow(-1px 0 0 white) drop-shadow(0 0 0 white)",
          }}
        >
          <BrokerageRingAvatar account={account} />
        </div>
      </div>
      <h2 className="text-[22px] font-bold text-black mb-6 leading-tight">
        Authenticate with {name}
      </h2>
      <ol className="space-y-5">
        <AuthStep n={1}>Continue to be redirected to {name}.</AuthStep>
        <AuthStep n={2}>Authenticate with {name}.</AuthStep>
        <AuthStep n={3}>
          Once authenticated, you'll return to 23 Street.
        </AuthStep>
      </ol>
    </div>
  );
}

function AuthStep({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-3 text-sm text-black leading-snug">
      <span className="font-medium w-5 flex-shrink-0">{n}.</span>
      <span>{children}</span>
    </li>
  );
}

// ─── Avatars ────────────────────────────────────────────────────────────────

// Per-brokerage tile dispatch. Each component is a self-contained square
// SVG (40-unit canvas, or the source's own canvas for Schwab) that gets
// clipped to a circle by the wrapper's `rounded-full overflow-hidden`.
const BROKERAGE_MONOGRAMS: Record<string, ComponentType<{ size?: number }>> = {
  "1": InteractiveBrokersMonogram,
  "2": RobinhoodMonogram,
  "3": SchwabMonogram,
};

function BrokerageMonogram({ account }: { account: AccountRow }) {
  const Monogram = BROKERAGE_MONOGRAMS[account.id];
  if (Monogram) {
    return (
      <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0">
        <Monogram size={40} />
      </div>
    );
  }
  // Fallback for unknown ids — original letter-on-color circle.
  const color = BROKERAGE_AVATAR_COLORS[account.id] ?? "#6B7280";
  const letter = account.shortName.charAt(0).toUpperCase();
  return (
    <div
      className="w-10 h-10 rounded-full flex items-center justify-center text-white font-semibold text-sm flex-shrink-0"
      style={{ backgroundColor: color }}
    >
      {letter}
    </div>
  );
}

function BrokerageRingAvatar({ account }: { account: AccountRow }) {
  const Monogram = BROKERAGE_MONOGRAMS[account.id];
  if (Monogram) {
    // Same tile as the list row — the auth-step's visual handoff cue
    // comes from spatial proximity to PlaidIconMark, not from a ring
    // border (which would conflict with full-bleed brand tiles).
    return (
      <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0">
        <Monogram size={40} />
      </div>
    );
  }
  const color = BROKERAGE_AVATAR_COLORS[account.id] ?? "#6B7280";
  const letter = account.shortName.charAt(0).toUpperCase();
  return (
    <div
      className="w-10 h-10 rounded-full bg-white flex items-center justify-center text-sm font-semibold border-2"
      style={{ borderColor: color, color }}
    >
      {letter}
    </div>
  );
}

// ─── Brokerage SVG tiles ────────────────────────────────────────────────────
// Source files (Wikimedia Commons):
//   - Interactive_Brokers_Logo_(2014).svg — wordmark omitted; only the
//     red triangle polygon + red dot are kept ("logo on left").
//   - Robinhood_(company)_logo.svg — wordmark letterforms (paths 1–10)
//     omitted; only the four green feather paths are kept ("logo on right").
//   - Charles_Schwab_Corporation_logo.svg — full square logo as-is.

function InteractiveBrokersMonogram({ size = 40 }: { size?: number }) {
  // Combined visual bbox of triangle + circle in source coords:
  // (0, 9.467) – (8.705, 17.96), centered at (4.353, 13.71). Scale
  // 2.757 + translate (8, -17.8) places that center at (20, 20) in the
  // 40-unit viewBox at ~60% fill.
  //
  // Background is a faint red tint over solid white (same approach as
  // RobinhoodMonogram) so the tile separates from the Plaid sheet's
  // white background. Layered inside the SVG — white circle + brand-red
  // circle at 10% opacity — rather than via a CSS opacity rule, so the
  // rendered color is the exact mix regardless of background.
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Interactive Brokers"
    >
      <circle cx="20" cy="20" r="20" fill="#fff" />
      <circle cx="20" cy="20" r="20" fill="#D81222" fillOpacity="0.10" />
      <g transform="translate(8 -17.8) scale(2.757)">
        <polygon points="0,17.96 0,9.704 7.514,17.96" fill="#D81222" />
        <circle cx="6.456" cy="11.716" r="2.249" fill="#D81222" />
      </g>
    </svg>
  );
}

function RobinhoodMonogram({ size = 40 }: { size?: number }) {
  // Feather mark only — paths 11–14 of the source SVG (831×163 viewBox).
  // Combined feather bbox is roughly (709, 0)–(833, 163). Scale 0.1472 +
  // translate (-93.5, 8) recenters that bbox at (20, 20) in the
  // 40-unit viewBox at ~60% fill.
  //
  // Background is a faint green tint over solid white so the tile reads
  // as distinct from the Plaid sheet's white background. Layered inside
  // the SVG (white circle + brand-green circle at 10% opacity) rather
  // than via a CSS opacity rule, so the rendered color is always the
  // exact mix regardless of whatever sits behind the modal.
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Robinhood"
    >
      <circle cx="20" cy="20" r="20" fill="#fff" />
      <circle cx="20" cy="20" r="20" fill="#00C805" fillOpacity="0.10" />
      <g transform="translate(-93.5 8) scale(0.1472)" fill="#00C805">
        <path d="M760.45 127.968l-1.082 0.355c-6.96 2.306-17.253 5.868-26.494 10.11-0.489 0.236-0.815 0.887-0.815 0.887-0.177 0.399-0.385 0.887-0.622 1.434l-0.029 0.073c-1.037 2.351-2.459 5.883-3.081 7.332l-0.474 1.138c-0.074 0.177-0.029 0.384 0.119 0.517 0.089 0.089 0.192 0.133 0.311 0.133 0.059 0 0.133-0.015 0.207-0.044l1.111-0.532c2.532-1.198 5.731-3.016 9.078-4.612l0.119-0.059c6.383-3.015 13.58-6.43 17.919-8.499 0 0 0.697-0.369 1.052-1.064l3.243-6.503c0.089-0.163 0.06-0.37-0.059-0.518-0.133-0.148-0.326-0.207-0.503-0.148z" />
        <path d="M734.503 117.903c0.459-0.887 2.562-4.937 3.036-5.839l0.089-0.162c14.099-26.531 31.278-51.569 51.049-74.39l0.548-0.6356c0.163-0.1921 0.193-0.4878 0.074-0.7095-0.133-0.2365-0.385-0.3547-0.637-0.3251l-0.829 0.1182c-12.973 1.7884-26.11 4.2568-39.053 7.346-1.289 0.3547-2.118 1.1972-2.296 1.3893-9.686 11.5731-18.853 23.7522-27.265 36.2416-0.414 0.6356-0.563 1.4633-0.459 2.1432 0.089 0.6651 2.118 16.2584 5.198 28.231-7.641 21.949-14.469 50.874-14.469 50.874-0.059 0.192-0.015 0.384 0.089 0.547 0.119 0.162 0.296 0.251 0.504 0.251h4.354c0.281 0 0.518-0.163 0.622-0.414l0.296-0.813c4.443-12.09 9.508-24.033 15.106-35.68 1.288-2.705 4.043-8.173 4.043-8.173z" />
        <path d="M795.06 42.2568l-0.015-0.8277c-0.015-0.266-0.178-0.4878-0.415-0.5764-0.237-0.0887-0.518-0.0148-0.696 0.1773l-0.548 0.6208c-23.058 26.6195-42.444 56.1508-57.609 87.7952l-0.356 0.74c-0.118 0.236-0.074 0.517 0.104 0.709 0.118 0.118 0.281 0.192 0.444 0.192 0.074 0 0.163-0.015 0.252-0.044l0.755-0.311c12.959-5.35 26.184-9.991 39.32-13.79 0.785-0.221 1.451-0.783 1.821-1.507 5.761-11.204 19.134-32.9016 19.134-32.9016 0.341-0.4877 0.252-1.2120 0.252-1.2120s-2.295-25.9396-2.443-39.0646z" />
        <path d="M824.872 4.83263c-3.273-2.83784-8.027-4.16808-15.402-4.330665-6.694-0.147804-14.647 1.300675-23.666 4.256755-1.348 0.47298-2.429 1.22678-3.392 2.15794-9.167 8.5874-18.082 17.7069-26.509 27.1073l-0.652 0.7094c-0.177 0.2069-0.207 0.5026-0.074 0.7243 0.134 0.2364 0.415 0.3547 0.681 0.2956l0.948-0.207c13.581-2.8969 27.295-5.114 40.757-6.5772 0.888-0.1035 1.807 0.1921 2.458 0.7981 0.667 0.606 1.037 1.478 1.022 2.3796-0.222 13.332 0.267 26.723 1.451 39.8037l0.074 0.8573c0.03 0.266 0.208 0.4729 0.474 0.5469 0.045 0.0147 0.089 0.0147 0.148 0.0295 0.193 0 0.4-0.0887 0.534-0.266l0.488-0.6947c7.583-10.7898 15.832-21.2839 24.51-31.2164 0.978-1.1085 1.23-1.8032 1.407-2.8082 2.725-17.4114-1.481-30.29989-5.257-33.56637z" />
      </g>
    </svg>
  );
}

function SchwabMonogram({ size = 40 }: { size?: number }) {
  // Full square logo — blue background bleeds to the rounded-full clip
  // edges so the brand color reads even when the wordmark is small at
  // 40px display.
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 250 250"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Charles Schwab"
    >
      <rect fill="#00A0DF" width="250" height="250" />
      <path
        fill="#FFFFFF"
        d="M217.2,113.3c0,6-7.3,11.4-13,11.4c-3.8,0-7.1-2.7-7.1-4.3c0-1,0.3-3.9,1.7-3.9c1,0,1.9,0.8,2.9,1.7c1.4,1.3,3.1,2.8,5.6,2.8c2.5,0,5.1-1.7,5.1-4.5c0-1.7-1.3-3.3-2.7-5.2c-1.8-2.3-3.9-5-3.9-8.4c0-6.2,6.2-14.2,13.2-14.2c3.1,0,4.9,1.8,4.9,3.5c0,1.4-1.5,3.2-3.2,3.2c-1.3,0-2.3-0.5-3.3-0.9c-1-0.4-2-0.9-3.2-0.9c-2.4,0-4,1.8-4,4.6c0,2.1,1.5,4.1,3.1,6.2C215.1,107,217.2,109.9,217.2,113.3 M64.7,69.3c-0.1,0-0.3,0.2-0.3,0.3v1.7c0,0.1,0.1,0.2,0.2,0.3c0,0,1,0.1,1,0.1l1.3,0.1c1.7,0.3,2.1,0.6,2.1,1.4c0,1.4-1.6,5.9-3.8,12.1l-2,5.6c-1.7,5-4.4,11.9-6.7,18c-2.8,7.3-5,13-5,13.8c0,0.9,0.5,1.2,2.6,1.2c2.3,0,3.3-0.4,3.5-1.2c3.9-12.9,14.7-27.6,20.3-27.6c1.8,0,2.4,0.6,2.4,2.4c0,2.9-2.4,8.3-4.8,13.5c-2.1,4.6-4,8.9-4,11c0,1.9,0.9,2.9,2.5,2.9c5.5,0,9.7-5,13.1-9l0.5-0.6c0,0,0.1-0.2,0.1-0.2l-0.1-0.2c0,0-1.1-1.4-1.1-1.4c0,0-0.1-0.1-0.2-0.1c-0.1,0-0.2,0-0.2,0.1c-1.9,2-5.1,5-6,5.1c-0.3,0-0.4,0-0.5-0.1c-0.1-0.1-0.1-0.4-0.1-0.9c0.1-0.4,0.6-1.8,1.5-3.8c2.1-5.1,5.6-13.5,5.6-18.6c0-4-1.9-6.3-5.3-6.3c-6.8,0-12.2,7.7-14.8,11.4c-0.6,0.9-1.2,1.7-1.3,1.7c0,0-0.1,0-0.1,0c-0.1-0.2,0.3-1,1-2.6c0.7-1.7,1.8-4.3,3.4-8.2c5.1-13.2,7.2-20.3,7.2-20.9c0-0.8-0.7-0.9-1.5-0.9H64.7z M49.8,116.6c0-0.1,0-0.2,0-0.3c0,0-1.2-1.2-1.2-1.2c0-0.1-0.1-0.1-0.2-0.1c-0.1,0-0.1,0-0.2,0.1c0,0-0.1,0.1-0.1,0.1c-2.1,1.9-6.2,5.2-9.8,5.5c-1.4,0.1-2.7-0.3-3.7-1.2c-1.2-1.1-1.9-2.7-2-4.8c-0.2-5.5,4.4-13.7,9-18.6c2.5-2.6,4.8-4,6.4-4c1.9,0,3.1,1.4,4.3,2.8c1,1.2,2,2.4,3.4,2.4c0.5,0,1.1-0.3,1.6-0.7c0.5-0.5,0.7-1.2,0.7-1.9C58,92.4,56,89,51.1,88.9c-5.6-0.1-12.5,3.3-17.7,8.6c-4.9,5.1-7.5,11.1-7.2,17c0.2,4.9,2.9,10.2,9.7,10.2C42.8,124.7,48.8,118.5,49.8,116.6 M139.8,104c-0.1,0.3-0.5,1.1-0.6,1c0,0-0.1,0-0.1,0c0,0,0-0.3,0-0.3c0-0.3,0.4-1.8,0.8-3.6c0.8-3.4,1.9-8.1,1.9-9.5c0-1.8-1-2.7-2.7-2.7c-3.7,0-9.3,6.1-11.2,9.3c0,0-0.1,0.1-0.1,0.1c0,0,0,0,0,0c0,0.1,0,0.1,0.1,0.2l1.1,1.1c0,0.1,0.1,0.1,0.2,0.1c0.1,0,0.2-0.1,0.2-0.1c0,0,0.3-0.4,0.3-0.4c0,0,0.3-0.4,0.3-0.4c1.2-1.6,3.8-4.8,5.2-4.8c0.7,0,1.1,0.7,1.1,2c0,3.3-3.6,13.2-6,19.8c-1.3,3.7-2.3,6.4-2.3,6.9c0,0.7,0.3,1,0.9,1h3.1c0.6,0,0.9-0.4,1.3-1.4c0,0,1.5-3.6,2.4-5.4c6.1-12.5,9.5-18.9,12.1-21.4c1.7-1.7,2.9-2.4,3.8-2.4c0.7,0,1.1,0.6,1.6,1.1c0.5,0.6,1,1.2,1.9,1.3c0.6,0,1.2-0.2,1.7-0.6c0.8-0.7,1.2-2,1.2-3.3c0-2.3-1.6-3.1-3-3.1C149.5,88.8,145.4,93,139.8,104 M120.6,88.2c0.2-0.1,0.5,0,0.8,0.2c0,0,0.1,0,0.1,0.1l2.1,1.4h0c0.5,0.2,0.5,0.8,0.5,0.9c-0.1,0.7-1.7,5.1-3.7,10.2c-2.6,6.9-5.9,15.5-6,17.1c0,0.6,0,0.9,0.2,1c0.1,0.1,0.3,0.2,0.6,0.2c1.2,0,3.2-2.5,4.8-4.4l1.2-1.5c0.1-0.1,0.3-0.1,0.4,0l1.2,1.4l0.1,0.2c0,0-0.1,0.2-0.1,0.1c-1.7,2.6-6.4,9.5-11.8,9.6c-1,0-1.7-0.2-2.2-0.8c-0.6-0.6-0.9-1.5-0.9-2.8c0-2.6,1.3-5.5,2-7l0.4-1c0.1-0.2,0.1-0.3,0-0.4c0,0-0.1,0-0.1,0c-0.2,0-1.4,2.1-1.4,2.1c-5.7,8.7-10.2,9.8-13.5,9.8c-2.7,0-5.3-2.2-5.3-7.1c0-7.2,8.1-28,23.6-28c1.4,0,2.4,0.2,3.2,0.4c0.6,0.1,1.1,0.2,1.6,0.2c0.6,0,0.9-0.5,1.2-1C119.8,88.8,120.1,88.4,120.6,88.2 M96,115.9c0,2.9,0.8,3.4,2.3,3.4c6.8,0,17.8-19.2,17.8-23.3c0-2.7-1.5-4.2-4.1-4.2C104,91.8,96,105.8,96,115.9 M170.9,114.9c0-12.6,14.1-26,24-26c4.7,0,7.2,2.9,7.2,5.6c0,6.6-10.8,9.4-16.6,9.4l-3.3-0.1c0,0-0.5,0-0.6,0c0,0.1-0.2,0.3-0.2,0.3c-1.6,2.4-3.7,5.7-3.7,10.1c0,3.6,2.2,5.9,5.7,5.9c2.9,0,6.8-2.9,8.9-4.5l0.9-0.6c0.1-0.1,0.3-0.1,0.4,0l1,1.3l0,0c0.1,0.1,0.1,0.2,0,0.3c-1.6,2.1-8.3,8.1-14.6,8.1C174.7,124.7,170.9,120.7,170.9,114.9 M193.8,91.1c-4.3,0-8.9,7-10.5,9.9c8.6-0.1,13.5-2.7,13.5-6.9C196.8,92.4,195.5,91.1,193.8,91.1 M168,115.3c0.1-0.1,0-0.3,0-0.3c0-0.1-1.2-1.5-1.2-1.5c-0.1-0.1-0.1-0.1-0.2-0.1c-0.1,0-0.2,0-0.2,0.1l-0.4,0.4c-3,3.3-4.7,5.2-6.1,5.2c-0.2,0-0.4,0-0.6-0.2c-0.2-0.2-0.3-0.6-0.3-1c0.1-1.9,3.1-10.6,9.2-26.6l4.4-11.5c2.3-6,3.5-9,3.5-9.4c0-0.3-0.1-0.5-0.2-0.6c-0.2-0.2-0.6-0.3-1.2-0.3h-10.4c-0.2,0-0.3,0.1-0.3,0.3c0,0-0.1,1.7-0.1,1.7c0,0.1,0.1,0.3,0.2,0.3c0,0,2.3,0.2,2.3,0.2c1.5,0.3,2.1,0.7,2,1.7c-0.1,1.5-6.8,18.1-6.8,18.1c-3.6,9-9.7,24.5-9.8,28.2c-0.1,1.6,0.3,2.9,1.1,3.8c0.7,0.8,1.8,1.1,3.1,1.1c4.2,0,8.4-5.3,11.2-8.8L168,115.3L168,115.3z M26.2,146.6c0,4.9,3.9,7.5,7.6,9.5l1.6,0.8c3.8,1.9,5.3,3.8,5.3,6.7c0,3.3-2.1,5.7-5.2,5.7c-4.9,0-7.7-5.1-8.9-8.2l0-0.1l-1.7,0.6l0,0.1c0.5,3.1,1.1,6.5,1.5,7.8l0,0l0.8,0.3l2.2,0.8c1.5,0.5,3.3,0.9,5.1,0.9c6.9,0,11.6-4.2,11.6-10.3c0-5.7-4.4-8.3-7.6-9.8l-1.3-0.6c-4.2-1.9-5.9-3.8-5.9-6.4c0-2.6,1.6-5.2,5.1-5.2c4.1,0,5.7,3.2,6.7,6.4l0,0.1l1.8-0.3l0-0.1c-0.4-2.5-0.8-4.7-1-6.8l0-0.1l-1.2-0.4l-1-0.3c-1.3-0.5-3-0.7-4.6-0.7C30.7,136.9,26.2,140.9,26.2,146.6 M49.9,154.7c0,8.3,5.8,16.7,18.7,16.7c3.3,0,7.7-1,9.5-1.5c0.9-2,2.1-6.3,2.6-8.5l0-0.1l-1.6-0.3l0,0.1c-2.6,5.3-5.1,8.2-10.6,8.2c-7.1,0-11.9-6.4-11.9-15.8c0-6.6,3.1-14.3,11.9-14.3c5.2,0,8,2.2,9.4,7.4l0,0.1l1.6-0.2l-0.2-2.3l-0.7-5.9h-0.1l-0.9-0.2c-1.7-0.4-4.6-1.1-8.2-1.1C58,136.9,49.9,144.2,49.9,154.7 M118.5,137.6h-14.4v1.6l0.1,0c3.7,0.3,4.2,0.5,4.2,6.1v6.7H93.1v-6.7c0-5.5,0.5-5.8,4.1-6.1l0.1,0v-1.6H82.7v1.6l0.1,0c4.3,0.3,4.6,0.7,4.6,6.1V163c0,5.3-0.3,5.8-4.4,6.1l-0.1,0v1.6h14.6v-1.6l-0.1,0c-3.8-0.3-4.3-0.6-4.3-6.1v-8.5h15.2v8.5c0,5.4-0.3,5.8-4.6,6.1l-0.1,0v1.6h14.8v-1.6l-0.1,0c-3.8-0.3-4.3-0.5-4.3-6.1v-17.7c0-5.4,0.3-5.8,4.3-6.1l0.1,0L118.5,137.6L118.5,137.6z M169.2,137.6h-11.7v1.6l1.8,0.1c1,0.1,1.5,0.3,1.8,0.7c0.2,0.2,0.2,0.5,0.2,1c0,0.5-0.1,1.3-0.4,2.3c-0.1,0.5-2.9,11.4-5.1,18.8c-0.4-1-8.8-23.9-8.8-23.9l0-0.1H145c0,0-7.5,23.6-7.6,24c-0.3-1.1-5.9-19.6-5.9-19.6c-0.2-0.7-0.3-1.3-0.3-1.7c0-0.3,0.1-0.6,0.2-0.7c0.3-0.4,0.8-0.6,1.7-0.7c0,0,1.6-0.1,1.6-0.1v-0.1v-1.5h-13.8v1.6l0.1,0c2.7,0.3,3.5,0.6,4.9,4.9l8.3,27h2.4c0,0,7.8-23.3,7.8-23.6c0.4,1,8.6,23.5,8.6,23.5l0,0.1h2.4l0-0.1c4.7-15.6,8.5-26.6,8.5-26.7c1.7-4.6,2.1-4.8,5.2-5.1l0.1,0L169.2,137.6L169.2,137.6z M177.8,145.6c0,0.1-3.8,10.7-3.9,10.9h7.8C181.6,156.3,177.9,145.7,177.8,145.6L177.8,145.6z M190.6,164c1.7,4.6,2.5,4.8,5.3,5.1l0.1,0v1.6h-13.5v-1.6l1.5-0.2c0.9-0.1,1.4-0.3,1.6-0.6c0.1-0.1,0.1-0.3,0.1-0.5c0-0.4-0.1-0.8-0.3-1.5c-0.5-1.5-1.7-4.5-2.7-7.2h-9.3c-0.6,1.3-1.3,3.6-2,5.6l-0.3,0.8c-0.3,0.9-0.4,1.5-0.4,2c0,0.3,0.1,0.5,0.2,0.7c0.3,0.4,0.8,0.6,1.9,0.7l1.5,0.2v1.6h-11.4v-1.6l0.1,0c3.1-0.4,3.6-0.6,5.4-5.1l10.3-26.5l2.1-0.2l0.1,0l3.4,9.2L190.6,164z M208.1,152h1.9c4.5,0,7-2.2,7-6.2c0-5.6-4.8-6.1-6.3-6.1c-1.6,0-2.2,0.2-2.3,0.2c-0.4,0.2-0.4,1.1-0.4,2.2V152z M212.4,137.6c3.8,0,5.9,0.4,7.8,1.7c1.9,1.3,2.9,3.2,2.9,5.8c0,4.6-4.5,6.8-7,7.3c5.6,0.8,8.9,3.9,8.9,8.5c0,3.3-1.5,5.8-4.6,7.7c-2.2,1.3-5.7,2-9.7,2H198v-1.6l0.1,0c3.8-0.3,4.3-0.6,4.3-6.1v-17.7c0-5.5-0.4-5.8-4-6.1l-0.1,0v-1.6h0.1H212.4z M208.1,154v8.9c0,2.5,0.2,4.1,1,4.9c0.5,0.5,1.3,0.7,2.8,0.7c3.2,0,6.7-1.8,6.7-7c0-4.8-3.2-7.5-8.8-7.5H208.1z"
      />
    </svg>
  );
}

// "23" standalone glyph — same path as `<Standalone>` (canonical at
// `1. Claude Context/5. Official Logos/svg/components/Standalone_SVG.tsx`).
// Inlined here so the mark can share the PlaidIconMark architecture (single
// SVG with explicit centering math) instead of relying on flex-centering
// the SVG bounding box, which leaves the visual content sub-pixel off-center
// because the path's tight x-range (0..77 in a 0..78 viewBox) is biased left.
const TWENTY_THREE_PATH =
  "m33.182 42.718-3.65 9.68H0v-1.436a320 320 0 0 0 7.547-7.177 111 111 0 0 0 7.752-8.326q3.69-4.39 6.03-8.9 2.337-4.554 2.337-8.86 0-2.913-1.19-5.414-1.188-2.502-3.404-4.02-2.215-1.558-5.29-1.558-4.266 0-7.014 2.296Q4.06 11.3 2.707 15.197H1.395q.78-6.07 4.306-10.131 3.528-4.06 10.008-4.06 3.815 0 7.055 1.681 3.28 1.641 5.25 4.635 2.01 2.994 2.01 6.972 0 3.692-1.682 7.424a35.8 35.8 0 0 1-4.143 7.014q-2.46 3.28-4.922 5.906a699 699 0 0 0-5.578 6.153 92 92 0 0 1-5.824 5.947h13.084q2.83 0 4.717-.205 1.887-.246 3.322-1.067 1.436-.861 2.748-2.748zm41.542-6.972q0 5.824-2.748 9.72-2.707 3.897-7.219 5.865-4.512 1.97-9.967 1.97-1.353-.001-3.404-.206t-3.691-1.066q-1.6-.861-1.6-2.748 0-1.149.943-1.887.945-.738 2.01-.738 1.6 0 3.2.861 1.64.86 3.445 1.723 1.845.861 4.101.861 2.667 0 4.758-1.353a10.1 10.1 0 0 0 3.363-3.61 9.95 9.95 0 0 0 1.23-4.84q0-4.43-1.968-7.218-1.927-2.83-5.25-4.184-3.281-1.353-7.342-1.395v-1.189a14 14 0 0 0 5.62-1.928q2.583-1.599 4.142-4.101 1.6-2.544 1.6-5.702 0-3.609-2.256-6.029-2.215-2.42-5.989-2.42-3.157 0-5.537 1.764-2.38 1.722-4.06 4.389l-1.272-.575q1.435-3.034 3.159-5.455 1.763-2.42 4.265-3.814 2.502-1.436 6.153-1.436 3.035 0 5.7 1.19 2.667 1.148 4.307 3.445Q72.1 7.936 72.1 11.26q0 3.403-2.174 6.275-2.133 2.87-4.553 5.045 9.352 3.405 9.352 13.166";

function TwentyThreeStreetMark({ size = 56 }: { size?: number }) {
  // Midnight circle with the "23" glyph in Ivory. Path's visual content
  // spans (0..77, 1..53) → visual center at (38.5, 27). Scale 0.55 matches
  // the prior Standalone-at-height-26 size; translate places the visual
  // center exactly at (32, 32) — the circle center.
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="23 Street"
    >
      <circle cx="32" cy="32" r="32" fill="#121212" />
      <g transform="translate(10.825 17.15) scale(0.55)">
        <path d={TWENTY_THREE_PATH} fill="#EFECE7" />
      </g>
    </svg>
  );
}

// ─── Inline icons ───────────────────────────────────────────────────────────

// Path data extracted from the official Plaid logo on Wikimedia Commons
// (https://commons.wikimedia.org/wiki/File:Plaid_logo.svg). The full file's
// viewBox is 126×48: the icon (plaid-pattern cross) occupies x=0..48, the
// wordmark glyphs occupy x=55..126. We split into two variants below so
// the icon and wordmark can be used independently.

const PLAID_ICON_PATH =
  "M18.637 0L4.09 3.81.081 18.439l5.014 5.148L0 28.65l3.773 14.693 14.484 4.047 5.096-5.064 5.014 5.147 14.547-3.81 4.008-14.63-5.013-5.146 5.095-5.063L43.231 4.13 28.745.083l-5.094 5.063L18.637 0zM9.71 6.624l7.663-2.008 3.351 3.44-4.887 4.856L9.71 6.624zm16.822 1.478l3.405-3.383 7.63 2.132-6.227 6.187-4.808-4.936zM4.672 17.238l2.111-7.705 6.125 6.288-4.886 4.856-3.35-3.44zm29.547-1.243l6.227-6.189 1.986 7.74-3.404 3.384-4.809-4.935zm-15.502-.127l4.887-4.856 4.807 4.936-4.886 4.856-4.808-4.936zm-7.814 7.765l4.886-4.856 4.81 4.936-4.888 4.856-4.808-4.936zm15.503.127l4.886-4.856L36.1 23.84l-4.887 4.856-4.807-4.936zM4.57 29.927l3.406-3.385 4.807 4.937-6.225 6.186-1.988-7.738zm14.021 1.598l4.887-4.856 4.808 4.936-4.886 4.856-4.809-4.936zm15.502.128l4.887-4.856 3.351 3.439-2.11 7.705-6.128-6.288zm-24.656 8.97l6.226-6.189 4.81 4.936-3.406 3.385-7.63-2.133zm16.843-1.206l4.886-4.856 6.126 6.289-7.662 2.007-3.35-3.44z";

const PLAID_WORDMARK_PATH_1 =
  "M66.248 16.268c-1.057-.889-2.861-1.333-5.413-1.333h-5.756v17.788h4.304v-5.575h1.928c2.34 0 4.056-.515 5.148-1.546 1.23-1.155 1.849-2.693 1.849-4.613 0-1.991-.687-3.565-2.06-4.721m-5.044 6.855h-1.821V18.96h1.636c1.99 0 2.985.698 2.985 2.094 0 1.378-.934 2.068-2.8 2.068M75.673 14.934h-4.488v17.788h9.69v-4.026h-5.202zM89.668 14.934l-7.05 17.788h4.832l.924-2.586H94.5l.845 2.586h4.886l-7-17.788h-3.563zm-.053 11.601l1.849-6.08 1.82 6.08h-3.67z";

const PLAID_WORDMARK_PATH_2 =
  "M102.473 32.722h4.489V14.934h-4.489zM124.39 18.268a7.376 7.376 0 0 0-2.14-2.053c-1.355-.854-3.204-1.28-5.545-1.28h-5.914v17.787h6.918c2.5 0 4.506-.817 6.02-2.453 1.514-1.635 2.27-3.805 2.27-6.508 0-2.15-.537-3.981-1.61-5.493m-7.182 10.427h-1.927v-9.734h1.954c1.373 0 2.428.43 3.168 1.287.74.857 1.11 2.073 1.11 3.647 0 3.2-1.435 4.8-4.305 4.8";

function PlaidFullLogo({ height = 14 }: { height?: number }) {
  // Full Plaid logo (icon + wordmark). Aspect 126:48 ≈ 2.625:1. Renders in
  // currentColor so the parent controls the fill (defaults to text-black
  // on the modal's white sheet).
  const width = (height * 126) / 48;
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 126 48"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden
    >
      <g fill="currentColor">
        <path d={PLAID_WORDMARK_PATH_1} />
        <path d={PLAID_WORDMARK_PATH_2} />
        <path d={PLAID_ICON_PATH} />
      </g>
    </svg>
  );
}

function PlaidIconMark({ size = 56 }: { size?: number }) {
  // Plaid icon (plaid-pattern cross), white, on a black circle. Path bounds
  // are 47.004 × 47.473 (slightly non-square because the icon's outline is
  // tighter on x than y). Scale 0.875 → 41.13 × 41.54 in the 64-unit circle
  // viewBox. Translate by (64 - scaled)/2 on each axis to put the icon's
  // bounding-box center exactly at (32, 32) — the circle center.
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden
    >
      <circle cx="32" cy="32" r="32" fill="#000" />
      <g transform="translate(11.436 11.231) scale(0.875)">
        <path d={PLAID_ICON_PATH} fill="#fff" />
      </g>
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function BackArrowIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </svg>
  );
}
