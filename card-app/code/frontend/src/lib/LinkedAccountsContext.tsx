// Linked-accounts state (Phase 08-08: real Plaid flow).
//
// History: this was a pure mock — `linkAccount(id)` just pushed an id onto a
// local `linkedIds` array to drive which mock brokerages contribute to the
// (mock) portfolio totals. Phase 08-08 replaces the CONNECT MECHANISM with the
// real Plaid Link flow (server link-token → Plaid Link → server exchange-token),
// while PRESERVING the public context shape (`isLinked` / `linkedIds`) so the
// existing mock-driven consumers (Invest, Dashboard) keep working unchanged
// (D-01 reuses this plumbing).
//
// What's NEW for the live path:
//   - `linkedItemIds` / `primaryItemId`: the real Plaid `item_id`(s) the
//     cardholder has linked, sourced from `GET /portfolio/accounts`. Task 3's
//     manual-refresh affordance (VerdictRefresh) needs an `itemId` to call
//     `POST /portfolio/refresh`.
//   - `refreshLinkedAccounts()`: re-reads `/portfolio/accounts` so the context
//     reflects a just-completed exchange (called from PlaidConnect.onLinked).
//   - `isConnected`: whether the cardholder has at least one live Plaid item
//     (drives the D-05 unconnected prompt vs the connected display).
//
// The mock `linkAccount`/`unlinkAccount` + `linkedIds` array are RETAINED for
// the still-mock chart/positions plumbing (D-07: identity/visualisation only —
// verdict/portfolio VALUES come from the engine API via useVerdict).
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { API_BASE, authHeader, getBearerToken } from "@/lib/apiConfig";
import { SAMPLE_DATA } from "@/lib/appMode";

// Mock default: the demo's visual plumbing opens with Brokerage A "linked" so
// the chart/positions render. This is identity/visualisation only (D-07) and is
// independent of the real Plaid connection state below.
const DEFAULT_LINKED_IDS = ["1"];

// One real investment account inside a linked item (Step-2 accountsSnapshot,
// investment-filtered server-side by GET /portfolio/accounts).
export interface RealAccount {
  accountId: string;
  name: string | null;
  officialName: string | null;
  mask: string | null;
  type: string;
  subtype: string | null;
  currentBalance: number | null;
  availableBalance: number | null;
  isoCurrencyCode: string | null;
}

export interface LinkedAccount {
  itemId: string;
  institutionName: string | null;
  status: string;
  /** Real investment accounts on this item (name/mask/balance). */
  accounts: RealAccount[];
}

// Flattened per-account view for the Invest breakdown — pairs each real account
// with its institution so the UI can render "First Platypus Bank · Brokerage
// Account •••• 4021" with a real balance.
export interface InvestmentAccountView {
  itemId: string;
  institutionName: string | null;
  name: string;
  mask: string | null;
  subtype: string | null;
  balance: number | null;
}

interface LinkedAccountsContextValue {
  // ── Preserved public shape (mock visual plumbing — D-01) ──
  linkedIds: string[];
  isLinked: (id: string) => boolean;
  linkAccount: (id: string) => void;
  unlinkAccount: (id: string) => void;
  // ── NEW live Plaid state (08-08) ──
  /** Whether the cardholder has at least one live Plaid item. */
  isConnected: boolean;
  /** Real Plaid item_ids the cardholder has linked (from GET /portfolio/accounts). */
  linkedItemIds: string[];
  /** The first/primary linked item_id, or null — Task 3 manual refresh target. */
  primaryItemId: string | null;
  /** Full linked-account metadata. */
  linkedAccounts: LinkedAccount[];
  /** Real investment accounts across all linked items, flattened for display. */
  investmentAccounts: InvestmentAccountView[];
  /** Re-read /portfolio/accounts (call after a successful exchange). */
  refreshLinkedAccounts: () => Promise<void>;
}

const LinkedAccountsContext = createContext<LinkedAccountsContextValue | null>(
  null,
);

export function LinkedAccountsProvider({ children }: { children: ReactNode }) {
  // Mock visual plumbing (preserved).
  const [linkedIds, setLinkedIds] = useState<string[]>(DEFAULT_LINKED_IDS);
  // Live Plaid connection state.
  const [accounts, setAccounts] = useState<LinkedAccount[]>([]);

  const isLinked = useCallback(
    (id: string) => linkedIds.includes(id),
    [linkedIds],
  );

  const linkAccount = useCallback((id: string) => {
    setLinkedIds(prev => (prev.includes(id) ? prev : [...prev, id].sort()));
  }, []);

  const unlinkAccount = useCallback((id: string) => {
    setLinkedIds(prev => prev.filter(x => x !== id));
  }, []);

  // Real flow: read the cardholder's live Plaid items from the backend.
  // Sends the bearer in the Authorization header (08-03). Gracefully no-ops if
  // no token is configured (e.g. pure-mock demo session) so the app never
  // crashes when the API isn't wired (D-09 graceful degradation).
  const refreshLinkedAccounts = useCallback(async () => {
    if (!getBearerToken()) return;
    try {
      const res = await fetch(`${API_BASE}/portfolio/accounts`, {
        headers: { ...authHeader() },
      });
      if (!res.ok) return;
      const rows = (await res.json()) as Array<{
        itemId: string;
        institutionName: string | null;
        status: string;
        accounts?: RealAccount[];
      }>;
      setAccounts(
        rows.map(r => ({
          itemId: r.itemId,
          institutionName: r.institutionName,
          status: r.status,
          accounts: r.accounts ?? [],
        })),
      );
    } catch {
      // Network/parse failure → leave accounts as-is (no crash).
    }
  }, []);

  // Load the live linked accounts once on mount (when a token is present).
  useEffect(() => {
    void refreshLinkedAccounts();
  }, [refreshLinkedAccounts]);

  const linkedItemIds = useMemo(
    () => accounts.filter(a => a.status === "active").map(a => a.itemId),
    [accounts],
  );

  // Flatten every active item's real investment accounts into per-account rows
  // for the Invest breakdown (institution + account name/mask/balance).
  const investmentAccounts = useMemo<InvestmentAccountView[]>(
    () =>
      accounts
        .filter(a => a.status === "active")
        .flatMap(item =>
          item.accounts.map(acct => ({
            itemId: item.itemId,
            institutionName: item.institutionName,
            name: acct.name ?? acct.officialName ?? "Account",
            mask: acct.mask,
            subtype: acct.subtype,
            balance: acct.currentBalance,
          })),
        ),
    [accounts],
  );

  const value = useMemo(
    () => ({
      linkedIds,
      isLinked,
      linkAccount,
      unlinkAccount,
      // Sample mode has no API, so "connected" follows the sample brokerages
      // linked in the mock Plaid sheet (Brokerage A is linked from the start).
      isConnected: SAMPLE_DATA ? linkedIds.length > 0 : linkedItemIds.length > 0,
      linkedItemIds,
      primaryItemId: linkedItemIds[0] ?? null,
      linkedAccounts: accounts,
      investmentAccounts,
      refreshLinkedAccounts,
    }),
    [
      linkedIds,
      isLinked,
      linkAccount,
      unlinkAccount,
      linkedItemIds,
      accounts,
      investmentAccounts,
      refreshLinkedAccounts,
    ],
  );

  return (
    <LinkedAccountsContext.Provider value={value}>
      {children}
    </LinkedAccountsContext.Provider>
  );
}

export function useLinkedAccounts() {
  const ctx = useContext(LinkedAccountsContext);
  if (!ctx) {
    throw new Error(
      "useLinkedAccounts must be used within a LinkedAccountsProvider",
    );
  }
  return ctx;
}
