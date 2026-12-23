import { useState, useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import Wordmark from "../../components/svg/Wordmark_SVG";

const PAGE_LINKS: { label: string; to: string }[] = [
  { label: "The Standard", to: "/" },
  // Research tab temporarily hidden — page moved to src/pages/_unused/Research.tsx.
  // To restore: uncomment, move the page back to src/pages/, and re-enable the
  // route in App.tsx, the link in Footer.tsx, the sitemap.xml entry, the
  // llms.txt entry, and move public/_unused/research.md back to public/.
  // { label: "Research", to: "/research" },
  { label: "Disclosures", to: "/disclosures" },
];

const mobileLinkBase = "relative font-inter text-xs uppercase tracking-widest";
const desktopLinkBase =
  "relative font-inter text-xs uppercase tracking-widest inline-block whitespace-nowrap";
const labelFadeBase = "transition-opacity duration-300 ease-out";

export default function VaultNavbar() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      const isScrolled = window.scrollY > 80;
      setScrolled(isScrolled);
      if (isScrolled) setMenuOpen(false);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const { pathname } = useLocation();

  const isActive = (to: string) =>
    to === "/"
      ? pathname === "/"
      : pathname === to || pathname.startsWith(to + "/");

  const handleNavLink = (e: React.MouseEvent, to: string) => {
    if (isActive(to)) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    setMenuOpen(false);
  };

  return (
    <>
      {/* ── Mobile navbar — edge-to-edge, < 768px ──────────────────────────── */}
      <div className="md:hidden fixed top-0 left-0 right-0 z-50">
        {/* Bar */}
        <div
          className={`flex items-center justify-between px-6 py-4 transition-all duration-500 ${
            scrolled || menuOpen
              ? "bg-midnight/95 backdrop-blur-xl border-b border-smoke"
              : "bg-charcoal/70 backdrop-blur-sm border-b border-smoke/30"
          }`}
        >
          <Link
            to="/"
            onClick={(e) => handleNavLink(e, "/")}
            aria-label="23 Street home"
            className="inline-flex items-center text-ivory"
          >
            <Wordmark height={18} />
          </Link>

          {/* Hamburger — animates to × when open */}
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className="flex flex-col justify-center items-center w-8 h-8 gap-1.5"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
          >
            <span
              className={`block w-5 h-px bg-ivory origin-center transition-all duration-300 ${
                menuOpen ? "rotate-45 translate-y-[7px]" : ""
              }`}
            />
            <span
              className={`block w-5 h-px bg-ivory transition-all duration-300 ${
                menuOpen ? "opacity-0 scale-x-0" : "opacity-100 scale-x-100"
              }`}
            />
            <span
              className={`block w-5 h-px bg-ivory origin-center transition-all duration-300 ${
                menuOpen ? "-rotate-45 -translate-y-[7px]" : ""
              }`}
            />
          </button>
        </div>

        {/* Dropdown */}
        <div
          className={`overflow-hidden bg-midnight/95 backdrop-blur-xl border-b border-smoke transition-all duration-300 ${
            menuOpen ? "max-h-64 opacity-100" : "max-h-0 opacity-0"
          }`}
        >
          <div className="flex flex-col px-6 py-6 gap-6">
            {PAGE_LINKS.map(({ label, to }) => {
              const active = isActive(to);
              return (
                <Link
                  key={label}
                  to={to}
                  onClick={(e) => handleNavLink(e, to)}
                  aria-current={active ? "page" : undefined}
                  className={`${mobileLinkBase} self-start`}
                >
                  <span className="relative inline-block">
                    <span
                      className={`text-stone ${
                        active ? "opacity-0" : "opacity-100 hover:text-silver"
                      }`}
                      style={{
                        transition:
                          "opacity 300ms ease-out, color 350ms ease-out",
                      }}
                    >
                      {label}
                    </span>
                    <span
                      aria-hidden="true"
                      className={`${labelFadeBase} pointer-events-none absolute inset-0 text-ivory ${
                        active ? "opacity-100" : "opacity-0"
                      }`}
                    >
                      {label}
                    </span>
                  </span>
                  <span
                    className={`absolute -bottom-0.5 inset-x-0 h-px bg-ivory/75 origin-left transition-transform duration-300 ease-out ${
                      active ? "scale-x-100" : "scale-x-0"
                    }`}
                  />
                </Link>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Desktop navbar — floating pill, ≥ 768px ───────────────────────── */}
      <nav
        className={`hidden md:flex fixed top-6 left-1/2 z-50 items-center gap-8 px-6 py-4 transition-all duration-500 ${
          scrolled
            ? "bg-ash/90 backdrop-blur-xl border border-smoke"
            : "bg-charcoal/70 backdrop-blur-sm border border-smoke/30"
        }`}
        style={{
          transform: "translateX(-50%)",
          borderRadius: "9999px",
        }}
      >
        <Link
          to="/"
          onClick={(e) => handleNavLink(e, "/")}
          aria-label="23 Street home"
          className="inline-flex items-center text-ivory"
        >
          <Wordmark height={16} />
        </Link>

        <div className="flex items-center gap-6">
          {PAGE_LINKS.map(({ label, to }) => {
            const active = isActive(to);
            return (
              <Link
                key={label}
                to={to}
                onClick={(e) => handleNavLink(e, to)}
                aria-current={active ? "page" : undefined}
                className={desktopLinkBase}
              >
                <span className="relative inline-block">
                  <span
                    className={`text-stone ${
                      active ? "opacity-0" : "opacity-100 hover:text-silver"
                    }`}
                    style={{
                      transition:
                        "opacity 300ms ease-out, color 350ms ease-out",
                    }}
                  >
                    {label}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`${labelFadeBase} pointer-events-none absolute inset-0 text-ivory ${
                      active ? "opacity-100" : "opacity-0"
                    }`}
                  >
                    {label}
                  </span>
                </span>
                <span
                  className={`absolute -bottom-0.5 inset-x-0 h-px bg-ivory/75 origin-center transition-transform duration-300 ease-out ${
                    active ? "scale-x-100" : "scale-x-0"
                  }`}
                />
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
