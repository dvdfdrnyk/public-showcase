import { Link } from "react-router-dom";

import { ScreenHeader } from "@/components/ScreenHeader";

// The shared "no deal selected" empty state (Plan 10-16, live-integration workstream C). The five
// deal-detail screens (DealProcessing, MerchantProfile, Matches, ReviewSend, Tracking) render this
// in live mode when the broker has not yet picked a deal, instead of fetching a phantom id. Seed
// mode always has a default selection, so this never appears there. ALL color from token classes.

export function NoDealSelected({
  eyebrow,
  title,
  subject,
}: {
  eyebrow: string;
  title: string;
  /** What this screen would show, woven into the prompt copy (e.g. "its processing status"). */
  subject: string;
}) {
  return (
    <div className="p-8">
      <ScreenHeader eyebrow={eyebrow} title={title} />
      <div className="rounded-md border border-ash bg-charcoal p-8 text-center">
        <p className="text-[13px] text-silver">
          Select a deal from the Deals list to view {subject}.
        </p>
        <Link
          to="/deals"
          className="mt-4 inline-block text-[13px] text-stone underline-offset-4 hover:text-silver hover:underline"
        >
          Go to deals
        </Link>
      </div>
    </div>
  );
}
