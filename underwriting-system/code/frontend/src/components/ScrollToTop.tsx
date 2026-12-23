import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/**
 * ScrollToTop — resets the main scroll position to the top on every route change
 * (mirrors the standard-card analog). The institutional register is a desktop app
 * shell; a route switch should land at the top of the new screen, not retain the
 * prior screen's scroll. Renders nothing.
 */
export function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
    // Also reset the main scroll container if the layout scrolls there.
    const main = document.getElementById("app-main");
    if (main) main.scrollTop = 0;
  }, [pathname]);
  return null;
}
