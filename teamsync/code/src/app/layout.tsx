import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./inter-fallback.css";
import AppShell from "@/components/AppShell";
import ServiceWorkerUpdater from "@/components/ServiceWorkerUpdater";
import DemoBanner from "@/components/demo/DemoBanner";
import DemoToasts from "@/components/demo/DemoToasts";
import MotionProvider from "@/components/MotionProvider";
import { DEMO_COOKIE_SCRIPT, isDemoMode } from "@/lib/demo";
import { VIEW_MODE_SCRIPT, displayFontScript, splitFontFamily } from "@/lib/head-scripts";

// Fonts are self-hosted from the @fontsource packages (Latin subset), so neither
// the build nor a visitor's browser ever calls a font CDN.
const playfairDisplay = localFont({
  variable: "--font-display",
  src: "../../node_modules/@fontsource/playfair-display/files/playfair-display-latin-400-normal.woff2",
  weight: "400",
  style: "normal",
});

const inter = localFont({
  variable: "--font-inter",
  src: "../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  // D1 (v2.0.11): Inter's fallback is our own Arial faces, fitted to Inter's
  // widths by weight and character group (inter-fallback.css), so nothing
  // moves sideways when Inter arrives; next/font's single-factor Arial is off.
  adjustFontFallback: false,
  fallback: ["TeamSyncInterFallback"],
});

// Read when the server loads this module, so it is right for every page the
// server renders. Pages prerendered at build time get it from the demo cookie
// before they paint (DEMO_COOKIE_SCRIPT); see components/demo/demo-client.ts.
const demoMode = isDemoMode();

// B6a (v2.0.10): Playfair text draws in its metric-matched fallback at once,
// then crossfades to Playfair (globals.css .pf-swap). The fallback layer needs
// the fallback's own family name, and the head script needs Playfair's.
const displayFont = splitFontFamily(playfairDisplay.style.fontFamily);
const DISPLAY_FONT_SCRIPT = displayFontScript(displayFont.face);

export const metadata: Metadata = {
  title: "team-sync",
  description: "See what everyone shipped yesterday, across all projects.",
  // Demo copy: keep it out of search indexes (the proxy also sends X-Robots-Tag).
  ...(demoMode ? { robots: { index: false, follow: false } } : {}),
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // data-demo may be set by the script below before React hydrates.
    <html lang="en" data-demo={demoMode ? "1" : undefined} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: DEMO_COOKIE_SCRIPT }} />
        {/* Row 10: the Projects skeleton draws the view in the cookie. */}
        <script dangerouslySetInnerHTML={{ __html: VIEW_MODE_SCRIPT }} />
        {/* B6a: crossfade to Playfair only when it arrives after the first paint. */}
        <script dangerouslySetInnerHTML={{ __html: DISPLAY_FONT_SCRIPT }} />
      </head>
      <body
        className={`${inter.variable} ${playfairDisplay.variable} antialiased`}
        style={
          {
            fontFamily: "var(--font-inter), ui-sans-serif, system-ui, sans-serif",
            "--font-display-fallback": displayFont.fallback,
          } as React.CSSProperties
        }
      >
        {/* framer follows the reduced-motion setting everywhere (MotionConfig). */}
        <MotionProvider>
          <AppShell demoMode={demoMode}>{children}</AppShell>
          <ServiceWorkerUpdater />
          {/* Both show only in the demo copy (html[data-demo="1"]). */}
          <DemoBanner />
          <DemoToasts />
        </MotionProvider>
      </body>
    </html>
  );
}
