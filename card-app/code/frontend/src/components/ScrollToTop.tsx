import { useLayoutEffect } from "react";
import { useLocation } from "react-router-dom";

// Scroll the window to the top on every route change. React Router does not
// reset scroll between Routes (intentionally — preserves position for back /
// forward navigation), but in this app every TabBar nav lands on a fresh
// surface where the previous page's scroll offset is irrelevant.
//
// useLayoutEffect (not useEffect) so the reset commits synchronously before
// paint — defeats iOS Chrome's momentum-scroll / scroll-restoration race
// where an after-paint useEffect would land too late.
//
// Mounted once inside <BrowserRouter>, before <Routes>. Renders nothing.
export function ScrollToTop() {
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}
