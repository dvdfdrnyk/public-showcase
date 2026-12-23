// Brokerage connect widget.
//
// The original app used Plaid Link (`react-plaid-link`) against the card API:
//   - POST /portfolio/link-token     → the API mints a Plaid link_token
//   - Plaid Link (Plaid's hosted UI)  → returns a public_token
//   - POST /portfolio/exchange-token  → the API exchanges it for an
//     access_token, ingests holdings and reassesses the credit verdict. The
//     access_token never reaches the client; only the public_token does.
//
// This portfolio copy keeps that flow but never loads Plaid's script or calls
// Plaid. The mock Plaid sheet (`PlaidModal`) stands in for Plaid's hosted UI:
//   - Sample mode: the chosen sample brokerage is linked locally. No API.
//   - Live mode (local Docker stack): the API calls above still run, against
//     the card API's local Plaid stand-in, which returns sample holdings for
//     the chosen brokerage. The new verdict then arrives over SSE.
//
// On success the app navigates to the Card screen. A failed exchange returns
// to the connect button with a retry link, with no partial state (the API's
// exchange is transactional).
import { useCallback, useState } from "react";
import { API_BASE, authHeader } from "@/lib/apiConfig";
import { SAMPLE_DATA } from "@/lib/appMode";
import { useLinkedAccounts } from "@/lib/LinkedAccountsContext";
import { PlaidModal } from "@/components/PlaidModal";

// Connect prompt shown to unconnected users: the APR-drop value proposition.
export const CONNECT_PROMPT = "Connect a brokerage to drop your APR from ~30% to ~12%";

export interface PlaidConnectProps {
  /** Called after a successful connect; pages navigate to the Card screen. */
  onLinked: (itemId: string) => void;
  /** Optional class override for the trigger button. */
  className?: string;
  children?: React.ReactNode;
}

type ConnectState = "idle" | "fetching-token" | "open" | "exchanging" | "error";

const BUTTON_CLASS =
  "w-full h-11 rounded-sm border border-ivory/60 bg-transparent text-ivory font-ui text-sm font-medium tracking-wide disabled:opacity-50 transition-colors hover:border-ivory";

export function PlaidConnect({ onLinked, className, children }: PlaidConnectProps) {
  const [state, setState] = useState<ConnectState>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { linkAccount, refreshLinkedAccounts } = useLinkedAccounts();

  // Live mode asks the API for a link token before opening the sheet, as the
  // original did before opening Plaid Link.
  const start = useCallback(async () => {
    setErrorMessage(null);
    if (SAMPLE_DATA) {
      setState("open");
      return;
    }
    setState("fetching-token");
    try {
      const res = await fetch(`${API_BASE}/portfolio/link-token`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader() },
      });
      if (!res.ok) throw new Error(`link-token request failed (${res.status})`);
      setState("open");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not start the connection.");
      setState("error");
    }
  }, []);

  const complete = useCallback(
    async (accountId: string) => {
      if (SAMPLE_DATA) {
        linkAccount(accountId);
        setState("idle");
        onLinked("sample");
        return;
      }
      // Live mode: the sheet's choice becomes a stand-in public token, which
      // the API exchanges exactly as it would a real one.
      setState("exchanging");
      try {
        const res = await fetch(`${API_BASE}/portfolio/exchange-token`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeader() },
          body: JSON.stringify({ publicToken: `public-standin-${accountId}` }),
        });
        if (!res.ok) throw new Error(`exchange-token failed (${res.status})`);
        const { itemId } = (await res.json()) as { itemId: string };
        // Re-read /portfolio/accounts so the connected state shows without a
        // reload.
        await refreshLinkedAccounts();
        setState("idle");
        onLinked(itemId);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : "Connection could not be completed.");
        setState("error");
      }
    },
    [linkAccount, onLinked, refreshLinkedAccounts],
  );

  const busy = state === "fetching-token" || state === "exchanging";
  const label =
    state === "exchanging"
      ? "Connecting…"
      : state === "fetching-token"
        ? "Preparing…"
        : children ?? "Connect a brokerage";

  return (
    <div className="flex flex-col gap-2">
      <p className="font-ui text-xs text-stone">{CONNECT_PROMPT}</p>

      <button
        type="button"
        disabled={busy}
        onClick={() => void start()}
        className={className ?? BUTTON_CLASS}
      >
        {label}
      </button>

      {/* Retry link after a failure. */}
      {state === "error" && (
        <button
          type="button"
          onClick={() => void start()}
          className="font-ui text-xs text-silver underline underline-offset-2"
        >
          {errorMessage ? `${errorMessage} — Try again` : "Try again"}
        </button>
      )}

      <PlaidModal
        open={state === "open"}
        onClose={() => setState("idle")}
        onComplete={(id) => void complete(id)}
      />
    </div>
  );
}

export default PlaidConnect;
