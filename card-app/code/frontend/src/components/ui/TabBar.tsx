import { useLocation, useNavigate } from "react-router-dom";
import {
  HomeSelect, HomeDeselect,
  CardSelect, CardDeselect,
  InvestSelect, InvestDeselect,
  SettingsSelect, SettingsDeselect,
} from "@/components/TabIcons";

const tabs = [
  { id: "dashboard", label: "Dashboard", IconActive: HomeSelect,    IconInactive: HomeDeselect,     path: "/dashboard", iconSize: 22 },
  { id: "card",     label: "Card",      IconActive: CardSelect,     IconInactive: CardDeselect,     path: "/card",     iconSize: 26 },
  { id: "invest",   label: "Portfolio", IconActive: InvestSelect,   IconInactive: InvestDeselect,   path: "/invest",   iconSize: 22 },
  { id: "settings", label: "Settings",  IconActive: SettingsSelect, IconInactive: SettingsDeselect, path: "/settings", iconSize: 22 },
];

export function TabBar() {
  const location = useLocation();
  const navigate = useNavigate();

  const currentPath = location.pathname;

  // TabBar — active Ivory / inactive Stone treatment per visual_identity.md.
  // TabIcons.tsx hardcodes fill="white" (sanctioned-glyph SVGs); icon
  // dimming for inactive state uses opacity since the glyphs don't honor
  // currentColor. Label colors honor the spec via text tokens directly.
  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-background/95 backdrop-blur-md border-t border-smoke z-50">
      <div className="flex items-center justify-around px-2 pb-6 pt-2">
        {tabs.map((tab) => {
          const isActive = currentPath === tab.path ||
            (tab.path === "/dashboard" && currentPath === "/");
          const Icon = isActive ? tab.IconActive : tab.IconInactive;

          return (
            <button
              key={tab.id}
              onClick={() => navigate(tab.path)}
              className="group relative flex flex-col items-center gap-1 px-4 py-2 min-w-[64px]"
            >
              <div className="relative">
                <Icon
                  size={tab.iconSize}
                  className={`transition-opacity duration-200 ${
                    isActive ? "opacity-100" : "opacity-50 group-hover:opacity-100"
                  }`}
                />
              </div>
              <span
                className={`font-ui text-[10px] font-medium uppercase tracking-[0.2em] transition-colors duration-200 ${
                  isActive ? "text-foreground" : "text-stone group-hover:text-foreground"
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
