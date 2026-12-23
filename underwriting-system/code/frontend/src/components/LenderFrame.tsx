import { type ReactNode } from "react";
import { useParams } from "react-router-dom";

import { Chip } from "@/components/sus";
import { LenderTabs } from "@/components/LenderTabs";
import { EntityFrame, type FrameSection } from "@/components/EntityFrame";
import { useLenderTabsStore, useSelectedLender } from "@/lib/selectedLender";
import { useDataSource } from "@/lib/dataSource";
import { fetchLenders } from "@/lib/api";

/*
  LenderFrame — the lender twin of DealFrame: a thin wrapper over the generic <EntityFrame>. Supplies
  the lender tab strip, the two lender-file sections (Criteria + Upload criteria), the header (lender
  name + version line + status chip), and the lender route builder. Each lender-file screen renders
  inside it via <LenderFrame active="...">.
*/

export type LenderTab = "criteria" | "upload";

const TABS: FrameSection[] = [
  { id: "criteria", label: "Criteria", section: "criteria" },
  { id: "upload", label: "Upload criteria", section: "upload" },
];

export function LenderFrame({ active, children }: { active: LenderTab; children: ReactNode }) {
  const { lenderId: routeLenderId } = useParams();
  const { lenderName } = useSelectedLender();
  const store = useLenderTabsStore();
  const { data } = useDataSource("lenders", fetchLenders);

  const lenderId = routeLenderId ?? null;
  const row = lenderId ? (data?.lenders ?? []).find((l) => l.id === lenderId) : undefined;
  const title = lenderName ?? row?.name ?? (lenderId ? "Lender" : "No lender selected");
  const subline = row
    ? `Criteria version ${row.criteriaVersion}, updated ${row.lastUpdated}.`
    : lenderId
      ? "Loading lender."
      : "Select a lender from the Lenders list to open its file.";
  const resolvedName = row?.name ?? lenderName ?? undefined;
  const statusLabel = row ? (row.status === "active" ? "Active" : "Paused") : null;

  return (
    <EntityFrame
      store={store}
      tabs={<LenderTabs />}
      itemId={lenderId}
      itemName={resolvedName}
      sections={TABS}
      activeId={active}
      buildPath={(id, section) => `/lenders/${id}/${section}`}
      eyebrow="Lender"
      title={title}
      subline={subline}
      statusChip={statusLabel ? <Chip status={statusLabel}>{statusLabel}</Chip> : null}
    >
      {children}
    </EntityFrame>
  );
}

export default LenderFrame;
