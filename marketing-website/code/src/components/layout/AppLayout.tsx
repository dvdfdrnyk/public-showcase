import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import VaultNavbar from "@/presets/sections/Navbar";
import PortfolioFooter from "@/presets/sections/Footer";

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function AppLayout() {
  return (
    <div className="min-h-screen flex flex-col overflow-x-clip">
      <ScrollToTop />
      <VaultNavbar />
      <main className="flex-1">
        <Outlet />
      </main>
      <PortfolioFooter />
      {/* Archived-copy bar. Fixed to the bottom of the viewport, so it is
          visible at every scroll position and takes no space in the layout.
          Sits below the waitlist modal (z-[100]). */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[90] border-t border-hairline bg-midnight/90 backdrop-blur-sm">
        <p
          className="px-4 py-2 text-center font-inter text-stone/85"
          style={{
            fontSize: "10px",
            letterSpacing: "0.15em",
            textTransform: "uppercase",
          }}
        >
          Archived portfolio copy of the 23 Street website. 23 Street is no
          longer operating.
        </p>
      </div>
    </div>
  );
}
