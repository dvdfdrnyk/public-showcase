import { motion } from "framer-motion";
import { type ReactNode } from "react";
import {
  Bell,
  Check,
  ChevronRight,
  FileText,
  HelpCircle,
  Scale,
  User,
} from "lucide-react";
import { LogOut } from "@/components/LogOut";
import { Shield } from "@/components/Shield";
import { StatusBar } from "@/components/ui/StatusBar";
import { TabBar } from "@/components/ui/TabBar";
import { CardGlyph } from "@/components/CardGlyph";
import userProfile from "@/lib/userProfile";
import { useDataSource, type DataSourceVersion } from "@/lib/DataSourceContext";
import { useCardScenario } from "@/lib/CardScenarioContext";
import { useLinkedAccounts } from "@/lib/LinkedAccountsContext";
import { usePortfolioData } from "@/lib/usePortfolioData";
import { CARD_PRESETS, buildCardScenario } from "@/lib/cardScenario";
import { clearActiveAccount } from "@/lib/apiConfig";

// Section icons render as direct component references instead of registry
// name strings, so the renderer doesn't depend on each glyph still being
// registered. Bell / FileText / HelpCircle / Scale / User are lucide
// passthroughs; Shield is the sanctioned standalone (svgrepo source). The slot
// is typed by the three props the rows pass, which both lucide's
// forwardRef-wrapped icons and a hand-rolled glyph accept (the same pattern as
// transferAccounts.ts).
type SectionIcon = (props: { size?: number; className?: string; strokeWidth?: number }) => ReactNode;

const settingsSections: { title: string; items: { id: string; label: string; description: string; icon: SectionIcon }[] }[] = [
  {
    title: "Account",
    items: [
      { id: "profile", label: "Profile", description: "Personal information", icon: User },
      { id: "notifications", label: "Notifications", description: "Alerts and updates", icon: Bell },
    ],
  },
  {
    title: "Security",
    items: [
      { id: "security", label: "Security", description: "Biometrics, passcode, devices", icon: Shield },
    ],
  },
  {
    title: "Documents",
    items: [
      { id: "documents", label: "Statements & Documents", description: "Account documents", icon: FileText },
    ],
  },
  {
    title: "Support",
    items: [
      { id: "help", label: "Help Center", description: "FAQs and support", icon: HelpCircle },
      { id: "legal", label: "Legal", description: "Terms, privacy, disclosures", icon: Scale },
    ],
  },
];

export default function Settings() {
  const { version, setVersion } = useDataSource();
  const { presetId, setPresetId } = useCardScenario();
  // The current credit line, so each preset can show the balance it sets.
  const { linkedIds, isConnected } = useLinkedAccounts();
  const { cardData } = usePortfolioData(linkedIds);

  const formatCurrency = (value: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
    }).format(value);

  // Each preset's label and the balance it sets on today's credit line.
  const cardPresets = CARD_PRESETS.map((preset) => {
    const { balance, utilization } = buildCardScenario(preset.id, cardData.creditLimit);
    const share =
      preset.utilization === null
        ? "The sample statement"
        : `${Math.round(preset.utilization * 100)}% of the credit line`;
    const figures = isConnected
      ? `${formatCurrency(balance)} of ${formatCurrency(cardData.creditLimit)} (${utilization.toFixed(1)}%)`
      : "No balance until a brokerage is linked";
    return {
      id: preset.id,
      label: preset.utilization === null ? preset.label : `${preset.label} · ${Math.round(preset.utilization * 100)}%`,
      description: `${share} · ${figures}`,
    };
  });

  // Sign out: clear the persisted demo account selection, then full-reload back
  // to the account picker so no stale token/data carries across the switch.
  const handleSignOut = () => {
    clearActiveAccount();
    window.location.assign("/");
  };

  const dataSources: { id: DataSourceVersion; label: string; description: string }[] = [
    { id: "v1", label: "v1 — Yahoo daily", description: "portfolio-history.csv · ~$128k portfolio · 502 trading days · static LTV" },
    { id: "v2", label: "v2 — SBLOC sim", description: "portfolio-history-v2.csv · ~$533k portfolio · 40 days · sim-emitted credit + VaR" },
  ];

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.04 } }
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 12 },
    visible: { opacity: 1, y: 0, transition: { duration: 0.4 } }
  };

  return (
    <div className="h-svh bg-background flex flex-col overflow-hidden">
      <StatusBar />

      <main className="flex-1 overflow-y-auto overscroll-contain pb-24">
      <motion.div
        variants={containerVariants}
        initial="hidden"
        animate="visible"
        className="px-5 pt-2"
      >
        {/* Profile Card */}
        <motion.div variants={itemVariants} className="standard-card py-5 mb-6">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-full bg-charcoal flex items-center justify-center">
              <span className="text-lg font-medium text-foreground">{userProfile.initials}</span>
            </div>
            <div>
              <p className="font-medium">{userProfile.fullName}</p>
              <p className="text-sm text-stone">Member since {userProfile.memberSince}</p>
            </div>
          </div>
        </motion.div>

        {/* Settings Sections */}
        {settingsSections.map((section) => (
          <motion.div key={section.title} variants={itemVariants} className="mb-6">
            <h2 className="font-section text-xs mb-3">
              {section.title}
            </h2>
            <div className="standard-card p-0 overflow-hidden">
              {section.items.map((item) => (
                <button key={item.id} className="standard-list-item w-full">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-charcoal flex items-center justify-center">
                      <item.icon size={16} className="text-silver" strokeWidth={1.5} />
                    </div>
                    <div className="text-left">
                      <p className="text-sm font-medium">{item.label}</p>
                      <p className="text-xs text-stone">{item.description}</p>
                    </div>
                  </div>
                  <ChevronRight size={18} className="text-stone" />
                </button>
              ))}
            </div>
          </motion.div>
        ))}

        {/* Developer — data-source toggle and card utilization presets. The
            data source switches every linked-portfolio number across the app
            between the two CSVs; the preset rebuilds every card figure
            (balance, statements, activity, minimum due, cashback) at a share
            of the credit line. Both persist to localStorage so reloads honor
            the choice. */}
        <motion.div variants={itemVariants} className="mb-6">
          <h2 className="font-section text-xs mb-3">Developer</h2>
          <div className="standard-card py-5 mb-3">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-9 h-9 rounded-full bg-charcoal flex items-center justify-center">
                <FileText size={16} className="text-silver" strokeWidth={1.5} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium">Data source</p>
                <p className="text-xs text-stone">
                  Switch portfolio history feed
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              {dataSources.map((src) => {
                const active = version === src.id;
                return (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => setVersion(src.id)}
                    aria-pressed={active}
                    className={`w-full text-left rounded-lg p-3 border transition-colors ${
                      active
                        ? "bg-charcoal border-ivory/30"
                        : "bg-transparent border-ash hover:border-stone"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium">{src.label}</p>
                      {active && (
                        <Check
                          size={14}
                          className="text-foreground flex-shrink-0"
                          strokeWidth={2}
                        />
                      )}
                    </div>
                    <p className="text-[11px] text-stone mt-1 leading-relaxed">
                      {src.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="standard-card py-5">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-9 h-9 rounded-full bg-charcoal flex items-center justify-center">
                <CardGlyph size={14} className="text-silver" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium">Card utilization</p>
                <p className="text-xs text-stone">
                  Sets the card balance as a share of the credit line. The
                  statements, activity, minimum due and cashback follow, on
                  every screen.
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              {cardPresets.map((preset) => {
                const active = presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setPresetId(preset.id)}
                    aria-pressed={active}
                    className={`w-full text-left rounded-lg p-3 border transition-colors ${
                      active
                        ? "bg-charcoal border-ivory/30"
                        : "bg-transparent border-ash hover:border-stone"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium">{preset.label}</p>
                      {active && (
                        <Check
                          size={14}
                          className="text-foreground flex-shrink-0"
                          strokeWidth={2}
                        />
                      )}
                    </div>
                    <p className="text-[11px] text-stone mt-1 leading-relaxed">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </motion.div>

        {/* Card Account */}
        <motion.div variants={itemVariants} className="mb-6">
          <h2 className="font-section text-xs mb-3">Card Account</h2>
          <div className="standard-card py-5">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-stone">Annual fee</span>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">None</span>
                  <Check size={14} className="text-foreground" strokeWidth={2} />
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-stone">Facility maintenance fee</span>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">Waived this cycle</span>
                  <div className="w-2 h-2 rounded-full bg-foreground" />
                </div>
              </div>
            </div>
            <p className="text-[10px] text-stone leading-relaxed mt-4 pt-3 border-t border-ash">
              Like a securities-backed line of credit, a small maintenance fee applies when the facility sits idle. Use the card and it disappears.
            </p>
          </div>
        </motion.div>

        {/* Sign Out */}
        <motion.div variants={itemVariants}>
          <button
            onClick={handleSignOut}
            className="w-full flex items-center justify-center gap-2 py-4 text-stone hover:text-foreground transition-colors"
          >
            <LogOut size={18} strokeWidth={1.5} />
            <span className="font-medium">Sign Out</span>
          </button>
        </motion.div>

        {/* Version footer.
            "23 STREET" is rendered as text here per visual_identity.md scope
            clarification — when the brand name appears as a legal entity in
            running prose, it stays typeset; the Wordmark_SVG is only for
            wordmark-as-designed-element placements (navbar, footer brand area). */}
        <motion.div variants={itemVariants} className="text-center mt-8 mb-4">
          <p className="text-xs text-stone">The Standard Card v1.0.0</p>
          <p className="text-[10px] text-stone mt-1">© 2026 23 STREET Sample Co. All rights reserved.</p>
        </motion.div>
      </motion.div>
      </main>

      <TabBar />
    </div>
  );
}
