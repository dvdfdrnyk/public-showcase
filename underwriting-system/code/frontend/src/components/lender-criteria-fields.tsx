/*
  Standard Underwriting System — shared lender-criteria FIELD components.

  Ported VERBATIM from the design handoff (project/app/screens-ops.jsx ~181-913,
  screens-core.jsx SortableTh/useColumnResize/SUS_STATES, data.jsx taxonomy + schema) into
  strict TypeScript, preserving the exact inline styles so both Desk screens — Lenders and
  Upload criteria — render pixel-identical to the design.

  WHAT LIVES HERE (shared by BOTH screens):
    - the criteria FIELD widgets (MultiSelect, Compare, RangeUnit, FicoAdb, VolumeBonus,
      Renewal, PctRange, PctWithin, PositionRanges, ClawbackTiers) and the CriteriaField
      dispatcher + CriteriaSection accordion + LenderInfoSection
    - the lender-table helpers SortableTh + useColumnResize + LENDER_COLS/_DEFAULT_WIDTHS/_SORTERS
    - the CSV-template helpers (susFieldFormatHint / susCriteriaTemplateCSV / susDownloadTemplate)
    - the STATIC UI scaffolding data: SUS_STATES, the industry taxonomy, the renewal-req list,
      and the criteria-form SCHEMA (field shapes + the design's reference values). This is design
      STRUCTURE, not live business content — the Lenders screen overlays the LIVE criteria VALUES
      on top of this schema (see overlayLiveCriteria there). Inlining the schema matches the prompt.

  No icon library — marks are hand-drawn 1px SVGs (imported from sus.tsx). All color/typography
  flows from the 23 STREET tokens in index.css.
*/
import React from "react";
import { MarkCheck } from "@/components/sus";
import {
  EmailField,
  PhoneField,
  SelectField,
  TextField,
  UrlField,
} from "@/components/fields";
import type { LenderCriteriaInput } from "@/lib/api";

/* ── Field value + schema types ─────────────────────────────────────────── */

export type CompareValue = { op: string; amount: string };
export type RangeUnitValue = { fromN: string; fromU: string; toN: string; toU: string };
export type FicoAdbValue = { fico: string; conj: string; adb: string };
export type VolumeBonusValue = { pts: string; vol: string };
export type RenewalValue = { pct: string; conj: string; reqs: string[] };
export type PctRangeValue = { from: string; to: string };
export type PctWithinValue = { pct: string; n: string; unit: string };
export type PositionRangeRow = { from: string; to: string };
export type ClawbackTierRow = { pct: string; days: string };

/** A single criteria field descriptor. Mirrors the design schema's per-field shape. */
export interface CriteriaFieldDef {
  /** label */
  l: string;
  /** field type discriminator; absent means a plain text input (or a select when `o` is set). */
  t?:
    | "num"
    | "money"
    | "states"
    | "industries"
    | "multi"
    | "compare"
    | "rangeunit"
    | "pctrange"
    | "pctwithin"
    | "positionranges"
    | "clawbacktiers"
    | "ficoadb"
    | "renewal"
    | "volumebonus";
  /** value (null/empty -> "Not stated"). */
  v?: unknown;
  /** unit affix (num fields). */
  u?: string;
  /** numeric ceiling (num fields). */
  max?: number;
  /** multi-select option list (multi fields). */
  m?: string[];
  /** select options (renders a dropdown when present and no other type matches). */
  o?: string[];
}

export interface CriteriaSectionDef {
  section: string;
  fields: CriteriaFieldDef[];
}

/* ── Criteria value collector (Save wiring) ─────────────────────────────────
   The criteria FIELD widgets each own local state. To let the editor COLLECT the driving fields on
   Save without prop-drilling, the driving widgets report their current value (keyed by field label)
   into this collector; the editor reads the map on Save and maps it to the engine LenderCriteriaInput.
   Widgets rendered with no surrounding provider (e.g. a criteria preview elsewhere) simply no-op. */
export interface CriteriaCollector {
  report: (label: string, value: unknown) => void;
}

const CriteriaCollectorContext = React.createContext<CriteriaCollector | null>(null);

export function CriteriaCollectorProvider({
  collector,
  children,
}: {
  collector: CriteriaCollector;
  children: React.ReactNode;
}) {
  return (
    <CriteriaCollectorContext.Provider value={collector}>{children}</CriteriaCollectorContext.Provider>
  );
}

/** Report one field's current value to the surrounding collector (if any). No-op with no provider. */
function useReportCriteriaValue(label: string, value: unknown, enabled = true): void {
  const collector = React.useContext(CriteriaCollectorContext);
  React.useEffect(() => {
    if (enabled && collector) collector.report(label, value);
  }, [collector, label, value, enabled]);
}

/* ── Static UI scaffolding data (design STRUCTURE, not live content) ─────── */

export const SUS_STATES: string[] = [
  "Alabama (AL)", "Alaska (AK)", "Arizona (AZ)", "Arkansas (AR)", "California (CA)", "Colorado (CO)", "Connecticut (CT)", "Delaware (DE)",
  "District of Columbia (DC)", "Florida (FL)", "Georgia (GA)", "Hawaii (HI)", "Idaho (ID)", "Illinois (IL)", "Indiana (IN)", "Iowa (IA)",
  "Kansas (KS)", "Kentucky (KY)", "Louisiana (LA)", "Maine (ME)", "Maryland (MD)", "Massachusetts (MA)", "Michigan (MI)", "Minnesota (MN)",
  "Mississippi (MS)", "Missouri (MO)", "Montana (MT)", "Nebraska (NE)", "Nevada (NV)", "New Hampshire (NH)", "New Jersey (NJ)",
  "New Mexico (NM)", "New York (NY)", "North Carolina (NC)", "North Dakota (ND)", "Ohio (OH)", "Oklahoma (OK)", "Oregon (OR)",
  "Pennsylvania (PA)", "Puerto Rico (PR)", "Rhode Island (RI)", "South Carolina (SC)", "South Dakota (SD)", "Tennessee (TN)",
  "Texas (TX)", "Utah (UT)", "Vermont (VT)", "Virginia (VA)", "Washington (WA)", "West Virginia (WV)", "Wisconsin (WI)", "Wyoming (WY)",
];

export interface IndustryGroup {
  cat: string;
  items: [string, string][];
}

export const SUS_INDUSTRY_TAXONOMY: IndustryGroup[] = [
  { cat: "Financial services and money handling", items: [
    ["Banks, Credit Unions, Depository Institutions", "522110-522190"],
    ["MCA Funders, Alternative Lenders, Factoring Companies", "522298"],
    ["Payday Lenders, Title Lenders", "522291"],
    ["Check Cashing, Money Transmission, Currency Exchange", "522390, 523130"],
    ["Cryptocurrency Exchanges, Mining, ATM Operators", "523160, 518210"],
    ["Pawn Shops", "522298"],
    ["Collection Agencies", "561440"],
    ["Credit Repair, Debt Settlement, Debt Consolidation", "561450"],
    ["Bail Bonds", "812990"],
    ["Investment Firms, Hedge Funds, Trading Desks", "523110-523999"],
    ["Insurance Carriers and Agencies", "524113-524298"],
    ["Mortgage Brokers and Lenders", "522310"],
    ["Financial Advisors, Wealth Management", "523930"],
    ["Precious Metals and Coin Dealers", "423940, 459999"],
  ]},
  { cat: "Legal, professional, and fiduciary", items: [
    ["Law Firms (Contingency-Fee Revenue)", "541110"],
    ["Law Firms (Flat-Fee / Retainer Practices)", "541110"],
    ["Accounting and Tax Preparation", "541211, 541213"],
    ["Notaries, Process Servers", "541199"],
    ["Title Companies, Escrow Services", "541191"],
  ]},
  { cat: "Real estate and construction", items: [
    ["Real Estate Agents and Brokerages", "531210"],
    ["Real Estate Investors, House Flippers", "531390"],
    ["Property Management", "531311-531312"],
    ["Land Developers, Speculative Homebuilders", "237210, 236117"],
    ["General Contractors (Commercial)", "236220"],
    ["General Contractors (Residential)", "236118"],
    ["Specialty Trade Contractors (HVAC, Plumbing, Electrical, Roofing)", "238xxx"],
    ["Architecture and Engineering Firms", "541310, 541330"],
  ]},
  { cat: "Transportation and auto", items: [
    ["Long-Haul Trucking, OTR Freight", "484121-484122"],
    ["Local Trucking and Delivery", "484110, 484220"],
    ["Freight Brokers", "488510"],
    ["Towing", "488410"],
    ["Taxi, Limo, Rideshare Fleets", "485310-485320"],
    ["Courier and Last-Mile Delivery", "492110-492210"],
    ["Moving Companies", "484210"],
    ["Used Car Dealers", "441120"],
    ["New Car Dealers", "441110"],
    ["Auto Auctions, Wholesalers, Transporters", "423110"],
    ["RV, Boat, Powersports Dealers", "441210, 441222"],
    ["Aircraft Sales and Charter", "481211, 441229"],
  ]},
  { cat: "Vice, age-restricted, and federally sensitive", items: [
    ["Cannabis Dispensaries, Cultivation, Plant-Touching Businesses", "459991"],
    ["CBD and Hemp Retail", "459991"],
    ["Adult Entertainment, Adult Retail, Adult Content", "713290, 459920"],
    ["Firearms and Ammunition Dealers, Gun Ranges", "459110"],
    ["Casinos, Gambling, Betting Operations", "713210-713290"],
    ["Online Gaming, Sweepstakes, Fantasy Sports", "713290"],
    ["Tobacco, Vape, and E-Cigarette Shops", "459991"],
    ["Liquor Stores", "445320"],
    ["Bars, Nightclubs, Lounges", "722410"],
    ["Hookah Lounges", "722410"],
    ["Fireworks Retail", "459999"],
  ]},
  { cat: "High-chargeback and reputation-risk models", items: [
    ["Travel Agencies, Tour Operators", "561510-561520"],
    ["Ticket Brokers and Resellers", "459999"],
    ["Timeshares and Vacation Clubs", "531210, 561599"],
    ["Telemarketing and Call Centers", "561422"],
    ["Multi-Level Marketing, Network Sales", "454390"],
    ["Drop-Shipping-Only E-Commerce", "454110"],
    ["Nutraceuticals, Supplements, Diet Products", "456191"],
    ["Tech Support Services (Remote / Outbound)", "811212"],
    ["Extended Warranty Companies", "524128"],
    ["Dating Services", "812990"],
    ["Psychic Services, Astrology", "812990"],
    ["Auction Houses and Liquidators", "423140, 561990"],
    ["Going-Out-of-Business / Closeout Retailers", "n/a, intake flag"],
  ]},
  { cat: "Healthcare gray zones", items: [
    ["Independent Pharmacies", "456110"],
    ["Substance Abuse Treatment, Rehab Facilities", "623220"],
    ["Home Health Agencies", "621610"],
    ["Nursing Homes, Assisted Living", "623110-623312"],
    ["Medical Billing", "561499"],
    ["Med Spas, Cosmetic Clinics", "621399"],
    ["Chiropractic, Physical Therapy", "621310, 621340"],
    ["Durable Medical Equipment Suppliers", "456199"],
  ]},
  { cat: "Cash-heavy operations", items: [
    ["Gas Stations", "457110-457120"],
    ["Convenience Stores", "445131"],
    ["Laundromats", "812310"],
    ["Nail Salons, Barber Shops, Hair Salons", "812111-812113"],
    ["Vending Machine Operators", "445132"],
    ["Food Trucks", "722330"],
    ["Parking Lots and Garages", "812930"],
    ["Car Washes", "811192"],
    ["Arcades", "713120"],
    ["Flea Market and Swap Meet Vendors", "459510"],
  ]},
  { cat: "Seasonal and weather-dependent", items: [
    ["Landscaping and Lawn Care", "561730"],
    ["Snow Removal", "561790"],
    ["Pool Installation and Service", "238990, 561790"],
    ["Seasonal Retail (Holiday Stores, Costume Shops)", "459420"],
    ["Farming, Crop Production", "111xxx"],
    ["Commercial Fishing", "114111-114119"],
    ["Logging", "113310"],
    ["Ice Cream Shops, Seasonal Food Service", "722515"],
    ["Ski / Beach Resort Operations", "713920, 721110"],
  ]},
  { cat: "Receivable-based and deposit-based revenue", items: [
    ["Staffing and Temp Agencies", "561320"],
    ["Government Contractors", "varies, intake flag"],
    ["Wholesale and Import / Export", "423xxx-424xxx"],
    ["Event Planning, Wedding Services", "812990"],
    ["Catering", "722320"],
    ["Custom Manufacturers (Progress Billing)", "339999"],
    ["Freight Forwarders", "488510"],
  ]},
  { cat: "Nonprofit, institutional, and non-commercial", items: [
    ["Nonprofits, Charities", "813xxx"],
    ["Churches and Religious Organizations", "813110"],
    ["Political Organizations and Campaigns", "813940"],
    ["Embassies, Government Entities", "92xxxx"],
    ["Schools (Private), Daycares", "611110, 624410"],
    ["Homeowners Associations", "813990"],
  ]},
  { cat: "Structural classifications, intake flags", items: [
    ["Holding Companies With No Operating Revenue", "n/a, intake flag"],
    ["Shell Entities, No Physical or Web Presence", "n/a, intake and fraud flag"],
    ["Business Brokers / Businesses Listed for Sale", "n/a, intake flag"],
    ["Home-Based Businesses", "n/a, per-lender flag"],
    ["Restaurants (Full-Service, Limited-Service)", "722511, 722513"],
  ]},
];

export const SUS_ENTITY_TYPES: string[] = ["Corporation", "LLC", "Partnership", "Sole Proprietorship"];

// Fictional funder names (sample-data rule: no real MCA funder/lender brand names).
export const SUS_FUNDER_ROSTER: string[] = [
  "Quillmere Funding", "Bracken Hollow Capital", "Wrenfield Advance", "Saltmarsh Business Capital",
  "Driftstone Capital", "Ospreyvale Funding", "Kettle Rock Advance", "Millrace Working Capital",
  "Brindlewood Capital", "Glimmerbrook Funding", "Pebblecrest Capital", "Tollbrook Advance",
  "Mossgate Capital", "Windrow Business Funding", "Ashenford Capital", "Bellwick Advance",
  "Duskmere Funding", "Lindenshaw Capital", "Quarrystone Funding", "Wickmoor Advance",
];

export const SUS_FICO_BUREAUS: string[] = [
  "Experian", "Equifax", "TransUnion",
  "FICO Score 8", "FICO Score 9", "FICO Score 10",
  "FICO Score 2 (Experian)", "FICO Score 5 (Equifax)", "FICO Score 4 (TransUnion)",
  "VantageScore 4.0",
];

export const SUS_MCA_DOCS: string[] = [
  "Signed application",
  "3 months bank statements",
  "4 months bank statements",
  "6 months bank statements",
  "Month-to-date (MTD) transactions",
  "Bank login or Plaid verification",
  "Government-issued photo ID",
  "Voided check",
  "Voided check or bank letter",
  "Proof of ownership",
  "Articles of incorporation or formation",
  "EIN verification letter",
  "Certificate of good standing",
  "Business license",
  "Proof of business address",
  "Most recent business tax return",
  "Two years business tax returns",
  "Personal tax return",
  "Financial statements (P&L, balance sheet)",
  "Accounts receivable aging report",
  "Merchant processing statements",
  "Lease agreement or landlord contact",
  "Insurance certificate",
  "Proof of prior payoff (buyouts)",
  "Equipment invoices",
  "Voided check and bank statements",
];

export const SUS_RENEWAL_REQS: string[] = [
  "No missed payments",
  "No NSFs since funding",
  "Current on all positions",
  "Minimum 60 days since funding",
  "Revenue maintained or grown",
  "No new positions taken",
  "Reverified bank statements",
  "Updated signed application",
  "No defaults on file",
  "Clean payment history",
];

export const SUS_WHITELABEL_OPTS: string[] = [
  "Broker named on contract",
  "Broker-of-record honored",
  "Exclusive broker-of-record period",
  "White-label, lender name hidden",
  "Co-branded offer documents",
  "Broker logo on offer documents",
  "Commissions paid to broker-of-record only",
  "Merchant communications routed through broker",
  "Direct lender-to-merchant contact prohibited",
  "No white-label available",
];

export const SUS_PACKAGE_FORMATS: string[] = [
  "Single PDF per document",
  "One combined PDF",
  "Statements as original bank PDFs",
  "No photos or screenshots of statements",
  "Machine-readable, no flattened scans",
  "Password-free files",
  "Files under 25 MB each",
  "Application on funder form",
  "Documents named by type",
  "Color scans required",
];

/**
 * Position-appetite dropdown options. These EXACTLY match the strings the api read-mapper emits for
 * positionAppetite 1 | 2 | 3 (toCriteriaView in api/src/lenders/lenders-view.ts), so a value read
 * back from the server re-selects in the dropdown (read + write round-trip). The engine only
 * supports 1st through 3rd, so there is no "4th and beyond" option.
 */
export const POSITION_APPETITE_OPTIONS = ["1st", "1st to 2nd", "1st to 3rd"] as const;

/**
 * The criteria-form SCHEMA: the superset of fields lenders communicate on a criteria sheet,
 * each with its type/units/options. This is design STRUCTURE (the form shape + accepted
 * formats), inlined per the build prompt. The `v:` reference values shown here are the
 * design's sample sheet — the Lenders screen OVERLAYS the live `criteria` values onto these
 * fields and clears the rest to "Not stated" so no fabricated business content renders.
 */
export const SUS_LENDER_SCHEMA: CriteriaSectionDef[] = [
  {
    section: "Business identity and eligibility",
    fields: [
      { l: "Min time in business", t: "num", u: "months", v: "24" },
      { l: "Startup program TIB ceiling", t: "num", u: "months", v: null },
      { l: "Entity types accepted", t: "multi", m: SUS_ENTITY_TYPES, v: ["Corporation", "LLC", "Partnership"] },
      { l: "Sole proprietors accepted", v: "Case-by-case", o: ["Yes", "No", "Case-by-case"] },
      { l: "Home-based business accepted", v: "Yes", o: ["Yes", "No", "Case-by-case"] },
      { l: "Franchise accepted", v: "Yes", o: ["Yes", "No", "Case-by-case"] },
      { l: "Nonprofits accepted", v: "No", o: ["Yes", "No", "Case-by-case"] },
      { l: "Seasonal businesses accepted", v: "Case-by-case", o: ["Yes", "No", "Case-by-case"] },
      { l: "Prohibited industries", t: "industries", v: ["Cannabis Dispensaries, Cultivation, Plant-Touching Businesses", "Firearms and Ammunition Dealers, Gun Ranges", "Adult Entertainment, Adult Retail, Adult Content", "Cryptocurrency Exchanges, Mining, ATM Operators"] },
      { l: "Restricted industries, case-by-case", t: "industries", v: ["General Contractors (Residential)", "Used Car Dealers"] },
      { l: "Preferred industries", t: "industries", v: ["Chiropractic, Physical Therapy", "Medical Billing", "Accounting and Tax Preparation"] },
      { l: "Excluded states", t: "states", v: ["California (CA)", "Utah (UT)", "Virginia (VA)"] },
      { l: "US territories accepted", v: "No", o: ["Yes", "No", "Case-by-case"] },
      { l: "Min number of locations", t: "num", u: "locations", v: null },
      { l: "License required for licensed trades", v: "Yes", o: ["Yes", "No"] },
    ],
  },
  {
    section: "Revenue and deposits",
    fields: [
      { l: "Min monthly gross revenue", t: "money", v: "25,000" },
      { l: "Revenue calculation basis", v: "3-month average", o: ["3-month average", "Lowest month", "Trailing 6 months"] },
      { l: "Min monthly deposit count", t: "num", u: "deposits", v: "8" },
      { l: "Min average daily balance", t: "money", v: "10,000" },
      { l: "Max negative days across 3 months", t: "num", u: "days", v: "5" },
      { l: "Max NSF items per month", t: "num", u: "items", v: "3" },
      { l: "Max month-over-month revenue decline", t: "num", u: "%", max: 100, v: "30" },
      { l: "Deposit consistency requirement", v: null, o: ["Deposits in every week", "Deposits in every month", "At least 5 deposits per month", "At least 10 deposits per month", "No single deposit over 50% of monthly volume", "Consistent across all 3 months"] },
      { l: "Max cash deposit share", t: "num", u: "%", max: 100, v: "40" },
      { l: "Large irregular deposit treatment", v: "Exclude from Revenue", o: ["Exclude from Revenue", "Include in Revenue"] },
      { l: "Statements required", t: "num", u: "months", v: "3" },
      { l: "MTD transactions required after", t: "num", u: "day(s)", v: "10" },
      { l: "Business bank account required", v: "Yes", o: ["Yes", "No"] },
      { l: "Same account for full period", v: "Yes", o: ["Yes", "No"] },
      { l: "Multiple account aggregation allowed", v: "No", o: ["Yes", "No"] },
    ],
  },
  {
    section: "Positions and stacking",
    fields: [
      { l: "Position appetite", v: "1st to 3rd", o: [...POSITION_APPETITE_OPTIONS] },
      { l: "Max total outstanding MCA balance", t: "num", u: "% of Monthly Revenue", v: "100" },
      { l: "Max combined daily payment burden", t: "num", u: "% of Daily Revenue", v: "20" },
      { l: "Current on existing positions required", v: "Yes", o: ["Yes", "No"] },
      { l: "Prior MCA default accepted", v: "Settled only", o: ["Never", "Settled only", "Over 24 months ago"] },
      { l: "Buyout or consolidation offered", v: "Yes, 1 position max", o: ["Yes, any number of positions", "Yes, 1 position max", "Yes, 2 positions max", "Buyout only, no consolidation", "No"] },
      { l: "Funders not stacked behind", t: "multi", m: SUS_FUNDER_ROSTER, v: null },
      { l: "Reverse consolidation program", v: "No", o: ["Yes", "No"] },
      { l: "Min paydown for renewal", t: "num", u: "%", max: 100, v: "50" },
    ],
  },
  {
    section: "Credit and guarantor",
    fields: [
      { l: "Min FICO", t: "num", max: 850, v: "525" },
      { l: "FICO model and bureau", t: "multi", m: SUS_FICO_BUREAUS, v: ["Experian", "FICO Score 8"] },
      { l: "Credit pull at submission", v: "Soft", o: ["Soft", "Hard", "None until funding"] },
      { l: "Owners above threshold must sign", t: "num", u: "% and above", max: 100, v: "25" },
      { l: "Personal guarantee required", v: "Yes", o: ["Yes", "No"] },
      { l: "Confession of judgment required", v: "No", o: ["Yes", "No", "Some states"] },
      { l: "Bankruptcy lookback", v: "Discharged over 24 months" },
      { l: "Open tax liens", v: "Under $50,000 with payment plan" },
      { l: "Open judgments", t: "compare", v: { op: "<", amount: "10,000" } },
      { l: "Active lawsuits accepted", v: "Case-by-case", o: ["Yes", "No", "Case-by-case"] },
      { l: "Criminal history restrictions", v: "No financial felonies", o: ["No restrictions", "No financial felonies", "No felonies of any kind", "No open criminal cases", "Case-by-case review"] },
      { l: "Citizenship requirement", v: "US citizen or permanent resident", o: ["US citizen only", "US citizen or permanent resident", "US citizen, permanent resident, or valid visa holder", "No citizenship requirement"] },
      { l: "Min guarantor age", t: "num", u: "years", v: "18" },
    ],
  },
  {
    section: "Deal parameters and offer construction",
    fields: [
      { l: "Min advance amount", t: "money", v: "15,000" },
      { l: "Max advance amount", t: "money", v: "500,000" },
      { l: "Max advance vs monthly revenue", v: "100% 1st, 70% 2nd", o: ["50% of monthly revenue", "75% of monthly revenue", "100% of monthly revenue", "125% of monthly revenue", "150% of monthly revenue", "100% 1st, 70% 2nd", "100% 1st, 80% 2nd, 50% 3rd"] },
      { l: "Factor rate range by position", t: "positionranges", v: null },
      { l: "Term range", t: "rangeunit", v: { fromN: "4", fromU: "Months", toN: "14", toU: "Months" } },
      { l: "Payment frequencies offered", t: "multi", m: ["Daily", "Weekly", "Bi-weekly", "Semi-monthly", "Monthly"], v: ["Daily", "Weekly"] },
      { l: "Weekly payment eligibility", t: "ficoadb", v: { fico: "600", conj: "and", adb: "5,000" } },
      { l: "Repayment mechanism", v: "Fixed ACH", o: ["Fixed ACH", "Split funding", "Lockbox"] },
      { l: "Holdback range, split deals", t: "pctrange", v: null },
      { l: "Min card volume, split deals", t: "money", v: null },
      { l: "Origination fee", t: "num", u: "%", max: 100, v: "3" },
      { l: "Other fees", v: "$50 wire, UCC at funding" },
      { l: "Early payoff discount", t: "pctwithin", v: { pct: "10", n: "30", unit: "Days" } },
      { l: "Prepayment addendum offered", v: "Yes", o: ["Yes", "No"] },
      { l: "Renewal eligibility", t: "renewal", v: { pct: "50", conj: "and", reqs: ["No missed payments"] } },
      { l: "UCC filing policy", v: "Above $50,000", o: ["Always", "Above $50,000", "Never"] },
    ],
  },
  {
    section: "Stipulations and documentation",
    fields: [
      { l: "Signed application required", v: "Yes, within 30 days" },
      { l: "Government ID", v: "Yes", o: ["Yes", "No"] },
      { l: "Voided check", v: "Yes", o: ["Yes", "No"] },
      { l: "Proof of ownership", t: "compare", v: { op: ">", amount: "50,000" } },
      { l: "Business license", v: "Licensed trades only" },
      { l: "Tax return threshold", t: "compare", v: { op: ">", amount: "150,000" } },
      { l: "Financial statements threshold", t: "compare", v: { op: ">", amount: "100,000" } },
      { l: "AR aging threshold", v: null },
      { l: "Lease or landlord contact", t: "compare", v: { op: ">", amount: "75,000" } },
      { l: "Bank verification method", v: "Login or statements", o: ["Login", "Direct bank call", "Statements only", "Login or statements"] },
      { l: "Funding call required", v: "Yes, recorded" },
      { l: "Site inspection threshold", t: "compare", v: { op: ">", amount: "250,000" } },
      { l: "Proof of prior payoff, buyouts", v: "Yes", o: ["Yes", "No"] },
    ],
  },
  {
    section: "Submission and process rules",
    fields: [
      { l: "Submission method", v: "Email", o: ["Email", "Portal", "API"] },
      { l: "Submission address", v: "subs@beaconridge.example" },
      { l: "Required package contents", t: "multi", m: SUS_MCA_DOCS, v: ["Signed application", "3 months bank statements", "Month-to-date (MTD) transactions", "Government-issued photo ID"] },
      { l: "Package format requirements", t: "multi", m: SUS_PACKAGE_FORMATS, v: ["Single PDF per document"] },
      { l: "Response SLA", t: "num", u: "business hours", v: "4" },
      { l: "Exclusivity window", v: "None" },
      { l: "Resubmission window after decline", t: "num", u: "days", v: "30" },
      { l: "Resubmission after expired approval", t: "num", u: "days", v: "14" },
      { l: "Max submissions per broker per day", t: "num", u: "per day", v: null },
      { l: "Decline reasons provided", v: "Yes", o: ["Yes", "No"] },
      { l: "Approval validity period", t: "num", u: "days", v: "14" },
      { l: "White-label and broker-of-record", t: "multi", m: SUS_WHITELABEL_OPTS, v: ["Broker named on contract"] },
      { l: "State disclosure handling", v: "Funder generates", o: ["Funder generates", "Broker responsibility"] },
      { l: "ISO agreement required", v: "Yes", o: ["Yes", "No"] },
    ],
  },
  {
    section: "Broker economics",
    fields: [
      { l: "Base commission", t: "num", u: "pts", v: "8" },
      { l: "Max upsell points", t: "num", u: "pts", v: "4" },
      { l: "Commission payment timing", v: "On funding", o: ["On funding", "Net 7"] },
      { l: "Clawback window", t: "clawbacktiers", v: [{ pct: "100", days: "30" }, { pct: "50", days: "60" }] },
      { l: "Volume bonus tiers", t: "volumebonus", v: { pts: "1", vol: "500,000" } },
      { l: "Renewal commission", t: "num", u: "pts", v: "4" },
    ],
  },
];

/* ── FE criteria -> engine LenderCriteriaInput mapping (Save) ───────────────── */

/**
 * The schema field labels the ~14 backend-backed criteria map to. Mirrors overlayLiveCriteria's
 * byLabel (LenderCriteriaEditor) so the read overlay and the write collector key off the SAME
 * labels. The other schema fields have no backend column and are not collected.
 */
export const CRITERIA_FIELD_LABELS = {
  minMonthlyRevenue: "Min monthly gross revenue",
  minTimeInBusinessMonths: "Min time in business",
  ficoFloor: "Min FICO",
  restrictedIndustries: "Prohibited industries",
  restrictedStates: "Excluded states",
  positionAppetite: "Position appetite",
  maxNegativeDays: "Max negative days across 3 months",
  nsfTolerance: "Max NSF items per month",
  advanceSizeMin: "Min advance amount",
  advanceSizeMax: "Max advance amount",
  minAverageDailyBalance: "Min average daily balance",
  requiredPackageContents: "Required package contents",
} as const;

/** The set of schema field labels the editor collects + seeds (the backend-backed driving fields). */
export const DRIVING_CRITERIA_LABELS: ReadonlySet<string> = new Set(
  Object.values(CRITERIA_FIELD_LABELS),
);

/** Map the FE position-appetite label to the engine 1 | 2 | 3. Blank/unknown -> 1 (most restrictive). */
export function positionAppetiteToNumber(value: unknown): 1 | 2 | 3 {
  const label = typeof value === "string" ? value.trim() : "";
  if (label === "1st to 3rd") return 3;
  if (label === "1st to 2nd") return 2;
  return 1;
}

/** Strip a display string to its integer (handles the "25,000" money mask + plain digit fields). */
function digitsToInt(value: unknown): number {
  const s = typeof value === "number" ? String(value) : typeof value === "string" ? value : "";
  const digits = s.replace(/[^\d]/g, "");
  return digits === "" ? 0 : parseInt(digits, 10);
}

/** Map the "Name (CODE)" state labels the picker holds back to bare USPS codes (e.g. CA). */
export function stateValuesToCodes(value: unknown): string[] {
  const arr = Array.isArray(value) ? value : [];
  const out: string[] = [];
  for (const entry of arr) {
    const s = String(entry);
    const m = /\(([A-Za-z]{2})\)\s*$/.exec(s);
    const code = (m ? m[1] : s).toUpperCase();
    if (/^[A-Z]{2}$/.test(code) && !out.includes(code)) out.push(code);
  }
  return out;
}

/** Find the raw NAICS code string for an industry NAME in the taxonomy (null when absent). */
function naicsCodeStringForIndustry(name: string): string | null {
  for (const group of SUS_INDUSTRY_TAXONOMY) {
    const hit = group.items.find(([n]) => n === name);
    if (hit) return hit[1];
  }
  return null;
}

/**
 * Map the "Prohibited industries" picker selection to bare 2-6 digit NAICS codes (the engine's
 * restrictedIndustries knockout list). An entry that is already a NAICS code is kept; an industry
 * NAME is looked up in the taxonomy and every clean code in its code string is extracted. An entry
 * with no clean NAICS code (e.g. an "intake flag" row) is dropped so the save stays backend-valid.
 */
export function industryValuesToNaics(value: unknown): string[] {
  const arr = Array.isArray(value) ? value : [];
  const out: string[] = [];
  const add = (c: string) => {
    if (/^\d{2,6}$/.test(c) && !out.includes(c)) out.push(c);
  };
  for (const entry of arr) {
    const s = String(entry);
    if (/^\d{2,6}$/.test(s)) {
      add(s);
      continue;
    }
    const codeStr = naicsCodeStringForIndustry(s);
    if (codeStr) for (const part of codeStr.split(/[^\d]+/)) add(part);
  }
  return out;
}

/**
 * Assemble the engine LenderCriteriaInput from the editor's collected field values (keyed by label)
 * plus the previously-read criteria (for fields with no editable widget). FE -> engine shape mapping:
 *   - positionAppetite string -> 1 | 2 | 3
 *   - the two advance money fields -> advanceSizeMin / advanceSizeMax (the FE advanceRange tuple)
 *   - maxExistingPositions has no widget -> preserved from the read criteria (0 for a new lender)
 *   - advanceMultiple has no widget and is not on the FE read shape -> default 1.0
 * Only the backend-backed fields are sent; every other schema field has no backend column.
 */
export function collectCriteriaInput(
  collected: ReadonlyMap<string, unknown>,
  prev?: { maxExistingPositions?: number } | null,
): LenderCriteriaInput {
  const L = CRITERIA_FIELD_LABELS;
  const input: LenderCriteriaInput = {
    minMonthlyRevenue: digitsToInt(collected.get(L.minMonthlyRevenue)),
    minTimeInBusinessMonths: digitsToInt(collected.get(L.minTimeInBusinessMonths)),
    ficoFloor: digitsToInt(collected.get(L.ficoFloor)),
    restrictedIndustries: industryValuesToNaics(collected.get(L.restrictedIndustries)),
    restrictedStates: stateValuesToCodes(collected.get(L.restrictedStates)),
    maxExistingPositions:
      typeof prev?.maxExistingPositions === "number" ? prev.maxExistingPositions : 0,
    positionAppetite: positionAppetiteToNumber(collected.get(L.positionAppetite)),
    maxNegativeDays: digitsToInt(collected.get(L.maxNegativeDays)),
    nsfTolerance: digitsToInt(collected.get(L.nsfTolerance)),
    advanceSizeMin: digitsToInt(collected.get(L.advanceSizeMin)),
    advanceSizeMax: digitsToInt(collected.get(L.advanceSizeMax)),
    minAverageDailyBalance: digitsToInt(collected.get(L.minAverageDailyBalance)),
    advanceMultiple: 1.0,
  };
  const pkg = collected.get(L.requiredPackageContents);
  const pkgArr = Array.isArray(pkg) ? pkg.map(String).filter((s) => s.length > 0) : [];
  if (pkgArr.length) input.requiredPackageContents = pkgArr;
  return input;
}

/* ── Lender-table column config + sorters (design screens-ops.jsx ~914-927) ── */

export interface LenderCol {
  key: string;
  label: string;
  min: number;
  numeric?: boolean;
}

export const LENDER_COLS: LenderCol[] = [
  { key: "name", label: "Lender", min: 150 },
  { key: "status", label: "Status", min: 90 },
  { key: "version", label: "Criteria version", min: 120, numeric: true },
  { key: "updated", label: "Last updated", min: 110, numeric: true },
];
export const LENDER_DEFAULT_WIDTHS: Record<string, number> = { name: 280, status: 150, version: 180, updated: 150 };

/** A lender table row as the design widgets consume it (name/status/version/updated strings). */
export interface LenderTableRow {
  name: string;
  status: string;
  version: string;
  updated: string;
}

export const LENDER_SORTERS: Record<string, (l: LenderTableRow) => string | number> = {
  name: (l) => l.name.toLowerCase(),
  status: (l) => l.status.toLowerCase(),
  version: (l) => parseInt(l.version.replace(/\D/g, ""), 10),
  updated: (l) => {
    const [m, d] = l.updated.split("/").map(Number);
    return m * 100 + d;
  },
};

/* ── Sort arrow + sortable header + paired-resize hook ──────────────────── */

export interface SortState {
  key: string | null;
  dir: "asc" | "desc";
}

function SortArrow({ dir, faded }: { dir: "asc" | "desc"; faded?: boolean }) {
  return (
    <svg
      width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true"
      style={{ color: faded ? "var(--smoke)" : "var(--silver)", flexShrink: 0, transition: "color 300ms" }}
    >
      {dir === "asc"
        ? <path d="M1 6 L4 2.5 L7 6" stroke="currentColor" strokeWidth="1" />
        : <path d="M1 3 L4 6.5 L7 3" stroke="currentColor" strokeWidth="1" />}
    </svg>
  );
}

export function SortableTh({
  col,
  label,
  sort,
  onSort,
  numeric,
  onResizeStart,
}: {
  col: string;
  label: string;
  sort: SortState;
  onSort: (key: string) => void;
  numeric?: boolean;
  onResizeStart?: (col: string, e: React.PointerEvent) => void;
}) {
  const active = sort.key === col;
  return (
    <th className={numeric ? "num" : undefined} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
      <button
        onClick={() => onSort(col)}
        style={{
          background: "none", border: "none", cursor: "pointer", padding: 0,
          font: "inherit", color: active ? "var(--ivory)" : "inherit",
          textTransform: "inherit", letterSpacing: "inherit",
          display: "inline-flex", alignItems: "center", gap: 6,
          transition: "color 300ms",
        }}
      >
        {label}
        <SortArrow dir={active ? sort.dir : "desc"} faded={!active} />
      </button>
      {onResizeStart && (
        <span
          className="col-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label={`Resize ${label} column`}
          onPointerDown={(e) => { e.stopPropagation(); onResizeStart(col, e); }}
          onClick={(e) => e.stopPropagation()}
        />
      )}
    </th>
  );
}

/**
 * Reusable paired-resize for fixed-layout tables: dragging a divider trades width between a
 * column and its neighbor, persisted under storageKey. Returns the colgroup widths plus the
 * handler SortableTh wires to its resize grip. Ported verbatim from the design.
 */
export function useColumnResize(
  cols: LenderCol[],
  defaultWidths: Record<string, number>,
  storageKey: string,
) {
  const [widths, setWidths] = React.useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      const saved = raw ? (JSON.parse(raw) as Record<string, number>) : null;
      if (saved) return { ...defaultWidths, ...saved };
    } catch {
      /* ignore */
    }
    return { ...defaultWidths };
  });
  const tableRef = React.useRef<HTMLTableElement>(null);
  const totalW = cols.reduce((s, c) => s + widths[c.key], 0);
  const onResizeStart = (col: string, e: React.PointerEvent) => {
    const idx = cols.findIndex((c) => c.key === col);
    const next = cols[idx + 1];
    if (!next) return;
    const tableW = (tableRef.current && tableRef.current.offsetWidth) || totalW;
    const scale = totalW / tableW;
    const startX = e.clientX;
    const startW = widths[col];
    const startNext = widths[next.key];
    const min = (cols[idx] || ({} as LenderCol)).min || 90;
    const minNext = next.min || 90;
    const target = e.currentTarget as HTMLElement;
    target.classList.add("dragging");
    const onMove = (ev: PointerEvent) => {
      let delta = (ev.clientX - startX) * scale;
      delta = Math.max(min - startW, Math.min(startNext - minNext, delta));
      setWidths((prev) => ({ ...prev, [col]: startW + delta, [next.key]: startNext - delta }));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      target.classList.remove("dragging");
      setWidths((prev) => {
        localStorage.setItem(storageKey, JSON.stringify(prev));
        return prev;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  return { widths, totalW, tableRef, onResizeStart };
}

/* ── Multi-select checklist ─────────────────────────────────────────────── */

function MultiSelectField({
  f,
  options,
  groups,
  hideLabel,
  placeholderText,
}: {
  f: CriteriaFieldDef;
  options?: string[];
  groups?: IndustryGroup[];
  hideLabel?: boolean;
  placeholderText?: string;
}) {
  const flatPairs: [string, string | null][] = groups
    ? groups.flatMap((g) => g.items as [string, string | null][])
    : (options ?? []).map((o) => [o, null] as [string, string | null]);
  const order = flatPairs.map(([n]) => n);
  const [sel, setSel] = React.useState<string[]>((f.v as string[]) || []);
  // Report the current selection (by field label) so the editor can collect industries/states/etc.
  useReportCriteriaValue(f.l, sel);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [anchorRight, setAnchorRight] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (open && ref.current) {
      const rect = ref.current.getBoundingClientRect();
      setAnchorRight(rect.left + 430 > window.innerWidth - 16);
    }
  }, [open]);
  React.useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const toggle = (s: string) => {
    const next = sel.includes(s) ? sel.filter((x) => x !== s) : [...sel, s];
    setSel(next.sort((a, b) => order.indexOf(a) - order.indexOf(b)));
  };
  const q = query.toLowerCase();
  const matches = ([n, code]: [string, string | null]) =>
    !q || n.toLowerCase().includes(q) || (code != null && code.includes(q));
  const renderRow = ([n, code]: [string, string | null]) => (
    <button
      key={n}
      onClick={() => toggle(n)}
      style={{
        display: "flex", alignItems: "center", gap: 10, width: "100%",
        background: "none", border: "none", cursor: "pointer",
        padding: "6px 12px",
        fontFamily: "var(--font-ui)",
        fontSize: 12,
        color: sel.includes(n) ? "var(--ivory)" : "var(--silver)",
        transition: "background-color 300ms",
      }}
      onMouseEnter={(e) => { e.currentTarget.style.background = "var(--ash)"; }}
      onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 16, height: 16, flexShrink: 0,
          background: sel.includes(n) ? "var(--ivory)" : "transparent",
          border: "1px solid", borderColor: sel.includes(n) ? "var(--ivory)" : "var(--smoke)",
          borderRadius: 2,
          display: "inline-flex", alignItems: "center", justifyContent: "center",
          transition: "background-color 300ms, border-color 300ms",
        }}
      >
        {sel.includes(n) && <MarkCheck color="var(--midnight)" size={10} />}
      </span>
      <span style={{ flex: 1, textAlign: "left" }}>{n}</span>
      {code && <span className="tnum" style={{ flexShrink: 0, fontSize: 11, color: "var(--stone)" }}>{code}</span>}
    </button>
  );
  return (
    <div ref={ref} style={{ position: "relative", minWidth: 0, maxWidth: "100%", flex: hideLabel ? "1 1 200px" : undefined }}>
      {!hideLabel && <label className="field-label">{f.l}</label>}
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="input"
        style={{
          display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
          cursor: "pointer", textAlign: "left",
          color: sel.length ? "var(--ivory)" : "var(--stone)",
          borderColor: open ? "var(--silver)" : "var(--ash)",
        }}
      >
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {sel.length ? sel.join(", ") : (placeholderText || "Not stated")}
        </span>
        <svg
          width="10" height="6" viewBox="0 0 10 6" fill="none" aria-hidden="true"
          style={{ flexShrink: 0, color: "var(--stone)" }}
        >
          <path d="M1 1 L5 5 L9 1" stroke="currentColor" strokeWidth="1" />
        </svg>
      </button>
      {open && (
        <div style={{
          position: "absolute", zIndex: 40, top: "100%", marginTop: 6,
          ...(groups ? (anchorRight ? { right: 0, width: 430 } : { left: 0, width: 430 }) : { left: 0, right: 0 }),
          background: "var(--charcoal)", border: "1px solid var(--ash)", borderRadius: 2,
          boxShadow: "0 12px 32px rgba(0, 0, 0, 0.5)",
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 12px", borderBottom: "1px solid var(--ash)" }}>
            <span className="tnum" style={{ fontSize: 11, color: "var(--stone)", letterSpacing: "0.08em", textTransform: "uppercase" }}>
              {sel.length} selected
            </span>
            {sel.length > 0 && (
              <button className="expand-toggle" onClick={() => setSel([])}>Clear</button>
            )}
          </div>
          {order.length > 12 && (
            <input
              placeholder={groups ? "Search industries or NAICS" : "Search"}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              style={{
                display: "block", width: "100%", background: "transparent", border: "none",
                borderBottom: "1px solid var(--ash)", outline: "none",
                color: "var(--ivory)",
                fontFamily: "var(--font-ui)",
                fontSize: 12, padding: "9px 12px",
              }}
            />
          )}
          <div style={{ maxHeight: 250, overflowY: "auto", padding: "6px 0" }}>
            {groups
              ? groups.map((g) => {
                  const items = g.items.filter(
                    ([n, code]) => matches([n, code]) || (q === "" ? false : g.cat.toLowerCase().includes(q)),
                  );
                  if (items.length === 0) return null;
                  return (
                    <div key={g.cat}>
                      <div style={{
                        padding: "10px 12px 4px", fontSize: 10, textTransform: "uppercase",
                        letterSpacing: "0.16em", color: "var(--stone)",
                      }}>{g.cat}</div>
                      {items.map((it) => renderRow(it as [string, string | null]))}
                    </div>
                  );
                })
              : flatPairs.filter(matches).map(renderRow)}
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Comparator + dollar amount field, e.g. "< $10,000" ─────────────────── */
function CompareField({ f }: { f: CriteriaFieldDef }) {
  const init = f.v as CompareValue | null | undefined;
  const [op, setOp] = React.useState(init ? init.op : "<");
  const [amt, setAmt] = React.useState(init ? init.amount : "");
  const money = (v: string) => {
    const d = v.replace(/\D/g, "").slice(0, 12);
    return d === "" ? "" : parseInt(d, 10).toLocaleString("en-US");
  };
  return (
    <div>
      <label className="field-label">{f.l}</label>
      <div className="input-group" style={{ gap: 0, paddingLeft: 0 }}>
        <div style={{ position: "relative", display: "inline-flex", alignItems: "center", borderRight: "1px solid var(--ash)" }}>
          <select
            value={op}
            aria-label={f.l + " comparator"}
            onChange={(e) => setOp(e.target.value)}
            className="tnum"
            style={{
              appearance: "none", WebkitAppearance: "none", cursor: "pointer",
              background: "transparent", border: "none", outline: "none",
              color: "var(--ivory)",
              fontFamily: "var(--font-ui)",
              fontSize: 13, lineHeight: 1,
              padding: "10px 14px", textAlignLast: "center",
            }}
          >
            {["<", "≤", "=", "≥", ">"].map((o) => (
              <option key={o} value={o} style={{ background: "var(--charcoal)", color: "var(--ivory)" }}>{o}</option>
            ))}
          </select>
        </div>
        <span className="affix" style={{ marginLeft: 12, marginRight: 8 }}>$</span>
        <input
          placeholder="Not stated"
          inputMode="numeric"
          value={amt}
          onChange={(e) => setAmt(money(e.target.value))}
        />
      </div>
    </div>
  );
}

/* ── Two number+unit pairs joined by "to", e.g. "4 Months to 14 Months" ──── */
const RANGE_UNIT_DAYS: Record<string, number> = { Days: 1, Weeks: 7, Months: 30 };
function RangeUnitField({ f }: { f: CriteriaFieldDef & { units?: string[] } }) {
  const units = f.units || ["Days", "Weeks", "Months"];
  const init = (f.v as RangeUnitValue | null | undefined) || ({} as Partial<RangeUnitValue>);
  const [fromN, setFromN] = React.useState(init.fromN || "");
  const [fromU, setFromU] = React.useState(init.fromU || units[units.length - 1]);
  const [toN, setToN] = React.useState(init.toN || "");
  const [toU, setToU] = React.useState(init.toU || units[units.length - 1]);
  const num = (v: string) => v.replace(/\D/g, "").slice(0, 4);
  const dur = (n: string, u: string) => (parseInt(n, 10) || 0) * RANGE_UNIT_DAYS[u];
  const apply = (next: RangeUnitValue) => {
    if (next.fromN !== "" && next.toN !== "" && dur(next.toN, next.toU) < dur(next.fromN, next.fromU)) {
      next.toN = next.fromN;
      next.toU = next.fromU;
    }
    setFromN(next.fromN);
    setFromU(next.fromU);
    setToN(next.toN);
    setToU(next.toU);
  };
  const state: RangeUnitValue = { fromN, fromU, toN, toU };
  const unitSelect = (value: string, onChange: (v: string) => void, lbl: string) => (
    <div style={{ position: "relative", display: "inline-flex", alignItems: "center", borderLeft: "1px solid var(--ash)" }}>
      <select
        value={value}
        aria-label={lbl}
        onChange={(e) => onChange(e.target.value)}
        style={{
          appearance: "none", WebkitAppearance: "none", cursor: "pointer",
          background: "transparent", border: "none", outline: "none",
          color: "var(--ivory)",
          fontFamily: "var(--font-ui)",
          fontSize: 13, lineHeight: 1,
          padding: "10px 24px 10px 10px",
        }}
      >
        {units.map((u) => (
          <option key={u} value={u} style={{ background: "var(--charcoal)", color: "var(--ivory)" }}>{u}</option>
        ))}
      </select>
      <svg width="8" height="5" viewBox="0 0 8 5" fill="none" aria-hidden="true"
        style={{ position: "absolute", right: 9, top: "50%", marginTop: -2, pointerEvents: "none", color: "var(--stone)" }}>
        <path d="M1 1 L4 4 L7 1" stroke="currentColor" strokeWidth="1" />
      </svg>
    </div>
  );
  return (
    <div>
      <label className="field-label">{f.l}</label>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div className="input-group" style={{ gap: 0, paddingRight: 0, flex: "1 1 120px", minWidth: 110 }}>
          <input placeholder="-" inputMode="numeric" value={fromN} onChange={(e) => apply({ ...state, fromN: num(e.target.value) })} style={{ paddingLeft: 0 }} />
          {unitSelect(fromU, (u) => apply({ ...state, fromU: u }), f.l + " from unit")}
        </div>
        <span style={{ fontSize: 12, color: "var(--stone)", flexShrink: 0 }}>to</span>
        <div className="input-group" style={{ gap: 0, paddingRight: 0, flex: "1 1 120px", minWidth: 110 }}>
          <input placeholder="-" inputMode="numeric" value={toN} onChange={(e) => apply({ ...state, toN: num(e.target.value) })} style={{ paddingLeft: 0 }} />
          {unitSelect(toU, (u) => apply({ ...state, toU: u }), f.l + " to unit")}
        </div>
      </div>
    </div>
  );
}

/* ── Composite: "FICO [n≤850] and ADB $[n]" ─────────────────────────────── */
function FicoAdbField({ f }: { f: CriteriaFieldDef }) {
  const init = (f.v as FicoAdbValue | null | undefined) || ({} as Partial<FicoAdbValue>);
  const [fico, setFico] = React.useState(init.fico || "");
  const [adb, setAdb] = React.useState(init.adb || "");
  const [conj, setConj] = React.useState(init.conj || "and");
  const ficoMask = (v: string) => {
    let d = v.replace(/\D/g, "").slice(0, 3);
    if (d !== "" && parseInt(d, 10) > 850) d = "850";
    return d;
  };
  const money = (v: string) => {
    const d = v.replace(/\D/g, "").slice(0, 12);
    return d === "" ? "" : parseInt(d, 10).toLocaleString("en-US");
  };
  return (
    <div>
      <label className="field-label">{f.l}</label>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div className="input-group" style={{ flex: "1 1 110px", minWidth: 100 }}>
          <span className="affix">FICO</span>
          <input placeholder="Not stated" inputMode="numeric" value={fico} onChange={(e) => setFico(ficoMask(e.target.value))} />
        </div>
        <div className="input-group" style={{ padding: 0, flexShrink: 0 }}>
          <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
            <select
              value={conj}
              aria-label={f.l + " conjunction"}
              onChange={(e) => setConj(e.target.value)}
              style={{
                appearance: "none", WebkitAppearance: "none", cursor: "pointer",
                background: "transparent", border: "none", outline: "none",
                color: "var(--ivory)",
                fontFamily: "var(--font-ui)",
                fontSize: 13, lineHeight: 1,
                padding: "10px 26px 10px 12px", textAlignLast: "center",
              }}
            >
              {["and", "or", "and/or"].map((o) => (
                <option key={o} value={o} style={{ background: "var(--charcoal)", color: "var(--ivory)" }}>{o}</option>
              ))}
            </select>
            <svg width="8" height="5" viewBox="0 0 8 5" fill="none" aria-hidden="true"
              style={{ position: "absolute", right: 10, top: "50%", marginTop: -2, pointerEvents: "none", color: "var(--stone)" }}>
              <path d="M1 1 L4 4 L7 1" stroke="currentColor" strokeWidth="1" />
            </svg>
          </div>
        </div>
        <div className="input-group" style={{ gap: 8, flex: "1 1 130px", minWidth: 120 }}>
          <span className="affix">ADB</span>
          <span className="affix">$</span>
          <input placeholder="Not stated" inputMode="numeric" value={adb} onChange={(e) => setAdb(money(e.target.value))} />
        </div>
      </div>
    </div>
  );
}

/* ── Composite: "+[n] pts above $[n]/mo funded" ─────────────────────────── */
function VolumeBonusField({ f }: { f: CriteriaFieldDef }) {
  const init = (f.v as VolumeBonusValue | null | undefined) || ({} as Partial<VolumeBonusValue>);
  const [pts, setPts] = React.useState(init.pts || "");
  const [vol, setVol] = React.useState(init.vol || "");
  const ptsMask = (v: string) => v.replace(/\D/g, "").slice(0, 2);
  const money = (v: string) => {
    const d = v.replace(/\D/g, "").slice(0, 12);
    return d === "" ? "" : parseInt(d, 10).toLocaleString("en-US");
  };
  return (
    <div>
      <label className="field-label">{f.l}</label>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div className="input-group" style={{ flex: "1 1 100px", minWidth: 92 }}>
          <span className="affix">+</span>
          <input placeholder="Not stated" inputMode="numeric" value={pts} onChange={(e) => setPts(ptsMask(e.target.value))} />
          <span className="affix">pts</span>
        </div>
        <span className="affix" style={{ flexShrink: 0 }}>above</span>
        <div className="input-group" style={{ flex: "1 1 150px", minWidth: 130 }}>
          <span className="affix">$</span>
          <input placeholder="Not stated" inputMode="numeric" value={vol} onChange={(e) => setVol(money(e.target.value))} />
          <span className="affix">/mo funded</span>
        </div>
      </div>
    </div>
  );
}

/* ── Renewal eligibility: "[n]% paid" + conjunction + multiselect ───────── */
function RenewalField({ f }: { f: CriteriaFieldDef }) {
  const init = (f.v as RenewalValue | null | undefined) || ({} as Partial<RenewalValue>);
  const [pct, setPct] = React.useState(init.pct || "");
  const [conj, setConj] = React.useState(init.conj || "and");
  const pctMask = (v: string) => {
    let d = v.replace(/\D/g, "").slice(0, 3);
    if (d !== "" && parseInt(d, 10) > 100) d = "100";
    return d;
  };
  return (
    <div>
      <label className="field-label">{f.l}</label>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div className="input-group" style={{ gap: 8, flex: "0 1 110px", minWidth: 90 }}>
          <input placeholder="Not stated" inputMode="numeric" value={pct} onChange={(e) => setPct(pctMask(e.target.value))} />
          <span className="affix">% paid</span>
        </div>
        <div className="input-group" style={{ padding: 0, flexShrink: 0 }}>
          <div style={{ position: "relative", display: "inline-flex", alignItems: "center" }}>
            <select
              value={conj}
              aria-label={f.l + " conjunction"}
              onChange={(e) => setConj(e.target.value)}
              style={{
                appearance: "none", WebkitAppearance: "none", cursor: "pointer",
                background: "transparent", border: "none", outline: "none",
                color: "var(--ivory)",
                fontFamily: "var(--font-ui)",
                fontSize: 13, lineHeight: 1,
                padding: "10px 26px 10px 12px", textAlignLast: "center",
              }}
            >
              {["and", "or", "and/or"].map((o) => (
                <option key={o} value={o} style={{ background: "var(--charcoal)", color: "var(--ivory)" }}>{o}</option>
              ))}
            </select>
            <svg width="8" height="5" viewBox="0 0 8 5" fill="none" aria-hidden="true"
              style={{ position: "absolute", right: 10, top: "50%", marginTop: -2, pointerEvents: "none", color: "var(--stone)" }}>
              <path d="M1 1 L4 4 L7 1" stroke="currentColor" strokeWidth="1" />
            </svg>
          </div>
        </div>
        <MultiSelectField
          f={{ l: f.l, v: init.reqs || [] }}
          options={SUS_RENEWAL_REQS}
          hideLabel
          placeholderText="Other requirements"
        />
      </div>
    </div>
  );
}

/* ── "% to %" range ─────────────────────────────────────────────────────── */
function PctRangeField({ f }: { f: CriteriaFieldDef }) {
  const init = (f.v as PctRangeValue | null | undefined) || ({} as Partial<PctRangeValue>);
  const [from, setFrom] = React.useState(init.from || "");
  const [to, setTo] = React.useState(init.to || "");
  const pct = (v: string) => {
    let d = v.replace(/\D/g, "").slice(0, 3);
    if (d !== "" && parseInt(d, 10) > 100) d = "100";
    return d;
  };
  const apply = (raw: string, edited: "from" | "to") => {
    let nf = from, nt = to;
    if (edited === "from") nf = pct(raw); else nt = pct(raw);
    const a = nf === "" ? null : parseInt(nf, 10);
    const b = nt === "" ? null : parseInt(nt, 10);
    if (a != null && b != null && a >= b) {
      if (edited === "from") { nt = Math.min(100, a + 1) + ""; if (a >= 100) { nf = "99"; nt = "100"; } }
      else { nf = Math.max(0, b - 1) + ""; }
    }
    setFrom(nf);
    setTo(nt);
  };
  const cell = (value: string, edited: "from" | "to") => (
    <div className="input-group" style={{ gap: 8, flex: "1 1 100px", minWidth: 90 }}>
      <input placeholder="Not stated" inputMode="numeric" value={value} onChange={(e) => apply(e.target.value, edited)} />
      <span className="affix">%</span>
    </div>
  );
  return (
    <div>
      <label className="field-label">{f.l}</label>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {cell(from, "from")}
        <span style={{ fontSize: 12, color: "var(--stone)", flexShrink: 0 }}>to</span>
        {cell(to, "to")}
      </div>
    </div>
  );
}

/* ── "[n]% if paid within [n] [unit]" ───────────────────────────────────── */
function PctWithinField({ f }: { f: CriteriaFieldDef }) {
  const units = ["Days", "Weeks", "Months"];
  const init = (f.v as PctWithinValue | null | undefined) || ({} as Partial<PctWithinValue>);
  const [pct, setPct] = React.useState(init.pct || "");
  const [n, setN] = React.useState(init.n || "");
  const [unit, setUnit] = React.useState(init.unit || "Days");
  const pctMask = (v: string) => {
    let d = v.replace(/\D/g, "").slice(0, 3);
    if (d !== "" && parseInt(d, 10) > 100) d = "100";
    return d;
  };
  const num = (v: string) => v.replace(/\D/g, "").slice(0, 4);
  return (
    <div>
      <label className="field-label">{f.l}</label>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div className="input-group" style={{ gap: 8, flex: "0 1 90px", minWidth: 80 }}>
          <input placeholder="-" inputMode="numeric" value={pct} onChange={(e) => setPct(pctMask(e.target.value))} />
          <span className="affix">%</span>
        </div>
        <span style={{ fontSize: 12, color: "var(--stone)", flexShrink: 0 }}>if paid within</span>
        <div className="input-group" style={{ gap: 0, paddingRight: 0, flex: "1 1 120px", minWidth: 110 }}>
          <input placeholder="-" inputMode="numeric" value={n} onChange={(e) => setN(num(e.target.value))} style={{ paddingLeft: 0 }} />
          <div style={{ position: "relative", display: "inline-flex", alignItems: "center", borderLeft: "1px solid var(--ash)" }}>
            <select
              value={unit}
              aria-label={f.l + " unit"}
              onChange={(e) => setUnit(e.target.value)}
              style={{
                appearance: "none", WebkitAppearance: "none", cursor: "pointer",
                background: "transparent", border: "none", outline: "none",
                color: "var(--ivory)",
                fontFamily: "var(--font-ui)",
                fontSize: 13, lineHeight: 1,
                padding: "10px 24px 10px 10px",
              }}
            >
              {units.map((u) => (
                <option key={u} value={u} style={{ background: "var(--charcoal)", color: "var(--ivory)" }}>{u}</option>
              ))}
            </select>
            <svg width="8" height="5" viewBox="0 0 8 5" fill="none" aria-hidden="true"
              style={{ position: "absolute", right: 9, top: "50%", marginTop: -2, pointerEvents: "none", color: "var(--stone)" }}>
              <path d="M1 1 L4 4 L7 1" stroke="currentColor" strokeWidth="1" />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Repeatable per-position numeric ranges ─────────────────────────────── */
function susOrdinal(k: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = k % 100;
  return k + (s[(v - 20) % 10] || s[v] || s[0]);
}
function PositionRangesField({ f }: { f: CriteriaFieldDef }) {
  const initRows = f.v as PositionRangeRow[] | null | undefined;
  const [rows, setRows] = React.useState<PositionRangeRow[]>(initRows && initRows.length ? initRows : [{ from: "", to: "" }]);
  const dec = (v: string) => {
    let d = v.replace(/[^\d.]/g, "");
    const i = d.indexOf(".");
    if (i !== -1) d = d.slice(0, i + 1) + d.slice(i + 1).replace(/\./g, "").slice(0, 2);
    return d.slice(0, 6);
  };
  const setCell = (idx: number, key: keyof PositionRangeRow, raw: string) =>
    setRows((rs) => rs.map((r, i) => (i === idx ? { ...r, [key]: dec(raw) } : r)));
  const addRow = () => setRows((rs) => [...rs, { from: "", to: "" }]);
  const removeRow = (idx: number) => setRows((rs) => rs.filter((_, i) => i === idx ? false : true));
  return (
    <div>
      <label className="field-label">{f.l}</label>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {rows.length === 0 && (
          <span style={{ fontSize: 13, color: "var(--stone)", padding: "10px 0 2px" }}>Not stated</span>
        )}
        {rows.map((r, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="eyebrow" style={{ width: 32, flexShrink: 0, fontSize: 11, color: "var(--silver)" }}>{susOrdinal(i + 1)}</span>
            <div className="input-group" style={{ flex: "1 1 70px", minWidth: 60 }}>
              <input placeholder="Not stated" inputMode="decimal" value={r.from} onChange={(e) => setCell(i, "from", e.target.value)} />
            </div>
            <span style={{ fontSize: 12, color: "var(--stone)", flexShrink: 0 }}>to</span>
            <div className="input-group" style={{ flex: "1 1 70px", minWidth: 60 }}>
              <input placeholder="Not stated" inputMode="decimal" value={r.to} onChange={(e) => setCell(i, "to", e.target.value)} />
            </div>
            <button
              onClick={() => removeRow(i)}
              aria-label={"Remove " + susOrdinal(i + 1) + " position"}
              title="Remove position"
              style={{
                flexShrink: 0, background: "none", border: "none", padding: 6,
                cursor: "pointer", color: "var(--stone)",
                display: "inline-flex", transition: "color 300ms",
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = "var(--error)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = "var(--stone)"; }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path d="M2.5 2.5 L9.5 9.5 M9.5 2.5 L2.5 9.5" stroke="currentColor" strokeWidth="1.2" />
              </svg>
            </button>
          </div>
        ))}
        <div>
          <button className="expand-toggle" onClick={addRow} style={{ color: "var(--silver)" }}>+ Add position</button>
        </div>
      </div>
    </div>
  );
}

/* ── Repeatable clawback tiers ──────────────────────────────────────────── */
function ClawbackTiersField({ f }: { f: CriteriaFieldDef }) {
  const initRows = f.v as ClawbackTierRow[] | null | undefined;
  const [rows, setRows] = React.useState<ClawbackTierRow[]>(initRows && initRows.length ? initRows : [{ pct: "", days: "" }]);
  const pctMask = (v: string) => {
    let d = v.replace(/\D/g, "").slice(0, 3);
    if (d !== "" && parseInt(d, 10) > 100) d = "100";
    return d;
  };
  const dayMask = (v: string) => v.replace(/\D/g, "").slice(0, 4);
  const setCell = (idx: number, key: keyof ClawbackTierRow, raw: string) =>
    setRows((rs) => rs.map((r, i) => (i === idx ? { ...r, [key]: (key === "pct" ? pctMask : dayMask)(raw) } : r)));
  const addRow = () => setRows((rs) => [...rs, { pct: "", days: "" }]);
  const removeRow = (idx: number) => setRows((rs) => rs.filter((_, i) => i === idx ? false : true));
  const rowError = (i: number) => {
    if (i === 0) return false;
    const cur = rows[i], prev = rows[i - 1];
    if (cur.pct === "" || cur.days === "" || prev.pct === "" || prev.days === "") return false;
    return Number(cur.pct) < Number(prev.pct) && Number(cur.days) <= Number(prev.days);
  };
  const anyError = rows.some((_, i) => rowError(i));
  return (
    <div>
      <label className="field-label">{f.l}</label>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {rows.length === 0 && (
          <span style={{ fontSize: 13, color: "var(--stone)", padding: "10px 0 2px" }}>Not stated</span>
        )}
        {rows.map((r, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div className="input-group" style={{ flex: "1 1 64px", minWidth: 56 }}>
              <input placeholder="Not stated" inputMode="numeric" value={r.pct} onChange={(e) => setCell(i, "pct", e.target.value)} />
              <span className="affix">%</span>
            </div>
            <span style={{ fontSize: 12, color: "var(--stone)", flexShrink: 0 }}>under</span>
            <div className="input-group" style={{ flex: "1 1 64px", minWidth: 56, borderColor: rowError(i) ? "var(--error)" : undefined }}>
              <input placeholder="Not stated" inputMode="numeric" value={r.days} onChange={(e) => setCell(i, "days", e.target.value)} aria-invalid={rowError(i) || undefined} />
              <span className="affix">days</span>
            </div>
            <button
              onClick={() => removeRow(i)}
              aria-label={"Remove tier " + (i + 1)}
              title="Remove tier"
              style={{
                flexShrink: 0, background: "none", border: "none", padding: 6,
                cursor: "pointer", color: "var(--stone)",
                display: "inline-flex", transition: "color 300ms",
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = "var(--error)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = "var(--stone)"; }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path d="M2.5 2.5 L9.5 9.5 M9.5 2.5 L2.5 9.5" stroke="currentColor" strokeWidth="1.2" />
              </svg>
            </button>
          </div>
        ))}
        {anyError && (
          <span style={{ fontSize: 12, color: "var(--error)", lineHeight: 1.4 }}>A lower % must allow more days than the tier above.</span>
        )}
        <div>
          <button className="expand-toggle" onClick={addRow} style={{ color: "var(--silver)" }}>+ Add tier</button>
        </div>
      </div>
    </div>
  );
}

/* ── Field dispatcher ───────────────────────────────────────────────────── */
export function CriteriaField({ f }: { f: CriteriaFieldDef }) {
  const [val, setVal] = React.useState<string>((f.v as string) || "");
  // Report simple field values (num / money / select / plain text) to the collector. Array +
  // composite types report through their own widgets (MultiSelectField) or are not driving fields,
  // so they are excluded here to avoid clobbering their selection with this empty `val`.
  const simpleField = f.t === undefined || f.t === "num" || f.t === "money";
  useReportCriteriaValue(f.l, val, simpleField);
  if (f.t === "states") return <MultiSelectField f={f} options={SUS_STATES} />;
  if (f.t === "multi") return <MultiSelectField f={f} options={f.m} />;
  if (f.t === "industries") return <MultiSelectField f={f} options={[]} groups={SUS_INDUSTRY_TAXONOMY} />;
  if (f.t === "compare") return <CompareField f={f} />;
  if (f.t === "rangeunit") return <RangeUnitField f={f} />;
  if (f.t === "pctrange") return <PctRangeField f={f} />;
  if (f.t === "pctwithin") return <PctWithinField f={f} />;
  if (f.t === "positionranges") return <PositionRangesField f={f} />;
  if (f.t === "clawbacktiers") return <ClawbackTiersField f={f} />;
  if (f.t === "ficoadb") return <FicoAdbField f={f} />;
  if (f.t === "renewal") return <RenewalField f={f} />;
  if (f.t === "volumebonus") return <VolumeBonusField f={f} />;
  if (f.t === "num" || f.t === "money") {
    const mask =
      f.t === "money"
        ? (v: string) => {
            const d = v.replace(/\D/g, "").slice(0, 12);
            return d === "" ? "" : parseInt(d, 10).toLocaleString("en-US");
          }
        : (v: string) => {
            let d = v.replace(/\D/g, "").slice(0, 6);
            if (d !== "" && f.max != null && parseInt(d, 10) > f.max) d = String(f.max);
            return d;
          };
    return (
      <div>
        <label className="field-label">{f.l}</label>
        <div className="input-group">
          {f.t === "money" && <span className="affix">$</span>}
          <input
            placeholder="Not stated"
            inputMode="numeric"
            value={val}
            onChange={(e) => setVal(mask(e.target.value))}
          />
          {f.u && <span className="affix">{f.u}</span>}
        </div>
      </div>
    );
  }
  if (f.o) {
    return (
      <div>
        <label className="field-label">{f.l}</label>
        <div style={{ position: "relative" }}>
          <select
            className="input"
            value={val}
            onChange={(e) => setVal(e.target.value)}
            style={{
              appearance: "none", WebkitAppearance: "none", cursor: "pointer",
              paddingRight: 36, color: val === "" ? "var(--stone)" : "var(--ivory)",
            }}
          >
            <option value="" style={{ background: "var(--charcoal)", color: "var(--stone)" }}>Not stated</option>
            {f.o.map((o) => (
              <option key={o} value={o} style={{ background: "var(--charcoal)", color: "var(--ivory)" }}>{o}</option>
            ))}
          </select>
          <svg
            width="10" height="6" viewBox="0 0 10 6" fill="none" aria-hidden="true"
            style={{ position: "absolute", right: 14, top: "50%", marginTop: -3, pointerEvents: "none", color: "var(--stone)" }}
          >
            <path d="M1 1 L5 5 L9 1" stroke="currentColor" strokeWidth="1" />
          </svg>
        </div>
      </div>
    );
  }
  return (
    <div>
      <label className="field-label">{f.l}</label>
      <input
        className="input"
        placeholder="Not stated"
        value={val}
        onChange={(e) => setVal(e.target.value)}
      />
    </div>
  );
}

/* ── Collapsible criteria section ───────────────────────────────────────── */
export function CriteriaSection({ s, defaultOpen }: { s: CriteriaSectionDef; defaultOpen?: boolean }) {
  const [open, setOpen] = React.useState(!!defaultOpen);
  const stated = s.fields.filter((f) => f.v).length;
  return (
    <div style={{ borderTop: "1px solid var(--ash)" }}>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        style={{
          display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 16,
          width: "100%", background: "none", border: "none", cursor: "pointer",
          padding: "16px 0", textAlign: "left",
        }}
      >
        <span className="eyebrow" style={{ color: open ? "var(--ivory)" : "var(--stone)", transition: "color 300ms" }}>{s.section}</span>
        <span style={{ display: "flex", alignItems: "baseline", gap: 16 }}>
          <span className="tnum" style={{ fontSize: 12, color: "var(--stone)" }}>{stated} of {s.fields.length} stated</span>
          <span className="expand-toggle" style={{ color: open ? "var(--silver)" : "var(--stone)" }}>{open ? "−" : "+"}</span>
        </span>
      </button>
      {open && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "14px 24px", padding: "4px 0 24px" }}>
          {s.fields.map((f) => <CriteriaField key={f.l} f={f} />)}
        </div>
      )}
    </div>
  );
}

/* ── Lender information section (top of the criteria editor) ────────────── */
// The editable lender contact block. Uses the shared validated field components (single source for
// email/phone/url masking + validation); inside the Lenders screen's useFieldFormController() the
// "Save as version N" button is gated on validity. Names are unique so each field registers cleanly.
export function LenderInfoSection({
  initial,
  onInfoChange,
}: {
  initial?: { name?: string; status?: string; rep?: string; email?: string; phone?: string; site?: string };
  /** Reports the lender name + status up to the editor so a New-lender Save can create the lender. */
  onInfoChange?: (info: { name: string; status: string }) => void;
}) {
  const [info, setInfo] = React.useState({
    name: initial?.name ?? "",
    status: initial?.status ?? "Active",
    rep: initial?.rep ?? "",
    email: initial?.email ?? "",
    phone: initial?.phone ?? "",
    site: initial?.site ?? "",
  });
  const set = (k: keyof typeof info) => (v: string) => setInfo((s) => ({ ...s, [k]: v }));
  React.useEffect(() => {
    onInfoChange?.({ name: info.name, status: info.status });
  }, [info.name, info.status, onInfoChange]);
  return (
    <div style={{ paddingBottom: 24, marginBottom: 4, borderBottom: "1px solid var(--ash)" }}>
      <div className="eyebrow" style={{ color: "var(--ivory)", paddingBottom: 16 }}>Lender information</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "14px 24px" }}>
        <TextField label="Lender name" name="lender-name" required value={info.name} onChange={set("name")} />
        <SelectField label="Status" name="lender-status" options={["Active", "Paused"]} value={info.status} onChange={set("status")} />
        <TextField label="Account rep" name="lender-rep" value={info.rep} onChange={set("rep")} />
        <EmailField label="Rep email" name="lender-email" value={info.email} onChange={set("email")} />
        <PhoneField label="Rep phone" name="lender-phone" value={info.phone} onChange={set("phone")} />
        <UrlField label="Website" name="lender-site" value={info.site} onChange={set("site")} />
      </div>
    </div>
  );
}

/* ── CSV template helpers (the real, client-side Blob download) ──────────── */

/** A human-readable accepted-format hint for one schema field. */
export function susFieldFormatHint(f: CriteriaFieldDef): string {
  if (f.o) return "One of: " + f.o.join(" | ");
  switch (f.t) {
    case "num": return "Number" + (f.u ? " (" + f.u + ")" : "") + (f.max != null ? ", max " + f.max : "");
    case "money": return "Dollar amount, e.g. 25,000";
    case "states": return "State names, comma-separated";
    case "industries": return "Industry names, comma-separated";
    case "multi": return "One or more, comma-separated" + (Array.isArray(f.m) && f.m.length && f.m.length <= 6 ? " (" + f.m.join(" | ") + ")" : "");
    case "rangeunit": return "Range with units, e.g. 4 Months to 14 Months";
    case "pctrange": return "Percent range, e.g. 10% to 20%";
    case "pctwithin": return "Percent within a period, e.g. 10% within 30 Days";
    case "positionranges": return "Per-position ranges, e.g. 1st 1.24-1.38; 2nd 1.38-1.49";
    case "ficoadb": return "FICO and balance, e.g. FICO 600 and ADB $5,000";
    case "renewal": return "Percent paid plus conditions, e.g. 50% and No missed payments";
    case "compare": return "Comparator and amount, e.g. > 50,000";
    case "clawbacktiers": return "Tiers, e.g. 100% under 30 days; 50% under 60 days";
    case "volumebonus": return "Bonus, e.g. +1 pts above 500,000 per month funded";
    default: return "Text";
  }
}

/** Build the CSV body from the criteria schema — the blank sheet a broker fills in. */
export function susCriteriaTemplateCSV(): string {
  const esc = (s: unknown) => {
    const str = String(s == null ? "" : s);
    return /[",\n]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
  };
  const rows: string[][] = [["Section", "Criterion", "Value", "Format / accepted values"]];
  rows.push(["Lender", "Lender name", "", "Text"]);
  rows.push(["Lender", "Criteria effective date", "", "YYYY-MM-DD"]);
  SUS_LENDER_SCHEMA.forEach((s) => {
    s.fields.forEach((f) => {
      rows.push([s.section, f.l, "", susFieldFormatHint(f)]);
    });
  });
  return rows.map((r) => r.map(esc).join(",")).join("\r\n");
}

/** Trigger a client-side download of the criteria CSV template. */
export function susDownloadTemplate(): void {
  const blob = new Blob([susCriteriaTemplateCSV()], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "lender-criteria-template.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
