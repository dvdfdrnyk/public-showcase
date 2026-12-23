import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";

import { DealFrame } from "@/components/DealFrame";
import { DealDocuments, DEAL_DOC_COPY } from "@/components/DealDocuments";
import { Card, EmptyState } from "@/components/sus";
import {
  CurrencyField,
  DateField,
  EinField,
  EmailField,
  EntityTypeField,
  NaicsField,
  PercentField,
  PhoneField,
  ReadonlyField,
  StateField,
  TextField,
  ZipField,
  useFieldFormController,
} from "@/components/fields";
import { maskInt, formatDate, finalizeCurrency } from "@/lib/fieldFormats";
import { isLiveMode, useDataSource } from "@/lib/dataSource";
import {
  fetchDealRecord,
  updateDealRecord,
  type UpdateDealRecordBody,
  type UploadFilesResult,
} from "@/lib/api";
import { useSelectedDeal } from "@/lib/selectedDeal";
import {
  dealRecord as seedRecord,
  type BusinessRecord,
  type OwnerRecord,
} from "@/seed/seedData";

/*
  Screen 5: Merchant profile — the EDITABLE merchant record (the Merchant Profile editing feature).

  Two record cards — Business owners + Business — bound to the live record from GET /deals/:id/record
  and saved with PATCH /deals/:id. The business identity + the owners' contact/ownership fields are
  fully editable and validated (shared field components from @/components/fields). A company can have
  multiple owners (add / remove). Save is BLOCKED while any field is invalid (errors reveal on save).

  SENSITIVE FIELDS (owner SSN / date of birth / home address): part of the record contract and shown
  on the card, but READ-ONLY and empty — they are never stored at rest. The application-parser is the
  only source that fills them, at retrieval (Phase 11 PII gate).

  Seed mode renders the seed record synchronously (no backend) and Save is a demo toast; live mode
  reads the record and PATCHes the edits, then invalidates the data-source cache so the app reflows.
*/

const VALIDATION_SUMMARY = "Fix the highlighted fields before saving.";

// The application parser emits ISO dates ("2016-09-02") and unformatted money ("120000.00"), while
// the FE fields display US dates (mm/dd/yyyy) and finalized currency ("$120,000.00"). Normalize a
// loaded or auto-filled business record into those field formats so a raw parser value never shows
// (on upload OR on a later reload of the persisted record). Idempotent: already-formatted seed/user
// values pass through unchanged.
function normalizeBusinessForFields(b: BusinessRecord): BusinessRecord {
  const next = { ...b };
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(next.businessStartDate ?? "");
  if (iso) next.businessStartDate = formatDate({ y: +iso[1], mo: +iso[2], d: +iso[3] });
  if (next.requestedAmount) next.requestedAmount = finalizeCurrency(next.requestedAmount);
  return next;
}

export default function MerchantProfile() {
  const { dealId: selectedDealId } = useSelectedDeal();
  const hasDeal = selectedDealId != null;
  const live = isLiveMode();
  const enabled = live && hasDeal;
  // Resolved deal id for the documents panel + live reads (seed mode falls back to the seed record).
  const dealId = selectedDealId ?? seedRecord.dealId;
  const queryClient = useQueryClient();
  const form = useFieldFormController();

  const { data: record } = useDataSource("dealRecord", () => fetchDealRecord(dealId), {
    queryKeySuffix: [selectedDealId],
    enabled,
  });

  // Local editable copy, synced whenever the loaded record changes (deal switch / refetch).
  const [business, setBusiness] = useState<BusinessRecord | null>(null);
  const [owners, setOwners] = useState<OwnerRecord[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (record) {
      setBusiness(normalizeBusinessForFields(record.business));
      setOwners(record.owners);
      form.reset();
    }
    // form.reset is stable (useCallback); record is the meaningful dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record]);

  // Once every field is valid again, drop the stale validation summary so it never lingers after
  // the user corrects the offending field (it re-appears only on the next blocked save). Keyed on
  // the editable record so it runs on a field edit (when the field has re-registered its validity)
  // — NOT on the save click, which flips the reveal flag and would transiently read an empty
  // registry. The functional updater leaves a real save error ("Could not save…") untouched.
  useEffect(() => {
    setSaveError((e) => (e === VALIDATION_SUMMARY && form.isValid() ? null : e));
    // form.isValid is stable; business/owners are the meaningful deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business, owners]);

  // Live mode with no deal selected: a clear empty state inside the frame.
  if (live && !hasDeal) {
    return (
      <DealFrame active="profile">
        <EmptyState>Select a deal from the Deals list.</EmptyState>
      </DealFrame>
    );
  }

  if (!business) {
    return (
      <DealFrame active="profile">
        <EmptyState>Loading the merchant record.</EmptyState>
      </DealFrame>
    );
  }

  const setBiz = (k: keyof BusinessRecord, v: string | number | null) =>
    setBusiness((b) => (b ? { ...b, [k]: v } : b));
  const setOwner = (i: number, k: keyof OwnerRecord, v: string | number | null) =>
    setOwners((os) => os.map((o, idx) => (idx === i ? { ...o, [k]: v } : o)));
  const addOwner = () =>
    setOwners((os) => [
      ...os,
      { firstName: "", lastName: "", email: "", phone: "", ownershipPct: null, ssn: "", dateOfBirth: "", homeAddress: "" },
    ]);
  const removeOwner = (i: number) => setOwners((os) => os.filter((_, idx) => idx !== i));

  // The merchant's signed application is parsed on upload. Its NON-sensitive values are persisted
  // server-side immediately (overriding existing — the signed application is authoritative), so we
  // reflect them here without a Save click. The sensitive three (SSN / date of birth / home address)
  // come back ONLY in this upload response and are NEVER stored — they show for this session, then
  // revert to empty with the "re-upload to view" note on the next refetch / deal switch.
  function onApplicationUploaded(result: UploadFilesResult) {
    const parsed = result.applications?.[0];
    if (!parsed) return;
    if (parsed.ok && parsed.autofill) {
      const af = parsed.autofill;
      setBusiness((b) => (b ? normalizeBusinessForFields({ ...b, ...af.business } as BusinessRecord) : b));
      setOwners(
        af.owners.map((o) => ({
          firstName: o.firstName ?? "",
          lastName: o.lastName ?? "",
          email: o.email ?? "",
          phone: o.phone ?? "",
          ownershipPct: o.ownershipPct ?? null,
          ssn: o.ssn ?? "",
          dateOfBirth: o.dateOfBirth ?? "",
          homeAddress: o.homeAddress ?? "",
        })),
      );
      form.reset();
      toast(
        "Application parsed. The merchant record was filled and saved. SSN, date of birth, and " +
          "home address are shown for this session only and are not stored.",
      );
    } else if (parsed.needsAttention) {
      toast("Could not parse the application. The file was stored, but no fields were filled.");
    }
  }

  async function save() {
    if (!business) return;
    // Block while any field is invalid; reveal every error at once.
    if (!form.isValid()) {
      form.reveal();
      setSaveError(VALIDATION_SUMMARY);
      return;
    }
    if (!live) {
      toast("Demo copy: nothing was sent. Record edits save in the full local stack.");
      return;
    }
    // Omit empty required-identity scalars so a cleared field never 422s; free-form extras send as-is.
    const body: UpdateDealRecordBody = {
      ...(business.legalName ? { legalName: business.legalName } : {}),
      dba: business.dba,
      ...(business.ein ? { ein: business.ein } : {}),
      ...(business.naics ? { naics: business.naics } : {}),
      ...(business.state ? { state: business.state } : {}),
      ...(business.timeInBusinessMonths != null ? { timeInBusinessMonths: business.timeInBusinessMonths } : {}),
      ...(business.entityType ? { entityType: business.entityType } : {}),
      business: {
        industryName: business.industryName,
        businessStartDate: business.businessStartDate,
        businessAddress: business.businessAddress,
        secondaryAddress: business.secondaryAddress,
        city: business.city,
        zip: business.zip,
        requestedAmount: business.requestedAmount,
        useOfFunds: business.useOfFunds,
      },
      // Only the persisted owner fields — sensitive identity is never sent (see the header note).
      owners: owners.map((o) => ({
        firstName: o.firstName,
        lastName: o.lastName,
        email: o.email,
        phone: o.phone,
        ownershipPct: o.ownershipPct,
      })),
    };

    setSaveError(null);
    setSaving(true);
    try {
      await updateDealRecord(dealId, body);
      await queryClient.invalidateQueries({ queryKey: ["data-source"] });
      form.reset();
      toast("Merchant record saved.");
    } catch {
      setSaveError("Could not save the record. Check the fields and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <DealFrame active="profile">
      <form.Provider>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignItems: "stretch" }}>
          {/* Business owners — one editable block per owner; contact + ownership persist + validate,
              the sensitive identity fields are read-only (parser-sourced, never stored). */}
          <Card title="Business owners">
            {owners.length === 0 ? (
              <p style={{ margin: "0 0 16px", fontSize: 13, color: "var(--stone)" }}>No owners on file yet.</p>
            ) : null}
            {owners.map((o, i) => (
              <div
                key={i}
                style={{
                  marginTop: i === 0 ? 0 : 24,
                  paddingTop: i === 0 ? 0 : 20,
                  borderTop: i === 0 ? "none" : "1px solid var(--ash)",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
                  <span className="eyebrow" style={{ color: "var(--silver)" }}>Owner {i + 1}</span>
                  <button
                    type="button"
                    onClick={() => removeOwner(i)}
                    aria-label={"Remove owner " + (i + 1)}
                    title="Remove owner"
                    style={{ background: "none", border: "none", cursor: "pointer", padding: 4, display: "inline-flex", color: "var(--stone)", transition: "color 300ms" }}
                    onMouseEnter={(e) => { e.currentTarget.style.color = "var(--error)"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.color = "var(--stone)"; }}
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                      <path d="M2.5 2.5 L9.5 9.5 M9.5 2.5 L2.5 9.5" stroke="currentColor" strokeWidth="1.2" />
                    </svg>
                  </button>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignContent: "start" }}>
                  <TextField label="First name" name={`owner-${i}-first`} value={o.firstName} onChange={(v) => setOwner(i, "firstName", v)} />
                  <TextField label="Last name" name={`owner-${i}-last`} value={o.lastName} onChange={(v) => setOwner(i, "lastName", v)} />
                  <EmailField label="Email" name={`owner-${i}-email`} value={o.email} onChange={(v) => setOwner(i, "email", v)} />
                  <PhoneField label="Phone" name={`owner-${i}-phone`} value={o.phone} onChange={(v) => setOwner(i, "phone", v)} />
                  <PercentField
                    label="Ownership %"
                    name={`owner-${i}-pct`}
                    value={o.ownershipPct == null ? "" : String(o.ownershipPct)}
                    onChange={(v) => setOwner(i, "ownershipPct", v === "" ? null : Number(v))}
                  />
                  <ReadonlyField label="Date of birth" value={o.dateOfBirth} />
                  <ReadonlyField label="SSN" value={o.ssn} />
                  <ReadonlyField label="Home address" value={o.homeAddress} />
                </div>
              </div>
            ))}
            <div style={{ marginTop: 20 }}>
              <button type="button" className="expand-toggle" onClick={addOwner} style={{ color: "var(--silver)" }}>
                + Add owner
              </button>
            </div>
            <p style={{ margin: "16px 0 0", fontSize: 11, color: "var(--stone)" }}>
              Date of birth, SSN, and home address are read from the signed application and are not stored.
            </p>
          </Card>

          {/* Business — the editable business identity (scalar columns) + the record extras. */}
          <Card title="Business">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, alignContent: "start" }}>
              <TextField label="Legal name" name="legalName" required value={business.legalName} onChange={(v) => setBiz("legalName", v)} />
              <TextField label="DBA" name="dba" value={business.dba} onChange={(v) => setBiz("dba", v)} />
              <EinField label="EIN" name="ein" value={business.ein} onChange={(v) => setBiz("ein", v)} />
              <EntityTypeField label="Entity type" name="entityType" value={business.entityType} onChange={(v) => setBiz("entityType", v)} />
              <TextField label="Industry" name="industryName" value={business.industryName} onChange={(v) => setBiz("industryName", v)} />
              <NaicsField label="NAICS" name="naics" value={business.naics} onChange={(v) => setBiz("naics", v)} />
              <DateField label="Business start date" name="businessStartDate" value={business.businessStartDate} onChange={(v) => setBiz("businessStartDate", v)} />
              <TextField
                label="Time in business (months)"
                name="timeInBusinessMonths"
                value={business.timeInBusinessMonths == null ? "" : String(business.timeInBusinessMonths)}
                onChange={(v) => {
                  const digits = maskInt(v, 4);
                  setBiz("timeInBusinessMonths", digits === "" ? null : parseInt(digits, 10));
                }}
              />
              <TextField label="Business address" name="businessAddress" span value={business.businessAddress} onChange={(v) => setBiz("businessAddress", v)} />
              <TextField label="Secondary address" name="secondaryAddress" value={business.secondaryAddress} onChange={(v) => setBiz("secondaryAddress", v)} placeholder="Suite, floor, unit" />
              <TextField label="City" name="city" value={business.city} onChange={(v) => setBiz("city", v)} />
              <StateField label="State" name="state" value={business.state} onChange={(v) => setBiz("state", v)} />
              <ZipField label="ZIP" name="zip" value={business.zip} onChange={(v) => setBiz("zip", v)} />
              <CurrencyField label="Requested amount" name="requestedAmount" value={business.requestedAmount} onChange={(v) => setBiz("requestedAmount", v)} />
              <TextField label="Use of funds" name="useOfFunds" span value={business.useOfFunds} onChange={(v) => setBiz("useOfFunds", v)} />
            </div>
          </Card>
        </div>

        {/* Save bar. */}
        <div
          style={{
            marginTop: 16,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 24,
            border: "1px solid var(--ash)",
            borderRadius: 4,
            padding: "16px 24px",
          }}
        >
          <p style={{ margin: 0, fontSize: 13, color: saveError ? "var(--error)" : "var(--stone)" }}>
            {saveError ?? "Edit the merchant record, then save your changes."}
          </p>
          <button className="btn" disabled={saving} onClick={save}>
            {saving ? "Saving" : "Save changes"}
          </button>
        </div>
      </form.Provider>

      {/* Application upload — the merchant's signed application lives with the business record it
          populates. (Statements are on Underwriting; authorization on Review and send.) */}
      <div style={{ marginTop: 16 }}>
        <DealDocuments
          dealId={dealId}
          fileType="application"
          onUploaded={onApplicationUploaded}
          {...DEAL_DOC_COPY.application}
        />
      </div>
    </DealFrame>
  );
}
