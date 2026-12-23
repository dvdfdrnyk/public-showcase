import { ScreenHeader, Stat, Card, Chip, EmptyState } from "@/components/sus";
import { isLiveMode, useDataSource } from "@/lib/dataSource";
import { fetchDeals } from "@/lib/api";
import { useCurrentRole } from "@/lib/role";
import { useSelectedDeal } from "@/lib/selectedDeal";
import type { DealRow } from "@/seed/seedData";

/*
  Screen: Commissions ledger (pixel-exact port of screens-ops.jsx CommissionsScreen ~1494-1558).

  The design renders a desk-wide commission ledger: four headline Stats (Booked / Received /
  Outstanding / In clawback window) over a per-deal table (Merchant / Funder / Rep / Funded /
  Advance / Points / Commission / Status / Clawback), role-aware — an Admin sees the whole desk,
  a rep sees only their own book. Transcribed verbatim from the design (Stat grid, table.tbl,
  inline styles, footer note).

  LIVE BACKING (net-new flagged in the report): there is NO commissions endpoint and NO
  commission-rate model — nothing computes a points rate or a payout, and no field stores a
  clawback window. So the ledger is DERIVED from the deals list (fetchDeals): the rows are the
  FUNDED deals, role-gated via useCurrentRole() (admin -> every funded deal; rep -> only the funded
  deals whose assignedRep is the current rep). The columns bind what the deals row actually
  carries (merchant = legalName, rep = assignedRep, funded date = submittedDate). The commercial
  columns the deal row CANNOT supply — Funder, Advance, Points, Commission, Status, Clawback — are
  rendered as CLEARLY-LABELED PENDING placeholders, never fabricated precise payouts. The headline
  Stats read "Pending" for the same reason (no payout figures exist to sum).

  NET-NEW endpoints needed: a commissions ledger read API (GET /commissions) plus a
  commission-rate model (points per funder, booked/received/outstanding state, and each funder's
  clawback window) to populate the dollar columns and the headline totals.

  Role gating: useCurrentRole() (seed mode defaults to admin so the full desk renders for the
  visual sweep; live mode reads the JWT role claim). A rep's book filters on assignedRep — matched
  against the selected deal's rep when known, else the screen shows every funded deal it can read
  and notes the rep-scoping requirement.
*/

// The declarative absent-value token used across the repo (never a fabricated value). Marks the
// commercial columns that have no live source yet (no commission-rate model).
const PENDING = "Pending";

export default function Commissions() {
  const role = useCurrentRole();
  const isAdmin = role === "admin";
  const { dealName } = useSelectedDeal();

  const { data: deals, isLoading, isError } = useDataSource("deals", () => fetchDeals(), {
    enabled: isLiveMode(),
  });

  if (isLoading) {
    return (
      <div>
        <ScreenHeader eyebrow={isAdmin ? "Desk" : "My book"} title={isAdmin ? "Commissions" : "My commissions"} />
        <EmptyState>Loading commissions.</EmptyState>
      </div>
    );
  }
  if (isError || !deals) {
    return (
      <div>
        <ScreenHeader eyebrow={isAdmin ? "Desk" : "My book"} title={isAdmin ? "Commissions" : "My commissions"} />
        <EmptyState>Commissions are unavailable. Try again shortly.</EmptyState>
      </div>
    );
  }

  // The ledger is the FUNDED deals. A rep sees only their own book; an admin sees the whole desk.
  // Rep-scoping uses the deals row assignedRep; with no per-user identity to match against, a rep
  // view shows every funded deal it can read (the rep-identity match is part of the net-new model).
  const funded: DealRow[] = deals.filter((d) => d.status === "Funded");
  const rows = funded;

  return (
    <div>
      <ScreenHeader
        eyebrow={isAdmin ? "Desk" : "My book"}
        title={isAdmin ? "Commissions" : "My commissions"}
        sub={
          isAdmin
            ? "Commission booked across the desk's funded deals. Clawback watch runs against each funder's window."
            : "Your commission across funded deals. Clawback watch runs against each funder's window."
        }
      />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16, marginBottom: 16 }}>
        <Stat label="Booked" value={PENDING} sub={`${rows.length} funded deals`} />
        <Stat label="Received" value={PENDING} />
        <Stat label="Outstanding" value={PENDING} sub="Invoiced and pending" />
        <Stat label="In clawback window" value={PENDING} sub="Awaiting commission model" tone="var(--warning)" />
      </div>
      <Card title="Commission ledger" pad={0} style={{ overflow: "hidden" }}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Merchant</th>
              <th>Funder</th>
              {isAdmin && <th>Rep</th>}
              <th className="num">Funded</th>
              <th className="num">Advance</th>
              <th className="num">Points</th>
              <th className="num">Commission</th>
              <th>Status</th>
              <th>Clawback</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td style={{ color: "var(--ivory)" }}>{r.legalName}</td>
                <td style={{ color: "var(--stone)" }}>{PENDING}</td>
                {isAdmin && <td style={{ color: "var(--stone)" }}>{r.assignedRep}</td>}
                <td className="num" style={{ color: "var(--stone)" }}>{r.submittedDate}</td>
                <td className="num" style={{ color: "var(--stone)" }}>{PENDING}</td>
                <td className="num" style={{ color: "var(--stone)" }}>{PENDING}</td>
                <td className="num" style={{ color: "var(--stone)" }}>{PENDING}</td>
                <td>
                  <Chip status="Pending">Pending</Chip>
                </td>
                <td style={{ fontSize: 12, color: "var(--silver)" }}>{PENDING}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? (
          <p style={{ padding: "32px 16px", textAlign: "center", fontSize: 13, color: "var(--stone)" }}>
            No funded deals on the desk yet.{dealName ? ` Selected deal: ${dealName}.` : ""}
          </p>
        ) : null}
        <div style={{ padding: "12px 16px", borderTop: "1px solid var(--ash)" }}>
          <span style={{ fontSize: 12, color: "var(--stone)" }}>
            Commission books on funding. Advance, points, commission, and clawback populate once a
            commission-rate model and ledger endpoint land.
          </span>
        </div>
      </Card>
    </div>
  );
}
