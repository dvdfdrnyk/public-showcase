import { ScreenHeader } from "@/components/sus";
import { LenderTabs } from "@/components/LenderTabs";
import { LenderCriteriaEditor } from "@/components/LenderCriteriaEditor";

/*
  NewLender — the "New lender" anchor tab (the lender twin of New deal): the lender tab strip plus a
  blank create form (lender information + the blank criteria schema). Save (live mode) creates the
  lender and persists its first criteria version, then opens the new lender (LenderCriteriaEditor).
*/
export default function NewLender() {
  return (
    <div>
      <LenderTabs />
      <ScreenHeader eyebrow="Desk" title="New lender" sub="Add a lender and define its matching criteria." />
      <LenderCriteriaEditor mode="new" />
    </div>
  );
}
