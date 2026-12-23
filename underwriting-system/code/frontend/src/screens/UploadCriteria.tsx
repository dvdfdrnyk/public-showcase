import React from "react";
import { useNavigate } from "react-router-dom";

import { ScreenHeader, Card, SquareCheck, EmptyState } from "@/components/sus";
import { susDownloadTemplate } from "@/components/lender-criteria-fields";

/*
  Screen — Upload Criteria (Desk, NEW). Ported PIXEL-EXACT from the design handoff
  (project/app/screens-ops.jsx UploadCriteriaScreen ~1041-1147).

  LIVE BACKING:
    - The "Download CSV template" action is REAL: susDownloadTemplate() builds the criteria CSV
      from the live form schema and triggers a client-side Blob download (ported verbatim).
    - The upload -> auto-parse -> map -> confirm flow has NO live endpoint. It is NET-NEW:
      a criteria-document parsing endpoint is needed. Until then this screen ACCEPTS the file
      (so the design's file-attached layout renders) and shows a CLEARLY-LABELED demo preview of
      the parsed-mapping layout (DEMO_PARSED_CRITERIA / DEMO_UNMAPPED_TERMS), exactly as the
      design lays it out. No criteria are activated — "Confirm criteria" is a safe demo no-op.

  The parsed/unmapped sample below is synthetic preview content (not live business data); it
  exists only to render the design's mapping layout for the demo, never to seed real criteria.
*/

/** Demo-only preview of a parsed criteria sheet (the live parse endpoint is NET-NEW). */
const DEMO_PARSED_CRITERIA: { label: string; value: string; source: string }[] = [
  { label: "Min monthly gross revenue", value: "$30,000", source: "Row 4, 'Monthly Gross'" },
  { label: "Min FICO", value: "550", source: "Row 7, 'Credit Min'" },
  { label: "Max existing positions", value: "2", source: "Row 9, 'Position Cap'" },
  { label: "Prohibited industries", value: "Trucking, construction", source: "Row 12, 'No-Go List'" },
  { label: "Advance range", value: "$20,000 to $150,000", source: "Rows 15 to 16" },
];

/** Sheet language the demo parser could not map to a schema field, held for review. */
const DEMO_UNMAPPED_TERMS: string[] = [
  "No deals for merchants with pending PPP litigation. (Sheet footnote 2)",
];

export default function UploadCriteria() {
  const navigate = useNavigate();
  const [confirmed, setConfirmed] = React.useState<Record<string, boolean>>({});
  const [file, setFile] = React.useState<{ name: string; size: number } | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);

  // The parsed mapping only exists once a sheet is attached (demo preview).
  const parsed = file ? DEMO_PARSED_CRITERIA : [];
  const unmapped = file ? DEMO_UNMAPPED_TERMS : [];
  const allConfirmed = parsed.length > 0 && parsed.every((f) => confirmed[f.label]);
  const toggleAll = () =>
    setConfirmed(allConfirmed ? {} : Object.fromEntries(parsed.map((f) => [f.label, true])));

  const onFiles = (files: FileList | null) => {
    const fl = files && files[0];
    if (fl) {
      setFile({ name: fl.name, size: fl.size });
      setConfirmed({});
    }
  };
  const fmtSize = (b: number) =>
    b < 1024 ? b + " B" : b < 1048576 ? (b / 1024).toFixed(1) + " KB" : (b / 1048576).toFixed(1) + " MB";

  return (
    <div>
      <ScreenHeader
        eyebrow="Desk"
        title="Upload Criteria"
        sub="Download the template, enter the lender's criteria, then upload the completed sheet for parsing."
        actions={
          <button className="btn secondary" onClick={() => navigate("/lenders")}>
            Back to lenders
          </button>
        }
      />
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Card title="Upload criteria sheet">
          <p style={{ margin: "-8px 0 16px", fontSize: 12, color: "var(--stone)", maxWidth: "72ch" }}>
            Download the template, enter one lender's criteria in the Value column, then upload the completed sheet.
            Excel and CSV are accepted. Parsed terms appear below for confirmation before the version goes live.
          </p>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xls,.xlsx,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            style={{ display: "none" }}
            onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }}
          />
          {!file ? (
            <div
              role="button"
              tabIndex={0}
              onClick={() => inputRef.current && inputRef.current.click()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  inputRef.current && inputRef.current.click();
                }
              }}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); onFiles(e.dataTransfer.files); }}
              style={{
                border: "1px solid " + (dragging ? "var(--silver)" : "var(--ash)"),
                background: dragging ? "var(--charcoal)" : "transparent",
                borderRadius: 4, padding: "38px 24px", textAlign: "center", cursor: "pointer",
                transition: "border-color 300ms, background-color 300ms",
              }}
            >
              <div style={{ fontSize: 14, color: "var(--ivory)" }}>Drop the completed sheet here, or click to browse</div>
              <div style={{ fontSize: 12, color: "var(--stone)", marginTop: 6 }}>Accepts .csv, .xls, .xlsx, one lender per sheet</div>
            </div>
          ) : (
            <div style={{ border: "1px solid var(--ash)", borderRadius: 4, padding: "16px 18px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                <span style={{ fontSize: 13, color: "var(--ivory)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{file.name}</span>
                <span style={{ fontSize: 12, color: "var(--positive)" }}>
                  Parsed · {parsed.length} terms mapped, {unmapped.length} held for review
                </span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 16, flexShrink: 0 }}>
                <span className="tnum" style={{ fontSize: 12, color: "var(--stone)" }}>{fmtSize(file.size)}</span>
                <button className="link-quiet" onClick={() => { setFile(null); setConfirmed({}); }}>Replace</button>
              </div>
            </div>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 16, flexWrap: "wrap" }}>
            {/* REAL: client-side Blob download of the criteria CSV template. */}
            <button className="btn secondary small" onClick={susDownloadTemplate}>Download CSV template</button>
            <span style={{ fontSize: 12, color: "var(--stone)" }}>Every criterion, with its accepted format and options.</span>
          </div>
        </Card>

        <Card title="Parsed from uploaded criteria sheet, confirm before activation">
          {parsed.length === 0 ? (
            <EmptyState>Upload a lender criteria document to map its terms.</EmptyState>
          ) : (
            <React.Fragment>
              <div style={{ marginTop: -8 }}>
                <div style={{
                  display: "grid", gridTemplateColumns: "16px 2fr 1fr", gap: 16, alignItems: "center",
                  padding: "6px 0 12px", borderBottom: "1px solid var(--ash)",
                }}>
                  <SquareCheck checked={allConfirmed} onChange={toggleAll} />
                  <button
                    onClick={toggleAll}
                    style={{
                      justifySelf: "start", background: "none", border: "none", padding: 0, cursor: "pointer",
                      fontFamily: "var(--font-ui)",
                      fontSize: 11, textTransform: "uppercase", letterSpacing: "0.14em",
                      color: "var(--silver)", transition: "color 300ms",
                    }}
                  >{allConfirmed ? "Clear all" : "Confirm all"}</button>
                </div>
                {parsed.map((f, i) => (
                  <div key={f.label} style={{
                    display: "grid", gridTemplateColumns: "16px 2fr 1fr", gap: 16, alignItems: "baseline",
                    padding: "13px 0", borderTop: i === 0 ? "none" : "1px solid var(--ash)",
                  }}>
                    <div style={{ alignSelf: "start", paddingTop: 2 }}>
                      <SquareCheck
                        checked={!!confirmed[f.label]}
                        onChange={() => setConfirmed({ ...confirmed, [f.label]: !confirmed[f.label] })}
                      />
                    </div>
                    <span style={{ fontSize: 13, color: "var(--silver)" }}>
                      {f.label}: <span className="tnum" style={{ color: "var(--ivory)" }}>{f.value}</span>
                    </span>
                    <span style={{ fontSize: 12, color: "var(--stone)" }}>{f.source}</span>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 16, padding: "12px 16px", border: "1px solid var(--ash)", borderRadius: 2 }}>
                <div className="eyebrow" style={{ marginBottom: 6 }}>Unmapped terms, held for review</div>
                {unmapped.map((t) => (
                  <p key={t} style={{ margin: 0, fontSize: 12, color: "var(--stone)" }}>{t}</p>
                ))}
              </div>
              {/* DEMO-LABEL: the auto-parse + mapping is a preview; no live parsing endpoint yet. */}
              <p style={{ margin: "12px 0 0", fontSize: 11, color: "var(--stone)", fontStyle: "italic" }}>
                Demo preview. Automated parsing of an uploaded sheet is not yet wired; a criteria-document
                parsing endpoint is needed before terms map from a real upload.
              </p>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, marginTop: 20 }}>
                <span style={{ fontSize: 12, color: "var(--stone)" }}>
                  {Object.values(confirmed).filter(Boolean).length} of {parsed.length} confirmed
                </span>
                <button className="btn" disabled={!allConfirmed}>Confirm criteria</button>
              </div>
            </React.Fragment>
          )}
        </Card>
      </div>
    </div>
  );
}
