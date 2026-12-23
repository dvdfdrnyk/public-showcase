import { type ReactNode } from "react";
import { useParams } from "react-router-dom";

import { Chip } from "@/components/sus";
import { DealTabs } from "@/components/DealTabs";
import { EntityFrame, type FrameSection } from "@/components/EntityFrame";
import { useDealTabsStore, useSelectedDeal } from "@/lib/selectedDeal";
import { isLiveMode, useDataSource } from "@/lib/dataSource";
import { fetchDeals } from "@/lib/api";
import { STATUS_CHIP_KEY, STATUS_LABEL } from "@/lib/format";
import { dealRecord as seedDealRecord } from "@/seed/seedData";

/*
  DealFrame — now a THIN WRAPPER over the generic <EntityFrame>. It supplies the deal tab strip, the
  five deal-file sections, the header (deal name + submission line + status chip), and the deal route
  builder; EntityFrame owns the layout + the open/last-section URL sync. Every deal-file screen renders
  inside this frame via <DealFrame active="...">.
*/

export type DealTab = "profile" | "processing" | "send" | "tracking" | "closing";

// id = the active-highlight key (what each screen passes as `active`); section = the URL slug.
const TABS: FrameSection[] = [
  { id: "profile", label: "Merchant profile", section: "profile" },
  { id: "processing", label: "Underwriting", section: "processing" },
  { id: "send", label: "Review and send", section: "review" },
  { id: "tracking", label: "Submissions", section: "tracking" },
  { id: "closing", label: "Closing", section: "closing" },
];

export function DealFrame({ active, children }: { active: DealTab; children: ReactNode }) {
  const { dealId: routeDealId } = useParams();
  const { dealName } = useSelectedDeal();
  const store = useDealTabsStore();
  const { data: deals } = useDataSource("deals", fetchDeals);

  const dealId = routeDealId ?? null;
  const row = dealId ? (deals ?? []).find((d) => d.id === dealId) : undefined;
  const title = dealName ?? row?.legalName ?? (dealId ? "Deal" : "No deal selected");
  // The seed file carries one full deal file. In seed mode every other deal opens that file as a
  // stand-in, so say so rather than show one merchant's numbers under another merchant's name.
  const seedStandIn = !isLiveMode() && dealId !== null && dealId !== seedDealRecord.dealId;
  const standInNote = seedStandIn
    ? ` Demo copy: one full sample file, so this shows ${seedDealRecord.business.legalName}.`
    : "";
  const subline = row
    ? `${row.industry}. Submitted ${row.submittedDate} by ${row.assignedRep}.${standInNote}`
    : dealId
      ? "Loading deal."
      : "Select a deal from the Deals list to open its file.";
  const resolvedName = row?.legalName ?? dealName ?? undefined;

  return (
    <EntityFrame
      store={store}
      tabs={<DealTabs />}
      itemId={dealId}
      itemName={resolvedName}
      sections={TABS}
      activeId={active}
      buildPath={(id, section) => `/deals/${id}/${section}`}
      eyebrow="Deal file"
      title={title}
      subline={subline}
      statusChip={row ? <Chip status={STATUS_CHIP_KEY[row.status]}>{STATUS_LABEL[row.status]}</Chip> : null}
    >
      {children}
    </EntityFrame>
  );
}

export default DealFrame;
