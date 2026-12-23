import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { ScreenHeader, Card, ToggleSwitch, EmptyState } from "@/components/sus";
import { isLiveMode, useDataSource } from "@/lib/dataSource";
import { useCurrentRole } from "@/lib/role";
import {
  fetchSettings,
  fetchLenders,
  fetchDemoStatus,
  populateDemo,
  resetDemo,
  fetchWorkerHealth,
  restartWorker,
  setWorkerAutoRestart,
  type DemoStatus,
} from "@/lib/api";

/*
  Screen 10: Settings and auto-send (pixel-exact port of screens-ops.jsx SettingsScreen ~1559-1645).

  The design renders a 7fr/5fr grid: Team table + gated Auto-send card on the left; Sending-identity
  card + Plan-and-usage card on the right. Transcribed verbatim from the design (Card/table.tbl,
  inline styles, the disabled auto-send rows with ToggleSwitch + threshold inputs, the plan usage
  bar). All business content binds to the live SettingsView (fetchSettings): team, sendingIdentity,
  plan tier + usage, and the gated auto-send tier.

  PRESERVED — the load-bearing "Demo data" section from the prior Settings.tsx is carried forward
  intact (populateDemo / resetDemo / fetchDemoStatus, live-mode only, invalidates every data-source
  query on success), restyled to the design's Card + btn vocabulary. It is required for the demo.

  Role gating: useCurrentRole() (seed mode defaults to admin). The Demo-data controls are admin-only
  (gated below); a non-admin sees the team/identity/plan view without the demo controls.
*/

export default function Settings() {
  const { data, isLoading, isError } = useDataSource("settings", fetchSettings);
  // The gated auto-send card lists the org's REAL lenders (live), not fabricated examples.
  const { data: lendersData } = useDataSource("lenders", fetchLenders);
  const role = useCurrentRole();
  const isAdmin = role === "admin";

  if (isLoading) {
    return (
      <div>
        <ScreenHeader eyebrow="Desk" title="Settings" />
        <EmptyState>Loading settings.</EmptyState>
      </div>
    );
  }
  if (isError || !data) {
    return (
      <div>
        <ScreenHeader eyebrow="Desk" title="Settings" />
        <EmptyState>Settings are unavailable. Try again shortly.</EmptyState>
      </div>
    );
  }

  const { dealsUsed, dealsLimit, tier } = data.plan;
  const usagePct = dealsLimit > 0 ? Math.min(100, Math.round((dealsUsed / dealsLimit) * 100)) : 0;

  // Auto-send is a gated (P2/Phase-11) feature rendered display-only + disabled. The per-lender rows
  // list the org's REAL lenders (live fetchLenders); the live model has no per-lender threshold yet,
  // so the threshold shows "Not configured" rather than a fabricated value (product rule: no hardcoded
  // data). The gated tier label comes from the live SettingsView.autoSend.
  const autoSendLenders = lendersData?.lenders ?? [];

  return (
    <div>
      <ScreenHeader eyebrow="Desk" title="Settings" sub={`${tier} plan.`} />
      <div style={{ display: "grid", gridTemplateColumns: "7fr 5fr", gap: 16, alignItems: "start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <Card title="Team" pad={0} style={{ overflow: "hidden" }}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                </tr>
              </thead>
              <tbody>
                {data.team.map((p) => (
                  <tr key={p.email}>
                    <td style={{ color: "var(--ivory)" }}>{p.name}</td>
                    <td style={{ color: "var(--stone)" }}>{p.email}</td>
                    <td style={{ color: "var(--silver)" }}>{p.role}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card
            title="Auto-send"
            aside={
              <span
                style={{
                  fontSize: 10,
                  textTransform: "uppercase",
                  letterSpacing: "0.16em",
                  color: "var(--stone)",
                  border: "1px solid var(--ash)",
                  borderRadius: 9999,
                  padding: "3px 10px",
                }}
              >
                {data.autoSend.gatedTier} tier
              </span>
            }
          >
            <p style={{ margin: "0 0 18px", fontSize: 13, color: "var(--stone)" }}>
              Auto-send is available on the {data.autoSend.gatedTier} plan.
            </p>
            {autoSendLenders.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>
                No lenders configured yet. Per-lender auto-send rules appear here once lenders are added.
              </p>
            ) : (
              <div style={{ opacity: 0.5, pointerEvents: "none" }}>
                {autoSendLenders.map((l, i) => (
                  <div
                    key={l.id}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "34px 1fr 200px",
                      gap: 18,
                      alignItems: "center",
                      padding: "12px 0",
                      borderTop: i === 0 ? "none" : "1px solid var(--ash)",
                    }}
                  >
                    <ToggleSwitch on={data.autoSend.enabled} disabled />
                    <span style={{ fontSize: 13, color: "var(--silver)" }}>{l.name}</span>
                    <input className="input" disabled placeholder="Not configured" style={{ color: "var(--stone)" }} />
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* Demo-data controls (live mode only, admin-only): populate / reset + a status line. */}
          {isAdmin ? <DemoDataSection /> : null}

          {/* Parse-worker health (live mode only): everyone sees the status; restart and the
              auto-restart toggle are admin-only, as on the API. */}
          <WorkerHealthSection canControl={isAdmin} />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <Card title="Sending identity">
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <label className="field-label">Display name</label>
                <input className="input" defaultValue={data.sendingIdentity.displayName} />
              </div>
              <div>
                <label className="field-label">Reply-to</label>
                <input className="input" defaultValue={data.sendingIdentity.replyTo} />
              </div>
              <p style={{ margin: 0, fontSize: 12, color: "var(--stone)" }}>
                Delivery monitored per lender inbox.
              </p>
            </div>
          </Card>

          <Card title="Plan and usage">
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 12 }}>
              <span className="stat-figure" style={{ fontSize: 28 }}>
                {dealsUsed}{" "}
                <span style={{ fontSize: 14, color: "var(--stone)" }}>of {dealsLimit} deals</span>
              </span>
              <span style={{ fontSize: 12, color: "var(--stone)" }}>{tier} tier</span>
            </div>
            <div
              style={{
                height: 4,
                background: "var(--midnight)",
                border: "1px solid var(--ash)",
                borderRadius: 2,
                marginBottom: 16,
              }}
            >
              <div style={{ height: "100%", width: `${usagePct}%`, background: "var(--stone)" }}></div>
            </div>
            <p style={{ margin: "0 0 16px", fontSize: 12, color: "var(--stone)" }}>
              Overage deals bill at the per-deal rate.
            </p>
            <button className="btn secondary small" disabled title="Plan comparison is not yet available">
              Compare plans
            </button>
          </Card>
        </div>
      </div>
    </div>
  );
}

/**
 * The "Demo data" controls (Plan 10-16, live-integration workstream C), PRESERVED from the prior
 * Settings.tsx and restyled to the design's Card + btn vocabulary. Live mode only: populate the
 * caller's org with demo deals/lenders/offers (the worker parses, so it takes a few seconds),
 * reset it back to empty, and read a status line (populated yes/no + counts). On a successful
 * populate/reset every data-source query is invalidated so the screens reflect the change without a
 * manual reload. In seed mode this renders a short note that the controls are live-mode only.
 */
function DemoDataSection() {
  const queryClient = useQueryClient();
  const live = isLiveMode();
  const [status, setStatus] = useState<DemoStatus | null>(null);
  const [busy, setBusy] = useState<"populate" | "reset" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    if (!live) return;
    try {
      setStatus(await fetchDemoStatus());
    } catch {
      // Non-fatal: leave the prior status; the action buttons still work.
    }
  }, [live]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  async function run(kind: "populate" | "reset") {
    setError(null);
    setBusy(kind);
    try {
      if (kind === "populate") await populateDemo();
      else await resetDemo();
      // The org data changed: invalidate every data-source query so the screens re-read it.
      await queryClient.invalidateQueries({ queryKey: ["data-source"] });
      await queryClient.invalidateQueries({ queryKey: ["deal"] });
      await refreshStatus();
    } catch {
      setError("The demo-data action could not complete. Try again shortly.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card
      title="Demo data"
      aside={
        !live ? (
          <span
            style={{
              fontSize: 10,
              textTransform: "uppercase",
              letterSpacing: "0.16em",
              color: "var(--stone)",
              border: "1px solid var(--ash)",
              borderRadius: 9999,
              padding: "3px 10px",
            }}
          >
            Full local stack only
          </span>
        ) : undefined
      }
    >
      {live ? (
        <>
          <p style={{ margin: "0 0 16px", fontSize: 13, color: "var(--stone)" }}>
            {status
              ? status.populated
                ? `Populated. ${status.counts.deals} deals, ${status.counts.lenders} lenders, ${status.counts.offers} offers.`
                : "Empty. Populate demo data to explore the full pipeline."
              : "Reading demo-data status."}
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
            <button
              type="button"
              className="btn secondary small"
              onClick={() => run("populate")}
              disabled={busy !== null}
              aria-label="Populate demo data"
            >
              {busy === "populate" ? "Populating" : "Populate demo data"}
            </button>
            <button
              type="button"
              className="btn secondary small"
              onClick={() => run("reset")}
              disabled={busy !== null}
              aria-label="Reset to empty"
            >
              {busy === "reset" ? "Resetting" : "Reset (empty)"}
            </button>
          </div>
          {busy === "populate" ? (
            <p style={{ margin: "12px 0 0", fontSize: 12, color: "var(--stone)" }}>
              Populating can take a few seconds while the worker parses the statements.
            </p>
          ) : null}
          {error ? <p style={{ margin: "12px 0 0", fontSize: 12, color: "var(--error)" }}>{error}</p> : null}
        </>
      ) : (
        <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>
          Demo-data controls are available when the app runs in the full local stack.
        </p>
      )}
    </Card>
  );
}

/** The "Live mode only" pill reused by the live-only Settings cards. */
function LiveOnlyBadge() {
  return (
    <span
      style={{
        fontSize: 10,
        textTransform: "uppercase",
        letterSpacing: "0.16em",
        color: "var(--stone)",
        border: "1px solid var(--ash)",
        borderRadius: 9999,
        padding: "3px 10px",
      }}
    >
      Full local stack only
    </span>
  );
}

/**
 * The "Worker health" card (the worker-control feature). The Python parse-worker is the sole
 * statement parser; this surfaces its liveness and the two controls the product asked for: a manual
 * Restart and the auto-restart toggle. Live mode only (the worker-control endpoints are local-dev),
 * polled every 8s. In seed mode it renders a live-mode-only note; if the endpoint is absent (a
 * deployed env, where the platform manages the worker) it fails soft to an unavailable note.
 */
function WorkerHealthSection({ canControl }: { canControl: boolean }) {
  const live = isLiveMode();
  const qc = useQueryClient();
  const { data, isError } = useQuery({
    queryKey: ["worker-health"],
    queryFn: fetchWorkerHealth,
    refetchInterval: 8000,
    enabled: live,
    retry: false,
  });
  const [busy, setBusy] = useState(false);

  if (!live) {
    return (
      <Card title="Worker health" aside={<LiveOnlyBadge />}>
        <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>
          Parse-worker status and controls are available when the app runs in the full local stack.
        </p>
      </Card>
    );
  }

  if (isError || !data) {
    return (
      <Card title="Worker health">
        <p style={{ margin: 0, fontSize: 13, color: "var(--stone)" }}>
          Worker status is unavailable here. The control surface runs only in local development.
        </p>
      </Card>
    );
  }

  const tone =
    data.status === "running"
      ? "var(--positive)"
      : data.status === "stale"
        ? "var(--warning)"
        : "var(--error)";
  const statusLabel =
    data.status === "running" ? "Running" : data.status === "stale" ? "Not responding" : "Down";
  const beat =
    data.ageSeconds === null ? "no heartbeat yet" : `last beat ${Math.round(data.ageSeconds)}s ago`;
  // Captured in the narrowed render scope (data is non-null here) so the async closure has a typed,
  // current value without re-narrowing.
  const currentAuto = data.autoRestart;

  async function restart() {
    setBusy(true);
    try {
      await restartWorker();
      toast.success("Restart requested. The worker will relaunch shortly.");
      await qc.invalidateQueries({ queryKey: ["worker-health"] });
    } catch {
      toast.error("Could not request a restart. Try again shortly.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleAuto() {
    const next = !currentAuto;
    try {
      await setWorkerAutoRestart(next);
      toast.success(next ? "Auto-restart enabled." : "Auto-restart disabled.");
      await qc.invalidateQueries({ queryKey: ["worker-health"] });
    } catch {
      toast.error("Could not change auto-restart. Try again shortly.");
    }
  }

  return (
    <Card title="Worker health">
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
        <span
          aria-hidden
          style={{ width: 8, height: 8, borderRadius: 9999, background: tone, display: "inline-block" }}
        />
        <span style={{ fontSize: 14, color: "var(--ivory)" }}>{statusLabel}</span>
        <span style={{ fontSize: 12, color: "var(--stone)" }}>{beat}</span>
      </div>
      <p style={{ margin: canControl ? "0 0 16px" : 0, fontSize: 12, color: "var(--stone)" }}>
        {canControl
          ? "The parse-worker is the sole statement parser. It auto-restarts on a crash or freeze when enabled; use Restart to relaunch it now."
          : "The parse-worker is the sole statement parser. An admin can restart it or change auto-restart."}
      </p>
      {canControl ? (
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 18 }}>
          <button
            type="button"
            className="btn secondary small"
            onClick={restart}
            disabled={busy}
            aria-label="Restart worker"
          >
            {busy ? "Requesting" : "Restart worker"}
          </button>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <ToggleSwitch on={data.autoRestart} onClick={toggleAuto} label="Auto-restart" />
            <span style={{ fontSize: 13, color: "var(--silver)" }}>Auto-restart</span>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
