// Sign-in. Sample mode shows the Face ID screen (SignInFaceId.tsx); live mode
// (the local Docker stack) shows the demo account picker below.
//
// Demo login = account picker.
//
// The standard-card app holds ONE cardholder bearer token at a time. For the
// demo this page replaces a real auth screen with a temporary, demo-only panel
// that lets the presenter choose WHICH seeded roster user to view (mirrors the
// dev/ops monitor's overview list). Selecting an account persists it
// (apiConfig.setActiveAccount → localStorage) and FULL-RELOADS into the app so
// every data hook, the linked-accounts context, and the verdict SSE refetch
// under the new token cleanly. Settings → Sign Out clears the selection and
// returns here.

import { motion } from "framer-motion";
import { ChevronRight } from "lucide-react";
import { StatusBar } from "@/components/ui/StatusBar";
import Wordmark from "@/components/Wordmark";
import {
  DEMO_ACCOUNTS,
  tokenForUser,
  type DemoConnection,
} from "@/lib/demoAccounts";
import { getUserId, setActiveAccount } from "@/lib/apiConfig";
import { SAMPLE_DATA } from "@/lib/appMode";
import SignInFaceId from "./SignInFaceId";

const CONNECTION_STYLE: Record<
  DemoConnection,
  { dot: string; label: string; labelClass: string }
> = {
  connected: { dot: "bg-emerald-400", label: "connected", labelClass: "text-emerald-400/90" },
  unconnected: { dot: "bg-stone", label: "unconnected", labelClass: "text-stone" },
  ineligible: { dot: "bg-amber-400", label: "ineligible", labelClass: "text-amber-400/90" },
};

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.05, delayChildren: 0.1 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.35, ease: "easeOut" as const } },
};

export default function SignIn() {
  return SAMPLE_DATA ? <SignInFaceId /> : <AccountPickerSignIn />;
}

function AccountPickerSignIn() {
  const currentUserId = getUserId();

  const handleSelect = (userId: string) => {
    setActiveAccount(tokenForUser(userId), userId);
    // Full reload so React Query / LinkedAccountsContext / the verdict SSE all
    // re-initialise under the newly-selected cardholder token.
    window.location.assign("/dashboard");
  };

  return (
    <div className="h-svh bg-background flex flex-col overflow-hidden">
      <StatusBar />

      <main className="flex-1 overflow-y-auto overscroll-contain px-5 pt-4 pb-10">
        {/* Brand + demo header */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: "easeOut" }}
          className="text-center mt-6 mb-8"
        >
          <Wordmark height={26} className="text-foreground mb-4 mx-auto" />
          <div className="inline-flex items-center gap-2 rounded-full border border-ash bg-charcoal px-3 py-1">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            <span className="font-ui text-[10px] tracking-[0.14em] uppercase text-stone">
              Demo · choose an account
            </span>
          </div>
        </motion.div>

        {/* Account list */}
        <motion.div
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="flex flex-col gap-2.5 max-w-md mx-auto"
        >
          {DEMO_ACCOUNTS.map((acct) => {
            const conn = CONNECTION_STYLE[acct.connection];
            const isCurrent = acct.userId === currentUserId;
            return (
              <motion.button
                key={acct.userId}
                variants={itemVariants}
                onClick={() => handleSelect(acct.userId)}
                className={`w-full text-left rounded-xl border bg-charcoal px-4 py-3.5 transition-colors ${
                  isCurrent
                    ? "border-ivory/40"
                    : "border-ash hover:border-stone"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-foreground truncate">
                        {acct.label}
                      </p>
                      {isCurrent && (
                        <span className="font-ui text-[9px] tracking-[0.12em] uppercase text-stone border border-ash rounded px-1.5 py-0.5">
                          current
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[11px] text-stone mt-0.5 truncate">
                      {acct.userId}
                    </p>
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <span className={`w-1.5 h-1.5 rounded-full ${conn.dot}`} />
                      <span className={`text-[11px] ${conn.labelClass}`}>
                        {conn.label}
                      </span>
                      <span className="text-[11px] text-stone">· {acct.hint}</span>
                    </div>
                  </div>
                  <ChevronRight size={18} className="text-stone flex-shrink-0" />
                </div>
              </motion.button>
            );
          })}
        </motion.div>

        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.5 }}
          className="text-center text-[11px] text-stone mt-6 max-w-md mx-auto leading-relaxed"
        >
          Demo-only account selector. To see the live Plaid connect flow, choose{" "}
          <span className="text-foreground">Unconnected</span> and link a brokerage
          from inside the app.
        </motion.p>
      </main>

      {/* Footer */}
      <div className="pb-10 text-center">
        <p className="standard-label-sm">© 2026 23 STREET Sample Co. All rights reserved.</p>
      </div>
    </div>
  );
}
