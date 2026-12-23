import React from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";

import { Card, EmptyState } from "@/components/sus";
import {
  CriteriaCollectorProvider,
  CriteriaSection,
  DRIVING_CRITERIA_LABELS,
  LenderInfoSection,
  SUS_LENDER_SCHEMA,
  SUS_STATES,
  collectCriteriaInput,
  type CriteriaCollector,
  type CriteriaSectionDef,
  type CriteriaFieldDef,
} from "@/components/lender-criteria-fields";
import { useFieldFormController } from "@/components/fields";
import { isLiveMode } from "@/lib/dataSource";
import { useCurrentRole } from "@/lib/role";
import { saveLenderCriteria, createLender } from "@/lib/api";
import type { LenderCriteria, LenderRow } from "@/seed/seedData";

/*
  LenderCriteriaEditor — the editable lender record (lender information + the full sectioned criteria
  form + save bar). Shared by the opened-lender Criteria section (mode="edit", populated) and the New
  lender screen (mode="new", blank). Admin-only (T-10-64); a rep sees a read-only notice.

  SAVE (mode="edit", live mode): the driving criteria fields report their values into a collector
  (CriteriaCollectorProvider); on Save we map them to the engine LenderCriteriaInput and PUT a new
  criteria version via saveLenderCriteria, then invalidate the lenders queries so the row's version
  bumps and the per-lender criteria refetches. Seed mode has no backend, so it keeps a safe toast.

  SAVE (mode="new", live mode): the Lender info block reports its name + status up (onInfoChange);
  on Save we createLender then persist its first criteria version via saveLenderCriteria, refresh the
  lenders list, and open the new lender so its criteria show populated.
*/

/**
 * Overlay the LIVE criteria VALUES onto the design's criteria-form SCHEMA STRUCTURE. The schema
 * carries the full field set; we keep the structure but replace every `v` with the matching live
 * value (by label) or null ("Not stated"), so no fabricated business content renders.
 */
function overlayLiveCriteria(criteria: LenderCriteria): CriteriaSectionDef[] {
  const stateLabel = (code: string) => SUS_STATES.find((s) => s.endsWith(`(${code})`)) ?? code;
  const byLabel: Record<string, unknown> = {
    "Min time in business": String(criteria.minTimeInBusinessMonths),
    "Min monthly gross revenue": criteria.minMonthlyRevenue.toLocaleString("en-US"),
    "Min average daily balance": criteria.minAverageDailyBalance.toLocaleString("en-US"),
    "Max negative days across 3 months": String(criteria.maxNegativeDays),
    "Max NSF items per month": String(criteria.nsfTolerance),
    "Min FICO": String(criteria.ficoFloor),
    "Min advance amount": criteria.advanceRange[0].toLocaleString("en-US"),
    "Max advance amount": criteria.advanceRange[1].toLocaleString("en-US"),
    "Position appetite": criteria.positionAppetite,
    "Prohibited industries": criteria.restrictedIndustries,
    "Excluded states": criteria.restrictedStates.map(stateLabel),
  };
  return SUS_LENDER_SCHEMA.map((section) => ({
    section: section.section,
    fields: section.fields.map((f): CriteriaFieldDef => {
      const live = Object.prototype.hasOwnProperty.call(byLabel, f.l) ? byLabel[f.l] : null;
      return { ...f, v: live };
    }),
  }));
}

/** A blank criteria form — the schema STRUCTURE with every value cleared — for the New lender editor. */
function blankCriteriaSections(): CriteriaSectionDef[] {
  return SUS_LENDER_SCHEMA.map((section) => ({
    section: section.section,
    fields: section.fields.map((f): CriteriaFieldDef => ({ ...f, v: null })),
  }));
}

export interface LenderCriteriaEditorProps {
  mode: "edit" | "new";
  /** The lender being edited (mode="edit"). */
  lender?: LenderRow;
  /** The lender's live criteria, when available (mode="edit" and the active set is this lender). */
  criteria?: LenderCriteria;
}

export function LenderCriteriaEditor({ mode, lender, criteria }: LenderCriteriaEditorProps) {
  const role = useCurrentRole();
  const isAdmin = role === "admin";
  const form = useFieldFormController();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [saving, setSaving] = React.useState(false);

  // The New-lender info block reports its name + status here so a create Save can use them (its
  // fields own local state; the criteria collector only covers the criteria widgets).
  const infoRef = React.useRef<{ name: string; status: string }>({ name: "", status: "Active" });
  const handleInfoChange = React.useCallback((info: { name: string; status: string }) => {
    infoRef.current = info;
  }, []);

  // The driving criteria widgets report their current values here (keyed by field label); Save reads
  // this map. A ref keeps the latest value without re-rendering; the collector object is stable.
  const collectorRef = React.useRef<Map<string, unknown>>(new Map());
  const collector = React.useMemo<CriteriaCollector>(
    () => ({ report: (label, value) => collectorRef.current.set(label, value) }),
    [],
  );
  const seededRef = React.useRef(false);

  if (!isAdmin) {
    return (
      <Card title="Criteria">
        <EmptyState>Lender criteria editing is available to administrators.</EmptyState>
      </Card>
    );
  }

  const sections = mode === "new" || !criteria ? blankCriteriaSections() : overlayLiveCriteria(criteria);

  // Seed the collector ONCE from the initial (overlaid) field values so driving fields in COLLAPSED
  // accordion sections (which never mount to self-report) are still collected on Save; the widgets
  // overwrite their own entry on edit. The parent gates this editor's mount on the criteria load, so
  // `sections` holds the final values on first render (a fresh editor mounts per lender).
  if (!seededRef.current) {
    seededRef.current = true;
    for (const s of sections) {
      for (const f of s.fields) {
        if (DRIVING_CRITERIA_LABELS.has(f.l)) collectorRef.current.set(f.l, f.v);
      }
    }
  }

  const nextVersion = lender ? lender.criteriaVersion + 1 : null;
  const saveLabel = mode === "new" ? "Save lender" : `Save as version ${nextVersion ?? "next"}`;

  const handleSave = async () => {
    // Validation is live: the save is blocked while the Lender info block has an invalid field.
    if (!form.isValid()) {
      form.reveal();
      toast("Fix the highlighted lender fields before saving.");
      return;
    }
    // Create a NEW lender end to end: create the lender, then persist its first criteria version.
    if (mode === "new") {
      if (!isLiveMode()) {
        toast("Demo copy: nothing was sent. The new lender is not saved.");
        return;
      }
      const name = infoRef.current.name.trim();
      const status = infoRef.current.status === "Paused" ? "paused" : "active";
      setSaving(true);
      try {
        const created = await createLender({ name, status });
        const input = collectCriteriaInput(collectorRef.current, null);
        await saveLenderCriteria(created.id, { criteria: input });
        toast(`Created ${name}.`);
        // Refresh the lenders list (the new row) then open the lender so its criteria show populated.
        await queryClient.invalidateQueries({ queryKey: ["data-source", "lenders"] });
        navigate(`/lenders/${created.id}/criteria`);
      } catch {
        toast("Could not create the lender. Try again.");
      } finally {
        setSaving(false);
      }
      return;
    }

    if (!lender) {
      toast("No lender selected.");
      return;
    }
    // Seed mode has no backend; the real criteria save runs against the live API.
    if (!isLiveMode()) {
      toast(`Demo copy: nothing was sent. This would save version ${nextVersion}.`);
      return;
    }
    const input = collectCriteriaInput(collectorRef.current, criteria ?? null);
    setSaving(true);
    try {
      const saved = await saveLenderCriteria(lender.id, { criteria: input });
      toast(`Saved as version ${saved.version}.`);
      // Refresh the lenders list (version + lastUpdated) AND this lender's criteria (prefix match).
      await queryClient.invalidateQueries({ queryKey: ["data-source", "lenders"] });
      form.reset();
    } catch {
      toast("Could not save criteria. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form.Provider>
      <Card title={mode === "new" ? "New lender" : "Criteria"}>
        <LenderInfoSection
          initial={
            mode === "edit" && lender
              ? { name: lender.name, status: lender.status === "active" ? "Active" : "Paused" }
              : undefined
          }
          onInfoChange={handleInfoChange}
        />
        <p style={{ margin: "20px 0 16px", fontSize: 12, color: "var(--stone)", maxWidth: "72ch" }}>
          Every field is optional. A field left not stated does not disqualify a deal, but is flagged in fit explanations.
        </p>
        <CriteriaCollectorProvider collector={collector}>
          <div style={{ borderBottom: "1px solid var(--ash)" }}>
            {sections.map((s, i) => (
              <CriteriaSection key={s.section} s={s} defaultOpen={i === 0} />
            ))}
          </div>
        </CriteriaCollectorProvider>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 24 }}>
          <button type="button" className="btn secondary" onClick={() => toast("Changes discarded.")}>
            Discard changes
          </button>
          <button type="button" className="btn" disabled={saving} onClick={handleSave}>
            {saveLabel}
          </button>
        </div>
      </Card>
    </form.Provider>
  );
}

export default LenderCriteriaEditor;
