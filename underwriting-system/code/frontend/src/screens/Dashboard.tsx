import { useNavigate } from "react-router-dom";

import { ScreenHeader, Stat, Card } from "@/components/sus";
import { useDataSource } from "@/lib/dataSource";
import { fetchDashboardSummary } from "@/lib/api";
import { percent, STATUS_LABEL } from "@/lib/format";

// Screen 1: Dashboard. Transcribed pixel-for-pixel from the design handoff
// (screens-core.jsx DashboardScreen) onto the LIVE dashboard view-model:
// useDataSource('dashboardSummary', fetchDashboardSummary) -> DashboardSummary.
//
// The design's headline figures (24 / 6 / 31 / 38%) and the status-breakdown + activity-feed
// rows are bound to live fields (activeDeals, needsReview, sentThisWeek, placementRate, the
// statusBreakdown[] and activityFeed[] arrays). The design's go(id) is React Router's navigate;
// the account chrome is the live useCurrentRole(). All inline styles are copied verbatim from
// the design so the screen renders identically.
//
// NET-NEW / data-gap note: the design's lower "DashboardCommissions" card reads a SUS_COMMISSIONS
// ledger that the live DashboardSummary view-model does NOT expose (no commissions/clawback fields
// on the summary endpoint). Rather than fabricate business numbers, that card is omitted here and
// the desk-wide commissions live on the dedicated Commissions screen.

export default function Dashboard() {
  const { data, isLoading, isError } = useDataSource("dashboardSummary", fetchDashboardSummary);
  const navigate = useNavigate();

  if (isLoading) {
    return <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>Loading pipeline overview.</p>;
  }
  if (isError || !data) {
    return (
      <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>
        Pipeline overview is unavailable. Try again shortly.
      </p>
    );
  }

  // Null-safe arrays: a fresh org returns zero counts + empty feeds, never undefined crashes.
  const statusBreakdown = data.statusBreakdown ?? [];
  const activityFeed = data.activityFeed ?? [];
  const total = statusBreakdown.reduce((s, b) => s + b.count, 0);
  const activeDeals = data.activeDeals ?? 0;

  return (
    <div>
      <ScreenHeader
        eyebrow="Overview"
        title="Dashboard"
        sub={`${activeDeals} active ${activeDeals === 1 ? "deal" : "deals"} across the desk.`}
        actions={<button className="btn" onClick={() => navigate("/deals/new")}>New deal</button>}
      />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16, marginBottom: 16 }}>
        <Stat label="Active deals" value={String(activeDeals)} />
        <Stat label="Needs review" value={String(data.needsReview ?? 0)} tone="var(--warning)" />
        <Stat label="Sent this week" value={String(data.sentThisWeek ?? 0)} />
        <Stat label="Placement rate" value={percent(data.placementRate ?? 0)} sub="Trailing 90 days" />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "5fr 7fr", gap: 16 }}>
        <Card title="Deal status">
          {statusBreakdown.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>No deals in the pipeline yet.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
              {statusBreakdown.map((b, i) => (
                <div
                  key={b.status}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "120px 1fr 32px",
                    alignItems: "center",
                    gap: 16,
                    padding: "12px 0",
                    borderTop: i === 0 ? "none" : "1px solid var(--ash)",
                  }}
                >
                  <span
                    style={{
                      fontSize: 11,
                      textTransform: "uppercase",
                      letterSpacing: "0.12em",
                      color: "var(--stone)",
                    }}
                  >
                    {STATUS_LABEL[b.status]}
                  </span>
                  <div
                    style={{
                      height: 4,
                      background: "var(--midnight)",
                      border: "1px solid var(--ash)",
                      borderRadius: 2,
                    }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width: `${total > 0 ? (b.count / total) * 100 : 0}%`,
                        background: "var(--stone)",
                      }}
                    ></div>
                  </div>
                  <span className="num" style={{ fontSize: 13, color: "var(--ivory)" }}>
                    {b.count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Recent activity">
          {activityFeed.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>No recent activity yet.</p>
          ) : (
            <div style={{ display: "flex", flexDirection: "column" }}>
              {activityFeed.map((a, i) => (
                <div
                  key={a.id}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "92px 1fr",
                    gap: 20,
                    alignItems: "baseline",
                    padding: "10px 0",
                    borderTop: i === 0 ? "none" : "1px solid var(--ash)",
                  }}
                >
                  <span className="tnum" style={{ fontSize: 12, color: "var(--stone)", whiteSpace: "nowrap" }}>
                    {a.at}
                  </span>
                  <span style={{ fontSize: 13, color: "var(--silver)", lineHeight: 1.5 }}>{a.text}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
