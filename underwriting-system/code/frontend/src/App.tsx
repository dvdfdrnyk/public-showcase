import { useEffect, useRef } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  NavLink,
  useNavigate,
  useParams,
} from "react-router-dom";
import { toast } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { ScrollToTop } from "@/components/ScrollToTop";
import { SelectedDealProvider, useDealTabs, DEFAULT_SECTION } from "@/lib/selectedDeal";
import { LenderTabsProvider, useLenderTabsStore, LENDER_DEFAULT_SECTION } from "@/lib/selectedLender";
import { EntityQuickSwitcher } from "@/components/EntityQuickSwitcher";
import { isLiveMode, useDataSource } from "@/lib/dataSource";
import { hasAuth, clearToken } from "@/lib/apiConfig";
import { fetchSettings, fetchWorkerHealth } from "@/lib/api";
import { useCurrentRole } from "@/lib/role";
import { Wordmark } from "@/components/Wordmark";

import Login from "@/screens/Login";
import Dashboard from "@/screens/Dashboard";
import Deals from "@/screens/Deals";
import NewDeal from "@/screens/NewDeal";
import DealProcessing from "@/screens/DealProcessing";
import MerchantProfile from "@/screens/MerchantProfile";
import ReviewSend from "@/screens/ReviewSend";
import Tracking from "@/screens/Tracking";
import Closing from "@/screens/Closing";
import Lenders from "@/screens/Lenders";
import LenderCriteria from "@/screens/LenderCriteria";
import LenderUpload from "@/screens/LenderUpload";
import NewLender from "@/screens/NewLender";
import Commissions from "@/screens/Commissions";
import Settings from "@/screens/Settings";

/*
  Standard Underwriting System — app shell.

  Rebuilt to the "23 STREET Design System V2" design handoff (project/app/app.jsx):
  a 232px grouped sidebar (Overview / Deal file / Desk) with the SVG wordmark, an
  "Encrypted Underwriting" eyebrow, and an account footer. The design's single-page
  go(id) router is expressed here as React Router routes so deep links + the live auth
  guard keep working. Matching now lives INSIDE the Underwriting screen (the design drops
  the standalone Matches nav item), so there is no /deals/matches route.

  Providers: QueryClientProvider -> TooltipProvider -> BrowserRouter (+ Sonner toasts +
  ScrollToTop + SelectedDealProvider). Screens read seed first, then the live API behind
  the single VITE_SUS_DATA_SOURCE switch (D-01, dataSource.ts). Tokens + primitives live
  in src/index.css + src/components/sus.tsx.
*/

const queryClient = new QueryClient();

/** Height of the archived-copy bar, which the app shell leaves room for. */
const ARCHIVE_BAR_HEIGHT = 28;

/**
 * Archived-copy bar. Fixed to the bottom of the viewport on every screen, so it is visible at all
 * times; the shell's height leaves room for it. In seed mode (the hosted demo) it also says that
 * the data is sample data and that nothing is sent.
 */
function ArchiveBar() {
  return (
    <div
      role="note"
      style={{
        position: "fixed",
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 90,
        height: ARCHIVE_BAR_HEIGHT,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "0 16px",
        borderTop: "1px solid var(--ash)",
        background: "var(--midnight)",
        pointerEvents: "none",
      }}
    >
      <p
        style={{
          margin: 0,
          fontSize: 10,
          letterSpacing: "0.15em",
          textTransform: "uppercase",
          color: "var(--stone)",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        Archived portfolio copy of the 23 Street underwriting system. 23 Street is no longer
        operating.{isLiveMode() ? null : " Sample data only: nothing is sent."}
      </p>
    </div>
  );
}

interface NavItem {
  to: string;
  label: string;
  end?: boolean;
}
interface NavGroup {
  section: string;
  items: NavItem[];
}

// Nav order + labels mirror the design (app.jsx SUS_NAV). The nav overhaul removed the redundant
// "Deal file" group: the five per-deal sections now live ONLY on the deal-file sub-nav inside
// DealFrame, reached through the deal tab strip. The sidebar is app-level navigation only:
// where you ARE in the app (Overview + Desk); the tab strip is which deals are open; the section
// sub-nav is where you are within a deal. Three distinct, non-overlapping levels.
const NAV_GROUPS: NavGroup[] = [
  {
    section: "Overview",
    items: [
      { to: "/dashboard", label: "Dashboard" },
      { to: "/deals", label: "Deals", end: true },
      { to: "/deals/new", label: "New deal" },
    ],
  },
  {
    section: "Desk",
    items: [
      { to: "/lenders", label: "Lenders", end: true },
      { to: "/lenders/new", label: "New lender" },
      { to: "/commissions", label: "Commissions" },
      { to: "/settings", label: "Settings" },
    ],
  },
];

/**
 * The sidebar account footer. Reads the current role (JWT in live mode, admin in seed)
 * and the brokerage identity from the settings view-model — a real name + org from live
 * data, with graceful fallbacks for a fresh/empty org.
 */
function AccountFooter() {
  const navigate = useNavigate();
  const role = useCurrentRole();
  const { data } = useDataSource("settings", fetchSettings);
  const roleLabel = role === "admin" ? "Admin" : "Broker";
  const team = data?.team ?? [];
  const me =
    team.find((t) => (role === "admin" ? t.role === "Admin" : t.role === "Rep")) ?? team[0];
  const name = me?.name ?? "Account";
  const org = data?.sendingIdentity?.displayName ?? "Standard";

  // Sign out: drop the persisted JWT, then route to /login (the guard would force it
  // anyway once hasAuth() is false, but the explicit navigate keeps it SPA-smooth).
  function signOut() {
    clearToken();
    navigate("/login", { replace: true });
  }

  return (
    <div style={{ marginTop: "auto", padding: "20px 24px", borderTop: "1px solid var(--ash)" }}>
      <div style={{ fontSize: 12, color: "var(--silver)" }}>{name}</div>
      <div style={{ fontSize: 11, color: "var(--stone)", marginTop: 2 }}>
        {roleLabel} · {org}
      </div>
      {/* Live mode only — seed mode is unauthenticated, so there is nothing to sign out of. */}
      {isLiveMode() ? (
        <button type="button" onClick={signOut} className="account-signout">
          Sign out
        </button>
      ) : null}
    </div>
  );
}

function Sidebar() {
  return (
    <aside
      style={{
        borderRight: "1px solid var(--smoke)",
        display: "flex",
        flexDirection: "column",
        overflowY: "auto",
        background: "var(--midnight)",
      }}
    >
      <div style={{ padding: "28px 24px 8px", color: "var(--ivory)" }}>
        <Wordmark height={16} />
        <div className="eyebrow" style={{ marginTop: 12, fontSize: 10 }}>
          Encrypted Underwriting
        </div>
      </div>
      <nav style={{ display: "flex", flexDirection: "column", gap: 4, paddingBottom: 24 }}>
        {NAV_GROUPS.map((group) => (
          <div key={group.section} style={{ display: "flex", flexDirection: "column" }}>
            <div
              className="eyebrow"
              style={{ padding: "22px 24px 8px", fontSize: 10, color: "var(--smoke)", letterSpacing: "0.22em" }}
            >
              <span style={{ color: "var(--stone)", opacity: 0.7 }}>{group.section}</span>
            </div>
            {group.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => "nav-item" + (isActive ? " active" : "")}
              >
                {item.label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <AccountFooter />
    </aside>
  );
}

/**
 * App-wide parse-worker watcher (the worker-control feature). Polls /worker/health on the SAME query
 * key as the Settings card (react-query dedupes), and fires an app-wide toast when the worker stops
 * responding or recovers — so a broker on any screen learns the parser went down without sitting on
 * Settings. Live + authed only; fails soft when the endpoint is absent (deployed env -> query error
 * -> no data -> no toast). Renders nothing.
 */
function WorkerHealthWatcher() {
  const prev = useRef<string | null>(null);
  const { data } = useQuery({
    queryKey: ["worker-health"],
    queryFn: fetchWorkerHealth,
    refetchInterval: 8000,
    enabled: isLiveMode() && hasAuth(),
    retry: false,
  });

  useEffect(() => {
    if (!data) return;
    const was = prev.current;
    const now = data.status;
    if (was && was !== now) {
      if (was === "running" && now !== "running") {
        toast.error(
          "Parse worker is not responding. Auto-restart will recover it, or restart from Settings.",
        );
      } else if (was !== "running" && now === "running") {
        toast.success("Parse worker recovered.");
      }
    }
    prev.current = now;
  }, [data]);

  return null;
}

/**
 * The bare /deals/:dealId entry: redirect to the deal's last-visited section (persisted per deal),
 * defaulting to Underwriting. Keeps deep links like /deals/<id> landing somewhere sensible.
 */
function DealIndexRedirect() {
  const { dealId } = useParams();
  const { lastSection } = useDealTabs();
  const section = (dealId && lastSection[dealId]) || DEFAULT_SECTION;
  return <Navigate to={`/deals/${dealId}/${section}`} replace />;
}

/**
 * The bare /lenders/:lenderId entry: redirect to the lender's last-visited section (persisted per
 * lender), defaulting to Criteria. The lender twin of DealIndexRedirect.
 */
function LenderIndexRedirect() {
  const { lenderId } = useParams();
  const { lastSection } = useLenderTabsStore();
  const section = (lenderId && lastSection[lenderId]) || LENDER_DEFAULT_SECTION;
  return <Navigate to={`/lenders/${lenderId}/${section}`} replace />;
}

function Shell() {
  // Light auth guard (live mode only): no broker JWT -> sign-in. Seed mode is unauthenticated by
  // design (the visual sweep). The API also re-checks the bearer server-side, so this is a
  // convenience redirect, never the sole control.
  if (isLiveMode() && !hasAuth()) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "232px 1fr",
        height: `calc(100vh - ${ARCHIVE_BAR_HEIGHT}px)`,
        maxWidth: "100vw",
        overflow: "hidden",
      }}
    >
      <WorkerHealthWatcher />
      <EntityQuickSwitcher />
      <Sidebar />
      <main
        id="app-main"
        // overscrollBehavior: "none" stops the elastic rubber-band that let you drag/bounce past the
        // content into empty space at the bottom of a page (and prevents scroll-chaining). The single
        // app scroll region lives here, so this covers every route (New deal, deal file, etc.).
        style={{ overflowY: "scroll", overscrollBehavior: "none", scrollbarGutter: "stable", background: "var(--midnight)" }}
      >
        <div style={{ maxWidth: 1600, margin: "0 auto", padding: "16px 32px 64px" }}>
          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/deals" element={<Deals />} />
            <Route path="/deals/new" element={<NewDeal />} />
            {/* URL-encoded deal file: each deal+section is addressable, bookmarkable, and
                browser back/forward switches deals. The bare /deals/:dealId redirects to the
                deal's last-visited section (or Underwriting). Static "new" outranks :dealId. */}
            <Route path="/deals/:dealId" element={<DealIndexRedirect />} />
            <Route path="/deals/:dealId/profile" element={<MerchantProfile />} />
            <Route path="/deals/:dealId/processing" element={<DealProcessing />} />
            <Route path="/deals/:dealId/review" element={<ReviewSend />} />
            <Route path="/deals/:dealId/tracking" element={<Tracking />} />
            <Route path="/deals/:dealId/closing" element={<Closing />} />
            <Route path="/lenders" element={<Lenders />} />
            {/* URL-encoded lender file (mirrors the deal file): each lender+section is addressable,
                bookmarkable, and the tab strip persists. Static "new" outranks :lenderId. */}
            <Route path="/lenders/new" element={<NewLender />} />
            <Route path="/lenders/:lenderId" element={<LenderIndexRedirect />} />
            <Route path="/lenders/:lenderId/criteria" element={<LenderCriteria />} />
            <Route path="/lenders/:lenderId/upload" element={<LenderUpload />} />
            <Route path="/commissions" element={<Commissions />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </div>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Sonner />
        <div className="dark" style={{ height: "100%" }}>
          <BrowserRouter>
            <ScrollToTop />
            <SelectedDealProvider>
              <LenderTabsProvider>
                <Routes>
                  {/* Seed mode has no API to sign in to, so /login goes straight to the
                      dashboard and the sign-in form never posts anywhere. */}
                  <Route
                    path="/login"
                    element={isLiveMode() ? <Login /> : <Navigate to="/dashboard" replace />}
                  />
                  <Route path="/*" element={<Shell />} />
                </Routes>
              </LenderTabsProvider>
            </SelectedDealProvider>
          </BrowserRouter>
          <ArchiveBar />
        </div>
      </TooltipProvider>
    </QueryClientProvider>
  );
}
