// Shared form-field formats: the SINGLE source of truth for input masks, validators, and the
// option lists every SUS form reuses (Merchant Profile, Lender Information, New Deal, ...).
//
// This module is PURE (no React) so the masks + validators are unit-testable and identical
// everywhere. The field COMPONENTS (src/components/fields/) wrap these: a base input + one of
// these masks + the matching validator + its attributes. Add a format once, here, and every form
// gets it — date / phone / EIN / etc. are never re-implemented per screen.

/* ── Option lists ───────────────────────────────────────────────────────── */

export interface StateOption {
  /** Two-letter USPS code (the value sent to the API; matches the api @IsIn(US_STATES)). */
  code: string;
  /** Display label, e.g. "California (CA)". */
  label: string;
}

/** US states + DC + territories. The single roster every state picker reads. */
export const US_STATES: StateOption[] = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"],
  ["CO", "Colorado"], ["CT", "Connecticut"], ["DE", "Delaware"], ["DC", "District of Columbia"],
  ["FL", "Florida"], ["GA", "Georgia"], ["HI", "Hawaii"], ["ID", "Idaho"], ["IL", "Illinois"],
  ["IN", "Indiana"], ["IA", "Iowa"], ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"],
  ["ME", "Maine"], ["MD", "Maryland"], ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"],
  ["MS", "Mississippi"], ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"],
  ["NH", "New Hampshire"], ["NJ", "New Jersey"], ["NM", "New Mexico"], ["NY", "New York"],
  ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"], ["OK", "Oklahoma"], ["OR", "Oregon"],
  ["PA", "Pennsylvania"], ["RI", "Rhode Island"], ["SC", "South Carolina"], ["SD", "South Dakota"],
  ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"], ["VT", "Vermont"], ["VA", "Virginia"],
  ["WA", "Washington"], ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"],
  ["PR", "Puerto Rico"], ["VI", "U.S. Virgin Islands"], ["GU", "Guam"], ["AS", "American Samoa"],
  ["MP", "Northern Mariana Islands"],
].map(([code, name]) => ({ code, label: `${name} (${code})` }));

export const US_STATE_CODES: string[] = US_STATES.map((s) => s.code);

/** The valid set, for O(1) validation. */
const US_STATE_CODE_SET = new Set(US_STATE_CODES);

/** Resolve a state CODE ("CA") to its display label ("California (CA)"); falls back to the code. */
export function stateLabel(code: string): string {
  return US_STATES.find((s) => s.code === code)?.label ?? code;
}

/** Parse a display label or a raw 2-letter code down to the USPS code ("New York (NY)" -> "NY"). */
export function stateCodeFrom(display: string): string {
  const m = /\(([A-Za-z]{2})\)\s*$/.exec(display);
  if (m) return m[1].toUpperCase();
  return display.trim().toUpperCase().slice(0, 2);
}

/** Entity-type values the API CreateDealDto / UpdateDealDto enum accepts. */
export const ENTITY_TYPE_VALUES = ["LLC", "Corp", "SoleProp", "Partnership"] as const;

/** The intake-form display labels + their map to the API enum value (design copy -> DTO). */
export const ENTITY_TYPE_DISPLAY = ["Corporation", "LLC", "Partnership", "Sole Proprietorship"];
export const ENTITY_DISPLAY_TO_VALUE: Record<string, string> = {
  Corporation: "Corp",
  LLC: "LLC",
  Partnership: "Partnership",
  "Sole Proprietorship": "SoleProp",
};

export const SUS_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/* ── Input masks (format-as-you-type) ───────────────────────────────────── */

/** "(XXX) XXX-XXXX" from up to 10 digits. */
export function maskPhone(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 10);
  if (d.length > 6) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length > 3) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return d;
}

/** "XXX-XX-XXXX" from up to 9 digits. */
export function maskSsn(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 9);
  if (d.length > 5) return `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`;
  if (d.length > 3) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return d;
}

/** "NN-NNNNNNN" from up to 9 digits. */
export function maskEin(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 9);
  return d.length > 2 ? `${d.slice(0, 2)}-${d.slice(2)}` : d;
}

/** Up to 5 digits (ZIP). */
export function maskZip(v: string): string {
  return v.replace(/\D/g, "").slice(0, 5);
}

/** 2-6 digits (NAICS). */
export function maskNaics(v: string): string {
  return v.replace(/\D/g, "").slice(0, 6);
}

/** 0-100 integer percent. */
export function maskPercent(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 3);
  if (d === "") return "";
  return String(Math.min(parseInt(d, 10), 100));
}

/** "$1,234.56" — currency typing mask (one decimal point, up to 2 decimals). */
export function maskCurrency(v: string): string {
  let d = v.replace(/[^\d.]/g, "");
  const firstDot = d.indexOf(".");
  if (firstDot !== -1) {
    d = d.slice(0, firstDot + 1) + d.slice(firstDot + 1).replace(/\./g, "").slice(0, 2);
  }
  return d === "" ? "" : `$${d}`;
}

/** Normalize a currency value on blur to "$1,234.00" (empty stays empty). */
export function finalizeCurrency(v: string): string {
  const n = parseFloat(v.replace(/[^\d.]/g, ""));
  if (isNaN(n)) return "";
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Two-letter uppercase state code typing mask. */
export function maskStateCode(v: string): string {
  return v.replace(/[^a-zA-Z]/g, "").slice(0, 2).toUpperCase();
}

/** Bare integer up to `maxDigits`. */
export function maskInt(v: string, maxDigits = 6): string {
  return v.replace(/\D/g, "").slice(0, maxDigits);
}

/**
 * "MM/DD/YYYY" typing mask from up to 8 digits — the slash auto-appears as you start the next group
 * (the same group-on-next-digit behavior as maskPhone / maskEin). Fixed 2-digit month + day groups,
 * so enter "01" for January (no manual slashes). A 2-digit year is normalized to 4 on blur (parseDate).
 */
export function maskDate(v: string): string {
  const d = v.replace(/\D/g, "").slice(0, 8);
  if (d.length > 4) return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
  if (d.length > 2) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return d;
}

/* ── Date helpers ───────────────────────────────────────────────────────── */

export interface ParsedDate {
  mo: number;
  d: number;
  y: number;
}

/** Parse "m/d/yy" or "mm/dd/yyyy" into parts (2-digit years pivot at 49). null if not a valid date. */
export function parseDate(v: string): ParsedDate | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(v.trim());
  if (!m) return null;
  const mo = parseInt(m[1], 10);
  const d = parseInt(m[2], 10);
  let y = parseInt(m[3], 10);
  if (m[3].length === 2) y += y <= 49 ? 2000 : 1900;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  // Reject impossible day-of-month (e.g. 2/30).
  const dim = new Date(y, mo, 0).getDate();
  if (d > dim) return null;
  return { mo, d, y };
}

/** "mm/dd/yyyy" from parts. */
export function formatDate(p: ParsedDate): string {
  return `${String(p.mo).padStart(2, "0")}/${String(p.d).padStart(2, "0")}/${p.y}`;
}

/** Whole months between a parsed date and today (clamped at 0). */
export function monthsSince(p: ParsedDate | null): number {
  if (!p) return 0;
  const now = new Date();
  const months = (now.getFullYear() - p.y) * 12 + (now.getMonth() - (p.mo - 1));
  const dayAdjusted = now.getDate() < p.d ? months - 1 : months;
  return Math.max(0, dayAdjusted);
}

/* ── Validators: (value, opts?) => error string | null ──────────────────── */

export interface ValidateOpts {
  required?: boolean;
}

const isBlank = (v: string) => v == null || v.trim() === "";

/** Generic required-text check. */
export function validateText(v: string, opts: ValidateOpts = {}): string | null {
  if (isBlank(v)) return opts.required ? "This field is required." : null;
  return null;
}

export function validatePhone(v: string, opts: ValidateOpts = {}): string | null {
  if (isBlank(v)) return opts.required ? "Enter a phone number." : null;
  return v.replace(/\D/g, "").length === 10 ? null : "Enter a 10-digit phone number.";
}

export function validateEmail(v: string, opts: ValidateOpts = {}): string | null {
  if (isBlank(v)) return opts.required ? "Enter an email address." : null;
  // Pragmatic email shape (matches the api class-validator IsEmail intent for these forms).
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? null : "Enter a valid email address.";
}

export function validateEin(v: string, opts: ValidateOpts = {}): string | null {
  if (isBlank(v)) return opts.required ? "Enter an EIN." : null;
  return /^\d{2}-?\d{7}$/.test(v.trim()) ? null : "EIN must be 9 digits (NN-NNNNNNN).";
}

export function validateSsn(v: string, opts: ValidateOpts = {}): string | null {
  if (isBlank(v)) return opts.required ? "Enter an SSN." : null;
  return v.replace(/\D/g, "").length === 9 ? null : "SSN must be 9 digits.";
}

export function validateNaics(v: string, opts: ValidateOpts = {}): string | null {
  if (isBlank(v)) return opts.required ? "Enter a NAICS code." : null;
  return /^\d{2,6}$/.test(v.trim()) ? null : "NAICS must be 2 to 6 digits.";
}

export function validateZip(v: string, opts: ValidateOpts = {}): string | null {
  if (isBlank(v)) return opts.required ? "Enter a ZIP code." : null;
  return /^\d{5}$/.test(v.trim()) ? null : "ZIP must be 5 digits.";
}

export function validateState(v: string, opts: ValidateOpts = {}): string | null {
  if (isBlank(v)) return opts.required ? "Select a state." : null;
  return US_STATE_CODE_SET.has(v.trim().toUpperCase()) ? null : "Select a valid state.";
}

export function validateDate(v: string, opts: ValidateOpts = {}): string | null {
  if (isBlank(v)) return opts.required ? "Enter a date." : null;
  return parseDate(v) ? null : "Enter a valid date (mm/dd/yyyy).";
}

export function validatePercent(v: string, opts: ValidateOpts = {}): string | null {
  if (isBlank(v)) return opts.required ? "Enter a percentage." : null;
  const n = Number(v.replace(/[^\d.]/g, ""));
  if (!Number.isFinite(n)) return "Enter a number.";
  return n >= 0 && n <= 100 ? null : "Enter a value from 0 to 100.";
}

export function validateUrl(v: string, opts: ValidateOpts = {}): string | null {
  if (isBlank(v)) return opts.required ? "Enter a website." : null;
  // Accept bare domains or full URLs.
  return /^(https?:\/\/)?[^\s.]+\.[^\s]{2,}$/.test(v.trim()) ? null : "Enter a valid website.";
}
