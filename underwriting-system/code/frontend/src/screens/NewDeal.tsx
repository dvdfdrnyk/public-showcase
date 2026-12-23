import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { ScreenHeader, Card, Banner, Chip } from "@/components/sus";
import { FileUpload } from "@/components/FileUpload";
import { DEAL_DOC_COPY, type DealFileType } from "@/components/DealDocuments";
import { DealTabs } from "@/components/DealTabs";
import {
  CurrencyField,
  DateField,
  EinField,
  EmailField,
  EntityTypeField,
  IndustryField,
  PercentField,
  PhoneField,
  SsnField,
  StateField,
  TextField,
  ZipField,
  useFieldFormController,
  type IndustryGroup,
} from "@/components/fields";
import { monthsSince, parseDate } from "@/lib/fieldFormats";
import { isLiveMode, useDataSource } from "@/lib/dataSource";
import { createDeal, uploadDealFiles, fetchDeals } from "@/lib/api";
import { useSelectedDeal } from "@/lib/selectedDeal";

// Screen 3: New deal intake. The form fields are the SHARED, validated components from
// @/components/fields (the single source for date / phone / EIN / state / industry / etc.) wired
// onto the LIVE create + upload flow.
//
// LIVE FLOW: on "Begin processing" in live mode we createDeal(dto) -> selectDeal(newId, legalName)
//   -> uploadDealFiles(id, fileType, group) for each file-type group (real File objects) -> navigate
//   to /deals/:id/processing. The consent gate disables submit until a `consent` file is present
//   (defense in depth; the API hard-blocks send without consent). The BUSINESS block is wrapped in a
//   field-form controller, so submit is also blocked until its required fields validate. Seed mode
//   keeps the intake-shell demonstration (no API call).
//
// DTO MAPPING (CreateDealDto): merchantName <- DBA or legal name; legalName/dba/ein direct; naics <-
//   the first 2-6 digit run of the selected industry's taxonomy code; state <- the StateField code;
//   timeInBusinessMonths <- whole months since the business start date; entityType <- the
//   EntityTypeField value (already the API enum).
//
// OWNER block: rendered with the same shared components but kept UI-ONLY (not sent; no API slot yet —
// flagged in the report). It sits OUTSIDE the business field-form so empty owner fields never block
// the live create; each still masks + format-validates on blur.

// Industry restriction taxonomy v3 (static form scaffolding). Powers the searchable industry picker;
// the selected row carries its NAICS, from which the DTO naics code is derived.
const SUS_INDUSTRY_TAXONOMY: IndustryGroup[] = [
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

// First 2-6 digit run from a taxonomy NAICS code (ranges/lists -> the leading code).
function naicsCode(code: string | null): string {
  if (!code) return "";
  const m = /\d{2,6}/.exec(code);
  return m ? m[0] : "";
}

const INTAKE_TYPES: DealFileType[] = ["statement", "consent"];

interface TaggedFile {
  id: string;
  name: string;
  fileType: DealFileType;
  /** The actual File object, retained so the live submit can upload it (not just the name). */
  file: File;
}

let fileSeq = 0;
let ownerSeq = 0;

/** One owner's intake form state. Lifted to the screen so the live submit can send the owners. */
interface OwnerForm {
  id: number;
  first: string;
  last: string;
  email: string;
  phone: string;
  dob: string;
  ssn: string;
  pct: string;
  home: string;
  apt: string;
  city: string;
  state: string;
  zip: string;
}

function emptyOwner(): OwnerForm {
  return { id: ownerSeq++, first: "", last: "", email: "", phone: "", dob: "", ssn: "", pct: "", home: "", apt: "", city: "", state: "", zip: "" };
}

/**
 * One owner's intake block — CONTROLLED (state lifted to the screen) so its owners are sent at
 * creation. Required fields (name / email / phone / ownership) validate + block submit via the
 * surrounding field-form. SSN / DOB / home address are captured but NEVER stored (Phase 11 PII), so
 * SSN is not blocking-required here. Field names are keyed by the stable owner id for registration.
 */
function OwnerFields({
  ordinal,
  value,
  onChange,
  onRemove,
}: {
  ordinal: number;
  value: OwnerForm;
  onChange: (next: OwnerForm) => void;
  onRemove?: () => void;
}) {
  const set = (k: keyof OwnerForm) => (v: string) => onChange({ ...value, [k]: v });
  const n = (field: string) => `owner-${value.id}-${field}`;
  return (
    <div style={onRemove ? { marginTop: 24, paddingTop: 20, borderTop: "1px solid var(--ash)" } : undefined}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
        <span className="eyebrow" style={{ color: "var(--silver)" }}>Owner {ordinal}</span>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={"Remove owner " + ordinal}
            title="Remove owner"
            style={{ background: "none", border: "none", cursor: "pointer", padding: 4, display: "inline-flex", color: "var(--stone)", transition: "color 300ms" }}
            onMouseEnter={(e) => { e.currentTarget.style.color = "var(--error)"; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = "var(--stone)"; }}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M2.5 2.5 L9.5 9.5 M9.5 2.5 L2.5 9.5" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          </button>
        )}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignContent: "start" }}>
        <TextField label="First name" name={n("first")} required value={value.first} onChange={set("first")} />
        <TextField label="Last name" name={n("last")} required value={value.last} onChange={set("last")} />
        <EmailField label="Email" name={n("email")} required value={value.email} onChange={set("email")} />
        <PhoneField label="Phone" name={n("phone")} required value={value.phone} onChange={set("phone")} />
        <DateField label="Date of birth" name={n("dob")} value={value.dob} onChange={set("dob")} />
        <SsnField label="SSN" name={n("ssn")} value={value.ssn} onChange={set("ssn")} />
        <PercentField label="Ownership %" name={n("pct")} required value={value.pct} onChange={set("pct")} />
        <TextField label="Home address" name={n("home")} span value={value.home} onChange={set("home")} />
        <TextField label="Apt or unit" name={n("apt")} value={value.apt} onChange={set("apt")} />
        <TextField label="City" name={n("city")} value={value.city} onChange={set("city")} />
        <StateField label="State" name={n("state")} value={value.state} onChange={set("state")} />
        <ZipField label="ZIP" name={n("zip")} value={value.zip} onChange={set("zip")} />
      </div>
    </div>
  );
}

const SUBMIT_SUMMARY = "Fix the highlighted fields before submitting.";

export default function NewDeal() {
  const navigate = useNavigate();
  const { selectDeal } = useSelectedDeal();
  // Validation coordinator for the BUSINESS block (gates "Begin processing").
  const form = useFieldFormController();

  // DTO-feeding state (the live submit reads these).
  const [legalName, setLegalName] = useState("");
  const [dba, setDba] = useState("");
  const [ein, setEin] = useState("");
  const [entityType, setEntityType] = useState("Corp");
  const [industryName, setIndustryName] = useState("");
  const [industryNaics, setIndustryNaics] = useState<string | null>(null);
  const [bizState, setBizState] = useState("");
  const [startDate, setStartDate] = useState("");
  const [bizAddress, setBizAddress] = useState("");
  const [bizSecondary, setBizSecondary] = useState("");
  const [bizCity, setBizCity] = useState("");
  const [bizZip, setBizZip] = useState("");
  const [requestedAmount, setRequestedAmount] = useState("");
  const [useOfFunds, setUseOfFunds] = useState("");

  const [files, setFiles] = useState<TaggedFile[]>([]);
  // Owners captured at intake (owner 1 always present); sent to the API on create (#2).
  const [owners, setOwners] = useState<OwnerForm[]>(() => [emptyOwner()]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Two ways to start a deal: type the details, or upload the signed application.
  const [entryMode, setEntryMode] = useState<"manual" | "application">("manual");

  const addOwner = () => setOwners((xs) => [...xs, emptyOwner()]);
  const removeOwner = (id: number) => setOwners((xs) => xs.filter((o) => o.id !== id));
  const setOwnerAt = (id: number, next: OwnerForm) =>
    setOwners((xs) => xs.map((o) => (o.id === id ? next : o)));

  // Once every required field is valid again, drop the stale validation summary so it never lingers
  // after the user corrects the offending field (it re-appears only on the next blocked submit).
  // Keyed on the validated business fields + owners so it runs on a field edit (after the field
  // re-registers its validity) — NOT on the submit click, which flips the reveal flag and would
  // transiently read an empty registry. The functional updater leaves a real submit error intact.
  useEffect(() => {
    setSubmitError((e) => (e === SUBMIT_SUMMARY && form.isValid() ? null : e));
    // form.isValid is stable; these are the validated fields whose edits can restore validity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [legalName, ein, entityType, industryName, industryNaics, bizState, startDate, bizAddress, bizCity, bizZip, owners]);

  // The consent gate: "Begin processing" stays disabled until a file tagged `consent` is present.
  const hasAuthorization = useMemo(() => files.some((f) => f.fileType === "consent"), [files]);

  // Live duplicate check: match the entered legal name / DBA against existing deals (name match; the
  // server-side EIN-exact + fuzzy dup-guard still runs at match/send). Banner shows only on a real hit.
  const { data: existingDeals } = useDataSource("deals", () => fetchDeals());
  const dupMatch = useMemo(() => {
    const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
    const name = norm(legalName);
    const alt = norm(dba);
    if (name.length === 0 && alt.length === 0) return undefined;
    return (existingDeals ?? []).find((d) => {
      const dn = norm(d.legalName);
      if (name.length > 0 && dn === name) return true;
      if (alt.length > 0 && dn === alt) return true;
      return false;
    });
  }, [existingDeals, legalName, dba]);

  // Stage files under a FIXED type (the card they were dropped into), retaining the real File objects.
  const stageFiles = useCallback((fileType: DealFileType, incoming: File[]) => {
    const list: TaggedFile[] = incoming.map((f) => ({
      id: `f${fileSeq++}`,
      name: f.name,
      file: f,
      fileType,
    }));
    setFiles((prev) => [...prev, ...list]);
  }, []);
  const stagedFor = (fileType: DealFileType) => files.filter((f) => f.fileType === fileType);
  function removeFile(id: string) {
    setFiles((prev) => prev.filter((f) => f.id !== id));
  }

  async function beginProcessing() {
    // Block while a required business field is invalid; reveal every error at once.
    if (!form.isValid()) {
      form.reveal();
      setSubmitError(SUBMIT_SUMMARY);
      return;
    }
    // Seed mode keeps the intake-shell demonstration (no API call).
    if (!isLiveMode()) {
      toast("Demo copy: nothing was sent. Deal intake runs in the full local stack.");
      return;
    }
    // Send the entered owners (the five non-sensitive fields); drop fully-empty owner blocks.
    const ownersPayload = owners
      .map((o) => ({
        firstName: o.first.trim(),
        lastName: o.last.trim(),
        email: o.email.trim(),
        phone: o.phone.trim(),
        ownershipPct: o.pct === "" ? null : Number(o.pct),
      }))
      .filter((o) => o.firstName || o.lastName || o.email || o.phone || o.ownershipPct != null);

    const dto = {
      merchantName: dba.trim() || legalName.trim(),
      legalName: legalName.trim(),
      dba: dba.trim() || undefined,
      ein,
      naics: naicsCode(industryNaics),
      state: bizState,
      timeInBusinessMonths: monthsSince(parseDate(startDate)),
      entityType: entityType || "Corp",
      owners: ownersPayload.length > 0 ? ownersPayload : undefined,
    };

    setSubmitError(null);
    setSubmitting(true);
    try {
      const { id } = await createDeal(dto);

      // Group the staged files by their fileType and upload each group as one multipart request.
      const groups = new Map<DealFileType, File[]>();
      for (const f of files) {
        const arr = groups.get(f.fileType) ?? [];
        arr.push(f.file);
        groups.set(f.fileType, arr);
      }
      for (const [fileType, group] of groups) {
        await uploadDealFiles(id, fileType, group);
      }

      selectDeal(id, dto.legalName);
      navigate(`/deals/${id}/processing`);
    } catch {
      setSubmitError("Could not create the deal. Check the form and try again shortly.");
      setSubmitting(false);
    }
  }

  return (
    <div>
      <DealTabs />
      <ScreenHeader
        eyebrow="Overview"
        title="New Deal"
        sub="Merchant intake. Three months of statements and a signed application are required. Required fields are marked with an asterisk."
      />
      {/* Two entry paths: type the details, or upload the signed application as the source. */}
      <div
        role="tablist"
        aria-label="Deal entry method"
        style={{
          display: "inline-flex",
          marginBottom: 16,
          border: "1px solid var(--ash)",
          borderRadius: 4,
          overflow: "hidden",
        }}
      >
        {([
          { id: "manual", label: "Enter details manually" },
          { id: "application", label: "Upload application" },
        ] as const).map((opt) => {
          const active = entryMode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setEntryMode(opt.id)}
              style={{
                fontFamily: "var(--font-ui)",
                padding: "10px 18px",
                fontSize: 11,
                textTransform: "uppercase",
                letterSpacing: "0.14em",
                border: "none",
                cursor: "pointer",
                background: active ? "var(--charcoal)" : "transparent",
                color: active ? "var(--ivory)" : "var(--stone)",
                transition: "color 300ms, background-color 300ms",
              }}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      {dupMatch ? (
        <div style={{ marginBottom: 24 }}>
          <Banner
            tone="warning"
            action={
              <button
                className="btn secondary small"
                onClick={() => {
                  selectDeal(dupMatch.id, dupMatch.legalName);
                  navigate(`/deals/${dupMatch.id}/processing`);
                }}
              >
                View existing deal
              </button>
            }
          >
            Possible duplicate: {dupMatch.legalName}, name match, last submitted {dupMatch.submittedDate}.
          </Banner>
        </div>
      ) : null}
      {entryMode === "application" ? (
        <div style={{ marginBottom: 16 }}>
          <Card title="Application">
            <p style={{ margin: "0 0 16px", fontSize: 13, color: "var(--stone)" }}>
              Upload the signed application as the source for this deal. The merchant details are read
              from it, so you do not retype them. Automatic detail extraction is being finalized;
              confirm the business details below to create the deal.
            </p>
            <FileUpload
              title={DEAL_DOC_COPY.application.title}
              description={DEAL_DOC_COPY.application.description}
              info={DEAL_DOC_COPY.application.info}
              onUpload={(chosen) => stageFiles("application", chosen)}
            >
              {stagedFor("application").length === 0 ? (
                <p style={{ margin: "16px 0 0", fontSize: 13, color: "var(--stone)" }}>Nothing staged yet.</p>
              ) : (
                <div>
                  {stagedFor("application").map((f, i) => (
                    <div
                      key={f.id}
                      style={{
                        display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16,
                        padding: "10px 0", borderTop: i === 0 ? "none" : "1px solid var(--ash)", fontSize: 13,
                      }}
                    >
                      <span className="tnum" style={{ color: "var(--ivory)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {f.name}
                      </span>
                      <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                        <Chip status="Complete">Staged</Chip>
                        <button type="button" className="btn secondary small" aria-label={"Remove " + f.name} onClick={() => removeFile(f.id)}>
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </FileUpload>
          </Card>
        </div>
      ) : null}
      {/* Owners + Business — wrapped in one field-form controller so required owner AND business
          fields gate "Begin processing". */}
      <form.Provider>
        <div style={{ display: "grid", gridTemplateColumns: entryMode === "manual" ? "1fr 1fr" : "1fr", gap: 16, marginBottom: 16, alignItems: "start" }}>
          {entryMode === "manual" ? (
            <Card title={owners.length > 1 ? "Owners" : "Merchant"}>
              {owners.map((o, idx) => (
                <OwnerFields
                  key={o.id}
                  ordinal={idx + 1}
                  value={o}
                  onChange={(next) => setOwnerAt(o.id, next)}
                  onRemove={idx > 0 ? () => removeOwner(o.id) : undefined}
                />
              ))}
              <div style={{ marginTop: 20 }}>
                <button type="button" className="expand-toggle" onClick={addOwner} style={{ color: "var(--silver)" }}>+ Add owner</button>
              </div>
            </Card>
          ) : null}
          <Card title="Business">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignContent: "start" }}>
              <TextField label="Legal name" name="legalName" required value={legalName} onChange={setLegalName} />
              <TextField label="DBA" name="dba" value={dba} onChange={setDba} />
              <EinField label="EIN" name="ein" required value={ein} onChange={setEin} />
              <EntityTypeField label="Entity type" name="entityType" value={entityType} onChange={setEntityType} />
              <IndustryField
                label="Industry"
                name="industry"
                required
                value={industryName}
                taxonomy={SUS_INDUSTRY_TAXONOMY}
                onChange={(n, code) => { setIndustryName(n); setIndustryNaics(code); }}
              />
              <DateField label="Business start date" name="startDate" required value={startDate} onChange={setStartDate} />
              <TextField label="Business address" name="bizAddress" span required value={bizAddress} onChange={setBizAddress} />
              <TextField label="Secondary address" name="bizSecondary" placeholder="Suite, floor, unit" value={bizSecondary} onChange={setBizSecondary} />
              <TextField label="City" name="bizCity" required value={bizCity} onChange={setBizCity} />
              <StateField label="State" name="bizState" required value={bizState} onChange={setBizState} />
              <ZipField label="ZIP" name="bizZip" required value={bizZip} onChange={setBizZip} />
              <CurrencyField label="Requested amount" name="requestedAmount" value={requestedAmount} onChange={setRequestedAmount} />
              <TextField label="Use of funds" name="useOfFunds" value={useOfFunds} onChange={setUseOfFunds} />
            </div>
          </Card>
        </div>
      </form.Provider>
      {/* Documents — one upload card per type. Files are STAGED here, then uploaded grouped by type
          once the deal is created on "Begin processing". */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16, alignItems: "start" }}>
        {INTAKE_TYPES.map((t) => (
          <FileUpload
            key={t}
            title={DEAL_DOC_COPY[t].title}
            description={DEAL_DOC_COPY[t].description}
            info={DEAL_DOC_COPY[t].info}
            onUpload={(chosen) => stageFiles(t, chosen)}
          >
            {stagedFor(t).length === 0 ? (
              <p style={{ margin: "16px 0 0", fontSize: 13, color: "var(--stone)" }}>Nothing staged yet.</p>
            ) : (
              <div>
                {stagedFor(t).map((f, i) => (
                  <div
                    key={f.id}
                    style={{
                      display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16,
                      padding: "10px 0", borderTop: i === 0 ? "none" : "1px solid var(--ash)", fontSize: 13,
                    }}
                  >
                    <span className="tnum" style={{ color: "var(--ivory)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {f.name}
                    </span>
                    <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                      <Chip status="Complete">Staged</Chip>
                      <button
                        type="button"
                        className="btn secondary small"
                        aria-label={"Remove " + f.name}
                        onClick={() => removeFile(f.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </FileUpload>
        ))}
      </div>
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between", gap: 24,
        border: "1px solid var(--ash)", borderRadius: 4, padding: "16px 24px",
      }}>
        <p style={{ margin: 0, fontSize: 13, color: hasAuthorization ? "var(--positive)" : "var(--warning)" }}>
          {hasAuthorization
            ? "Signed merchant authorization received."
            : "Signed merchant authorization required before any submission."}
        </p>
        <div style={{ display: "flex", gap: 12 }}>
          <button className="btn secondary" onClick={() => toast("Draft saving is not yet wired in this demo.")}>Save draft</button>
          <button
            className="btn"
            disabled={!hasAuthorization || submitting}
            title={hasAuthorization ? undefined : "Authorization file missing"}
            onClick={beginProcessing}
          >
            {submitting ? "Creating deal" : "Begin processing"}
          </button>
        </div>
      </div>
      {submitError && <p style={{ margin: "12px 0 0", fontSize: 13, color: "var(--error)" }}>{submitError}</p>}
    </div>
  );
}
