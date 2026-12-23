import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Chip, ConfirmDialog, Spinner } from "@/components/sus";
import { FileUpload } from "@/components/FileUpload";
import { isLiveMode, useDataSource } from "@/lib/dataSource";
import {
  fetchDeal,
  uploadDealFiles,
  excludeDealFile,
  recoverDealFile,
  deleteDealFile,
  type UploadFilesResult,
} from "@/lib/api";
import { dealQueryKey } from "@/lib/useDealStream";

/*
  DealDocuments — a deal-file section scoped to ONE document type, wired to the real pipeline
  (POST /deals/:id/files -> worker parse for statements). The type is fixed by `fileType` (set by the
  tab that mounts it: statements on Underwriting, application on Merchant profile, authorization on
  Review and send, voided check on Closing) — there is no longer a per-upload "Upload as" picker.

  The reusable FileUpload control owns the drop zone + the top-right info circle; this component
  supplies the type-bound upload function and renders the list of files OF THIS TYPE below it, with the
  exclude / recover / delete actions. Filtering the list by type keeps each tab showing only its own
  relevant documents.
*/

/** The per-file types the live upload understands (mirrors the API UploadFilesDto DEAL_FILE_TYPES). */
export type DealFileType = "statement" | "application" | "consent" | "voided_check";

/**
 * Per-type section copy (title + simple drop-zone text + info-circle detail + empty-list line), so the
 * upload reads consistently wherever a tab mounts it. Spread into <DealDocuments {...DEAL_DOC_COPY.x}/>.
 */
export const DEAL_DOC_COPY: Record<
  DealFileType,
  { title: string; description: string; info: string; emptyText: string }
> = {
  statement: {
    title: "Bank statements",
    description: "Bank statements, parsed for underwriting.",
    info: "Upload the merchant's business bank statements as PDFs. Each statement is parsed and reconciled, then drives the underwriting metrics, the monthly cash-flow chart, and the fraud checks. Upload the most recent three to six months for the fullest picture.",
    emptyText: "No statements uploaded yet. Upload a bank statement to begin underwriting.",
  },
  application: {
    title: "Application",
    description: "The merchant's signed application, parsed to fill the record.",
    info: "Upload the merchant's completed MCA application as a PDF. It is parsed on upload to auto-fill the merchant record (business identity + owners). SSN, date of birth, and home address are shown only for this session and are never stored. Re-upload the application to view them again.",
    emptyText: "No application uploaded yet.",
  },
  consent: {
    title: "Authorization",
    description: "Signed authorization to submit to lenders.",
    info: "Upload the merchant's signed authorization to submit as a PDF. It is required before the deal can be sent to lenders, satisfying the consent gate. The most recently uploaded authorization is the one kept on file.",
    emptyText: "No authorization uploaded yet.",
  },
  voided_check: {
    title: "Voided check",
    description: "Voided check for the funding account.",
    info: "Upload a voided business check as a PDF for the operating account. It is used at funding to set up the merchant's bank account for the wire. It is not parsed.",
    emptyText: "No voided check uploaded yet.",
  },
};

// Live parse-status -> the design Chip tone key (sus.tsx CHIP_TONES). Falls back to Pending.
const FILE_STATUS_CHIP: Record<string, string> = {
  complete: "Complete",
  validating: "Validating",
  pending: "Pending",
  queued: "Pending",
  processing: "Processing",
  parsing: "Processing",
  failed: "Fail",
  error: "Fail",
  needs_attention: "Needs Review",
  needs_review: "Needs Review",
};
const statusChipKey = (s: string) => FILE_STATUS_CHIP[(s || "").toLowerCase()] ?? "Pending";
// Chip keys that mean the worker is still parsing -> show a spinner next to the status.
const PARSING_CHIP_KEYS = new Set(["Processing", "Validating", "Pending"]);
const isParsingChip = (status: string) => PARSING_CHIP_KEYS.has(statusChipKey(status));
const titleCase = (s: string) =>
  s ? s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : s;

export interface DealDocumentsProps {
  dealId: string;
  /** The document type this section uploads and lists. */
  fileType: DealFileType;
  /** Card title (e.g. "Bank statements"). */
  title: ReactNode;
  /** Short simple guidance shown in the drop zone. */
  description: ReactNode;
  /** Detailed expectations shown behind the top-right info circle. */
  info: ReactNode;
  /** Empty-list copy (defaults to a generic line). */
  emptyText?: ReactNode;
  /**
   * Called with the upload response after a successful upload. When provided, the PARENT owns the
   * post-upload data refresh (this component refreshes only the file list + stream, NOT the broad
   * data-source cache), so a parent that applies the parse result (e.g. application auto-fill on the
   * Merchant Profile) is not immediately clobbered by a record refetch.
   */
  onUploaded?: (result: UploadFilesResult) => void | Promise<void>;
}

export function DealDocuments({
  dealId,
  fileType,
  title,
  description,
  info,
  emptyText,
  onUploaded,
}: DealDocumentsProps) {
  const queryClient = useQueryClient();

  // File removal (soft-exclude -> recover / permanent delete). `confirm` drives the modal for the
  // two actions that warrant a warning (exclude + delete); recover is reversible so it runs directly.
  const [confirm, setConfirm] = useState<
    { fileId: string; fileName: string; kind: "exclude" | "delete" } | null
  >(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  // Refresh the deal snapshot (files + recon) AND every data-source read (the scrub metric cards)
  // so a removal / recovery reflows every value on the screen immediately.
  const refreshDeal = async () => {
    await queryClient.invalidateQueries({ queryKey: dealQueryKey(dealId) });
    await queryClient.invalidateQueries({ queryKey: ["data-source"] });
  };

  const doExclude = async (fileId: string, fileName: string) => {
    setActionBusyId(fileId);
    try {
      await excludeDealFile(dealId, fileId);
      await refreshDeal();
      toast(`${fileName} excluded. It no longer counts toward the deal. You can recover it below.`);
    } catch {
      toast("Could not exclude the file. Try again.");
    } finally {
      setActionBusyId(null);
      setConfirm(null);
    }
  };

  const doRecover = async (fileId: string, fileName: string) => {
    setActionBusyId(fileId);
    try {
      await recoverDealFile(dealId, fileId);
      await refreshDeal();
      toast(`${fileName} recovered. It counts toward the deal again.`);
    } catch {
      toast("Could not recover the file. Try again.");
    } finally {
      setActionBusyId(null);
    }
  };

  const doDelete = async (fileId: string, fileName: string) => {
    setActionBusyId(fileId);
    try {
      await deleteDealFile(dealId, fileId);
      await refreshDeal();
      toast(`${fileName} permanently deleted.`);
    } catch {
      toast("Could not delete the file. Try again.");
    } finally {
      setActionBusyId(null);
      setConfirm(null);
    }
  };

  // The deal's files come from the deal snapshot (GET /deals/:id -> DealProcessing.files); filtered to
  // THIS section's type. Seed mode returns the seed snapshot synchronously; live fetches, gated on id.
  const { data } = useDataSource("dealProcessing", () => fetchDeal(dealId), {
    queryKeySuffix: [dealId],
    enabled: isLiveMode() && !!dealId,
  });
  const files = (data?.files ?? []).filter((f) => f.type === fileType);

  // The type-bound upload function FileUpload routes to. Live: POST + refresh; seed: read-only toast.
  const onUpload = async (chosen: File[]) => {
    if (!isLiveMode()) {
      toast("Demo copy: nothing was sent. Document upload and parsing run in the full local stack.");
      return;
    }
    const result = await uploadDealFiles(dealId, fileType, chosen);
    if (onUploaded) {
      // The parent consumes the parse result (e.g. application auto-fill) and owns the record state,
      // so refresh ONLY the file list + stream here — invalidating the broad data-source cache would
      // refetch the record and clobber the just-applied auto-fill.
      await onUploaded(result);
      await queryClient.invalidateQueries({ queryKey: dealQueryKey(dealId) });
      await queryClient.invalidateQueries({ queryKey: ["data-source", "dealProcessing", dealId] });
      return;
    }
    // Default: refresh the deal snapshot (files + recon) and every data-source read so the new
    // document and its parse results surface; the SSE stream then refreshes as the worker reconciles.
    await refreshDeal();
    toast(
      fileType === "statement"
        ? `${chosen.length} file(s) uploaded. Parsing will update the analysis.`
        : `${chosen.length} file(s) uploaded.`,
    );
  };

  return (
    <FileUpload title={title} description={description} info={info} onUpload={onUpload}>
      {files.length === 0 ? (
        <p style={{ margin: "16px 0 0", fontSize: 13, color: "var(--stone)" }}>
          {emptyText ?? "No documents uploaded yet."}
        </p>
      ) : (
        <div>
          {files.map((f, i) => {
            const fileId = f.id;
            const canAct = isLiveMode() && Boolean(fileId);
            const rowBusy = actionBusyId !== null && actionBusyId === fileId;
            const excluded = Boolean(f.excluded);
            return (
              <div
                key={fileId ?? `${f.name}-${i}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 16,
                  padding: "12px 0",
                  borderTop: i === 0 ? "none" : "1px solid var(--ash)",
                  opacity: excluded ? 0.6 : 1,
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                  <span
                    className="tnum"
                    style={{
                      fontSize: 13,
                      color: "var(--ivory)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      textDecoration: excluded ? "line-through" : "none",
                    }}
                  >
                    {f.name}
                  </span>
                  <span style={{ fontSize: 12, color: "var(--stone)" }}>
                    {titleCase(f.type)}
                    {excluded ? " · Excluded" : ""}
                  </span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
                  {excluded ? null : (
                    <>
                      {isParsingChip(f.status) ? <Spinner size={12} label="Parsing statement" /> : null}
                      <Chip status={statusChipKey(f.status)}>{titleCase(f.status)}</Chip>
                    </>
                  )}
                  {canAct && fileId && !excluded ? (
                    <button
                      type="button"
                      className="btn secondary small"
                      disabled={rowBusy}
                      aria-label={`Exclude ${f.name}`}
                      onClick={() => setConfirm({ fileId, fileName: f.name, kind: "exclude" })}
                    >
                      Exclude
                    </button>
                  ) : null}
                  {canAct && fileId && excluded ? (
                    <>
                      <button
                        type="button"
                        className="btn secondary small"
                        disabled={rowBusy}
                        aria-label={`Recover ${f.name}`}
                        onClick={() => void doRecover(fileId, f.name)}
                      >
                        {rowBusy ? "Working" : "Recover"}
                      </button>
                      <button
                        type="button"
                        className="btn secondary small"
                        disabled={rowBusy}
                        aria-label={`Delete ${f.name} permanently`}
                        style={{ borderColor: "var(--error)", color: "var(--error)" }}
                        onClick={() => setConfirm({ fileId, fileName: f.name, kind: "delete" })}
                      >
                        Delete
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={confirm !== null}
        destructive={confirm?.kind === "delete"}
        busy={actionBusyId !== null}
        title={confirm?.kind === "delete" ? "Delete file permanently" : "Exclude file from this deal"}
        confirmLabel={confirm?.kind === "delete" ? "Delete permanently" : "Exclude"}
        message={
          confirm?.kind === "delete" ? (
            <>
              Permanently delete{" "}
              <strong style={{ color: "var(--silver)" }}>{confirm?.fileName}</strong> and all of its
              parsed data. This cannot be undone, and the file will no longer count toward the deal.
            </>
          ) : (
            <>
              Exclude <strong style={{ color: "var(--silver)" }}>{confirm?.fileName}</strong> from this
              deal. Its parsed data will stop counting toward the metrics and the reconciliation. This
              is reversible, you can recover it afterward.
            </>
          )
        }
        onCancel={() => {
          if (actionBusyId === null) setConfirm(null);
        }}
        onConfirm={() => {
          if (!confirm) return;
          if (confirm.kind === "delete") void doDelete(confirm.fileId, confirm.fileName);
          else void doExclude(confirm.fileId, confirm.fileName);
        }}
      />
    </FileUpload>
  );
}

export default DealDocuments;
