// Preset IV "The Portfolio" — minimal footer. Type on Midnight.
// No rounded container, no surfaces. Just essential information.

import { Link } from "react-router-dom";
import X from "../../components/svg/X_SVG";
import LinkedIn from "../../components/svg/LinkedIn_SVG";
import Instagram from "../../components/svg/Instagram_SVG";
import Wordmark from "../../components/svg/Wordmark_SVG";

interface FooterLink {
  label: string;
  to?: string;
}

const LINKS: FooterLink[] = [
  // Research tab temporarily hidden — restore alongside Navbar entry. See
  // Navbar.tsx PAGE_LINKS for the full restore checklist.
  // { label: "Research", to: "/research" },
  { label: "Disclaimers", to: "/disclosures/disclaimers" },
  { label: "Terms", to: "/disclosures/terms" },
  { label: "Privacy Policy", to: "/disclosures/privacy" },
];

// The site's indexing files, served as-is from /public. On this archived copy
// they are not referenced for crawlers (pages are noindex), so they are linked
// here for people to read.
const FILE_LINKS: { label: string; href: string }[] = [
  { label: "llms.txt", href: "/llms.txt" },
  { label: "llms-full.txt", href: "/llms-full.txt" },
  { label: "sitemap.xml", href: "/sitemap.xml" },
  { label: "robots.txt", href: "/robots.txt" },
];

const linkClass =
  "font-inter text-stone/85 hover:text-stone transition-colors duration-200";
const linkStyle = {
  fontSize: "11px",
  letterSpacing: "0.15em",
  textTransform: "uppercase" as const,
};

export default function PortfolioFooter() {
  return (
    <footer className="bg-midnight px-8 md:px-16 pt-20 pb-12">
      <div className="max-w-5xl mx-auto">
        {/* Top: brand */}
        <div
          className="pb-8 mb-12"
          style={{ borderBottom: "1px solid rgba(46,46,46,0.95)" }}
        >
          <Wordmark className={"mb-4"} height={18} />
          <p
            className="font-inter text-stone/65 uppercase"
            style={{ fontSize: "11px", letterSpacing: "0.25em" }}
          >
            The New Standard of Credit.
          </p>
        </div>

        {/* Links + social — stacked on mobile, single row on desktop */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-12">
          {/* Link row — vertical stack on mobile, horizontal on md+ */}
          <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:gap-x-8 md:gap-y-3 mb-8 md:mb-0">
            {LINKS.map(({ label, to }) => (
              <Link
                key={label}
                to={to!}
                className={linkClass}
                style={linkStyle}
              >
                {label}
              </Link>
            ))}
            {FILE_LINKS.map(({ label, href }) => (
              <a
                key={label}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className={linkClass}
                style={linkStyle}
              >
                {label}
              </a>
            ))}
          </div>

          {/* Social icons — below links on mobile, right-aligned on desktop */}
          <div className="flex items-center gap-5">
            <a
              href="https://example.com/social/x"
              target="_blank"
              rel="noopener noreferrer"
            >
              <X width={16} height={16} />
            </a>
            <a
              href="https://example.com/social/linkedin"
              target="_blank"
              rel="noopener noreferrer"
            >
              <LinkedIn width={16} height={16} />
            </a>
            <a
              href="https://example.com/social/instagram"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Instagram width={16} height={16} />
            </a>
          </div>
        </div>

        {/* Legal */}
        <p
          className="font-inter text-stone/65 leading-relaxed"
          style={{ fontSize: "11px" }}
        >
          Copyright 2026 23 Street Sample Co. All rights reserved. 23 Street is
          not a bank. Credit lines subject to approval and portfolio
          verification. 23 Street™ is a trademark of 23 Street Sample Co.
        </p>
        <p
          className="font-inter text-stone/65 leading-relaxed"
          style={{ fontSize: "11px" }}
        >
          100 Example Avenue, Suite 100, New York, NY 10001
        </p>
        <p
          className="font-inter text-stone/65 leading-relaxed"
          style={{ fontSize: "11px" }}
        >
          hello@example.com
        </p>
      </div>
    </footer>
  );
}
