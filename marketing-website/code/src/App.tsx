import { useEffect } from "react";
import { BrowserRouter, Routes, Route, useLocation } from "react-router-dom";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";

import AppLayout from "./components/layout/AppLayout";
import TheFinal from "./presets/TheFinal";
// Research page temporarily hidden — file moved to ./pages/_unused/Research.tsx.
// Restore: move back to ./pages/, restore the import + the /research route
// below, and re-enable the Navbar/Footer/sitemap/llms entries.
// import Research from "./pages/Research";
import Disclosures from "./pages/Disclosures";
import NotFound from "./pages/NotFound";
import { DEBUG_MODE } from "./utils/animationFrame";

gsap.registerPlugin(ScrollTrigger);

// iOS Safari/Chrome fire `resize` every time the URL bar or bottom nav toggles.
// ignoreMobileResize tells ScrollTrigger to skip those height-only resizes on
// touch devices, which eliminates mid-scroll re-measurement jumps.
ScrollTrigger.config({ ignoreMobileResize: true });

// Keeps the `route-home` class on <html> in sync with client-side navigation.
// Initial-load value is set by the inline script in index.html (so the static
// hero backdrop paints on first paint without waiting for React). This effect
// updates it on subsequent route changes so the backdrop hides on Disclosures
// / NotFound and reappears on home navigation.
function RouteScopeUpdater() {
  const { pathname } = useLocation();
  useEffect(() => {
    const isHome = pathname === "/" || pathname === "";
    document.documentElement.classList.toggle("route-home", isHome);
  }, [pathname]);
  return null;
}

// Apply GSAP ScrollTrigger markers globally when debug mode is on.
// Must run after registerPlugin and before any component mounts.
if (DEBUG_MODE) {
  ScrollTrigger.defaults({ markers: true });
}

export default function App() {
  useEffect(() => {
    // ── Lenis smooth scroll ───────────────────────────────────────────────
    // Lenis owns the scroll layer; GSAP ticker drives it so both run in the
    // same RAF loop. ScrollTrigger.update() on each Lenis scroll event keeps
    // trigger positions in sync with Lenis's virtual scroll position.
    // syncTouch: false — let iOS native momentum handle touch scroll. Lenis
    // virtualizing touch while iOS also scrolls natively causes position
    // disagreement during URL-bar transitions, which ScrollTrigger reads as
    // jitter. Lenis still smooths wheel input on desktop.
    // touchMultiplier: 1 — multiplier > 1 drifts Lenis's virtual position
    // away from the native scrollTop Lenis reports to ScrollTrigger.
    const lenis = new Lenis({
      duration: 1.05,
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      syncTouch: false,
      touchMultiplier: 1,
    });

    // Feed Lenis into GSAP's RAF — prevents double-RAF and ensures both
    // animate in lockstep. lagSmoothing(0) disables GSAP's tab-switch
    // compensation, which would cause a large jump on tab refocus.
    const lenisRaf = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(lenisRaf);
    gsap.ticker.lagSmoothing(0);

    // Keep ScrollTrigger's progress values aligned with Lenis's position.
    lenis.on("scroll", ScrollTrigger.update);

    // ── Font load + resize refresh ────────────────────────────────────────
    document.fonts.ready.then(() => {
      requestAnimationFrame(() => ScrollTrigger.refresh());
    });

    // Gate refresh on real width changes only. iOS chrome toggles fire resize
    // with the same innerWidth — skipping those prevents the full trigger
    // re-measurement that shows up as a mid-scroll jump on mobile.
    let resizeRaf: number;
    let lastW = window.innerWidth;
    const handleResize = () => {
      if (window.innerWidth === lastW) return;
      lastW = window.innerWidth;
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => ScrollTrigger.refresh());
    };
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      cancelAnimationFrame(resizeRaf);
      gsap.ticker.remove(lenisRaf);
      lenis.destroy();
      ScrollTrigger.getAll().forEach((t) => t.kill());
    };
  }, []);

  return (
    <BrowserRouter>
      <RouteScopeUpdater />
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<TheFinal />} />
          {/* <Route path="/research" element={<Research />} /> */}
          <Route path="/disclosures" element={<Disclosures />} />
          <Route path="/disclosures/:tab" element={<Disclosures />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
