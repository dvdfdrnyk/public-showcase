import { useParams } from "react-router-dom";

import { LenderFrame } from "@/components/LenderFrame";
import { LenderCriteriaEditor } from "@/components/LenderCriteriaEditor";
import { EmptyState } from "@/components/sus";
import { isLiveMode, useDataSource } from "@/lib/dataSource";
import { fetchLenderCriteria, fetchLenders } from "@/lib/api";
import type { LenderCriteria as LenderCriteriaShape } from "@/seed/seedData";

/*
  LenderCriteria — the Criteria section of an opened lender (inside LenderFrame). The editable lender
  information + the full sectioned criteria form for the route lender.

  Live mode fetches the OPENED lender's OWN active criteria (fetchLenderCriteria), so every lender
  shows its own set, not the aggregate first-lender set from GET /lenders. A lender with no criteria
  version yet returns null -> the blank schema renders. Seed mode has a single aggregate criteria set,
  so it falls back to that when it belongs to the opened lender.
*/
export default function LenderCriteria() {
  const { lenderId } = useParams();
  const live = isLiveMode();
  const { data } = useDataSource("lenders", fetchLenders);
  const lender = lenderId ? data?.lenders.find((l) => l.id === lenderId) : undefined;

  // Per-lender active criteria (live mode only). queryKeySuffix scopes the cache per lender; the
  // Save handler invalidates the ["data-source","lenders"] prefix, which refetches this too.
  const perLender = useDataSource<LenderCriteriaShape | null>(
    "lenders",
    () => fetchLenderCriteria(lenderId ?? ""),
    { queryKeySuffix: ["criteria", lenderId], enabled: live && !!lenderId },
  );

  const criteria = live
    ? perLender.data ?? undefined
    : lender && data?.criteria && data.criteria.lenderId === lender.id
      ? data.criteria
      : undefined;

  // In live mode wait for the per-lender criteria to resolve before mounting the editor: the field
  // widgets seed their display + the collector seeds from the criteria ONCE at mount, so the editor
  // must first render with the final value (not the loading-undefined that would seed it blank).
  const waitingForCriteria = live && perLender.isLoading;

  return (
    <LenderFrame active="criteria">
      {!lenderId ? (
        <EmptyState>Select a lender from the Lenders list.</EmptyState>
      ) : waitingForCriteria ? (
        <EmptyState>Loading criteria.</EmptyState>
      ) : (
        // key={lenderId} remounts the editor per lender so its field state seeds from the right record.
        <LenderCriteriaEditor key={lenderId} mode="edit" lender={lender} criteria={criteria} />
      )}
    </LenderFrame>
  );
}
