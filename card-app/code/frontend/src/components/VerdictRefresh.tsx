// D-06 manual refresh affordance (Phase 08-08) — the THIRD re-assess trigger.
//
// D-06's three re-assessment triggers all re-enter the engine's assess() path:
//   1. connect (auto)        — PlaidConnect.onSuccess → exchange-token
//   2. Plaid holdings webhook (auto) — backend webhook handler (no frontend)
//   3. MANUAL refresh (THIS) — tap-to-refresh → POST /portfolio/refresh
//
// Handler:
//   1. Reads the linked itemId from LinkedAccountsContext. Hidden/disabled for
//      an unconnected user (nothing to refresh).
//   2. POST /portfolio/refresh { itemId } with the Authorization header — the
//      SAME re-assess path connect/webhook use. The backend refreshes holdings,
//      re-runs eligibility + assess, then publishes the verdict event AFTER the
//      tx commits → SSE push.
//   3. Invalidates the React-Query verdict query so the fresh verdict re-reads
//      (the SSE push also fires; either path surfaces the new values).
//   4. Handles the server-enforced 1-per-4h throttle (D-16#3/D-23): a 429
//      disables the button + shows a non-crashing "just refreshed" hint. The
//      client button is convenience only and cannot bypass the throttle
//      (T-08-26) — it never crashes or leaks rate-limit internals.
import { useCallback, useState } from "react";
import { RotateCw } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useLinkedAccounts } from "@/lib/LinkedAccountsContext";
import { verdictQueryKey } from "@/lib/useVerdict";
import { API_BASE, authHeader, getUserId } from "@/lib/apiConfig";

type RefreshState = "idle" | "refreshing" | "cooldown" | "error";

export function VerdictRefresh({ className }: { className?: string }) {
  const { primaryItemId, isConnected } = useLinkedAccounts();
  const queryClient = useQueryClient();
  const [state, setState] = useState<RefreshState>("idle");
  const [message, setMessage] = useState<string | null>(null);

  const onRefresh = useCallback(async () => {
    if (!primaryItemId) return;
    setState("refreshing");
    setMessage(null);
    try {
      const res = await fetch(`${API_BASE}/portfolio/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader() },
        body: JSON.stringify({ itemId: primaryItemId }),
      });
      if (res.status === 429) {
        // 1-per-4h throttle hit — non-crashing cooldown state, no internals leaked.
        setState("cooldown");
        setMessage("Just refreshed — try again shortly.");
        return;
      }
      if (!res.ok) throw new Error(`refresh failed (${res.status})`);
      // Re-read the verdict; the SSE push also surfaces it.
      await queryClient.invalidateQueries({
        queryKey: verdictQueryKey(getUserId()),
      });
      setState("idle");
    } catch (err) {
      setState("error");
      setMessage("Couldn't refresh — try again.");
    }
  }, [primaryItemId, queryClient]);

  // Unconnected user: nothing to refresh → hide the control entirely (Req per
  // Task 3: hidden/disabled when nothing is linked).
  if (!isConnected || !primaryItemId) return null;

  const busy = state === "refreshing";
  const disabled = busy || state === "cooldown";

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => void onRefresh()}
        disabled={disabled}
        aria-label="Refresh verdict"
        className={
          className ??
          "inline-flex items-center gap-1.5 font-ui text-xs text-stone disabled:opacity-50 transition-colors hover:text-ivory"
        }
      >
        <RotateCw
          size={14}
          strokeWidth={1.5}
          className={busy ? "animate-spin" : undefined}
        />
        {busy ? "Refreshing…" : "Refresh"}
      </button>
      {message && (
        <span className="font-ui text-[10px] text-stone">{message}</span>
      )}
    </div>
  );
}

export default VerdictRefresh;
