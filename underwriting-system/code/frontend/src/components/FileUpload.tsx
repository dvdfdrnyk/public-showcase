import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";
import { toast } from "sonner";

import { Card, InfoTip, Spinner } from "@/components/sus";

/*
  FileUpload — the one reusable file-upload control for the app.

  Replaces the old per-panel "Upload as" dropdown: the file TYPE is no longer chosen here, it is fixed
  by WHERE the component is placed (each deal-file tab mounts the upload for its own relevant type).
  The component is intentionally "dumb" about types — it just routes the chosen files to whatever
  `onUpload` the caller supplies, so the same control serves a live POST (deal-file tabs) and an
  in-memory stage (the New deal intake).

  It renders a titled card with: an info-circle (top right) whose tooltip explains in detail which
  files are expected, a short `description` line of simple guidance, and a native drag-and-drop /
  click-to-browse drop zone (the dev-tool's robust <label for> + visually-hidden input pattern, with a
  window-level drop guard so a stray drop never navigates the page). An optional `children` slot under
  the drop zone is where callers render the already-uploaded / staged file list.

  Every upload is run through `withFileTypeGuard` (below): if any chosen file is not an accepted type
  the whole batch is rejected with a warning toast and nothing is uploaded.
*/

/** The shape of the function FileUpload routes chosen files to. */
export type UploadFn = (files: File[]) => void | Promise<void>;

/** Default accepted types — every upload surface in the app takes PDFs. */
export const DEFAULT_ACCEPT = ["application/pdf", ".pdf"];

/**
 * Does a File satisfy an `accept` token list? Tokens may be an extension (".pdf"), an exact MIME
 * ("application/pdf"), or a wildcard MIME ("image/*"). Matching is case-insensitive and tolerant of
 * a missing `file.type` (some browsers omit it on drag-drop), in which case the extension decides.
 */
export function fileMatchesAccept(file: File, accept: string[]): boolean {
  const name = (file.name || "").toLowerCase();
  const mime = (file.type || "").toLowerCase();
  return accept.some((raw) => {
    const token = raw.trim().toLowerCase();
    if (!token) return false;
    if (token.startsWith(".")) return name.endsWith(token); // extension
    if (token.endsWith("/*")) return mime.startsWith(token.slice(0, -1)); // wildcard MIME
    return mime === token; // exact MIME
  });
}

/** A short human label for an accept list ("PDF", "PDF or CSV", ...) used in the rejection warning. */
function acceptLabel(accept: string[]): string {
  const exts = accept.filter((a) => a.startsWith(".")).map((a) => a.slice(1).toUpperCase());
  if (exts.length) return exts.join(" or ");
  const mimes = accept.map((a) => a.split("/").pop()?.toUpperCase()).filter(Boolean) as string[];
  return mimes.length ? mimes.join(" or ") : "the expected";
}

/**
 * Wrap an upload handler with a file-TYPE guard (the "filter" form of onUpload).
 *
 * Returns a handler that first checks every chosen file against `accept`; if ANY file is the wrong
 * type it calls `onReject` (a warning) and exits WITHOUT uploading the batch, otherwise it forwards to
 * `onUpload`. Rejecting the whole batch (rather than silently dropping the bad files) keeps the upload
 * predictable: the user fixes the selection and retries, instead of a partial upload they didn't see.
 */
export function withFileTypeGuard(
  onUpload: UploadFn,
  accept: string[],
  onReject: (rejected: File[]) => void,
): UploadFn {
  return (files) => {
    const rejected = files.filter((f) => !fileMatchesAccept(f, accept));
    if (rejected.length > 0) {
      onReject(rejected);
      return; // exit: do not upload any file in this batch
    }
    return onUpload(files);
  };
}

// Visually-hidden (not display:none) so the <label for> reliably opens the native file dialog on
// click across browsers — the dev tool's approach (class "vh").
const VISUALLY_HIDDEN: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
  border: 0,
};

export interface FileUploadProps {
  /** Card title (e.g. "Bank statements"). */
  title: ReactNode;
  /** Short, simple guidance shown under the drop-zone prompt. */
  description: ReactNode;
  /** Detailed expectations shown behind the top-right info circle. */
  info: ReactNode;
  /** The function chosen files are routed to (a live POST, an in-memory stage, etc.). */
  onUpload: UploadFn;
  /** Accepted types (default PDF). Drives both the type guard and the file dialog filter. */
  accept?: string[];
  /** Allow choosing more than one file at once (default true). */
  multiple?: boolean;
  /** Disable the control. */
  disabled?: boolean;
  /** Rendered under the drop zone — typically the uploaded / staged file list. */
  children?: ReactNode;
}

export function FileUpload({
  title,
  description,
  info,
  onUpload,
  accept = DEFAULT_ACCEPT,
  multiple = true,
  disabled = false,
  children,
}: FileUploadProps) {
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  // The route function, wrapped with the type guard. A wrong-type file warns + aborts the batch; a
  // good batch is forwarded to the caller's onUpload (with a busy spinner around it).
  const guardedUpload = withFileTypeGuard(
    async (files) => {
      setBusy(true);
      try {
        await onUpload(files);
      } finally {
        setBusy(false);
      }
    },
    accept,
    (rejected) => {
      const label = acceptLabel(accept);
      const detail =
        rejected.length === 1
          ? `${rejected[0].name} is not a ${label} file.`
          : `${rejected.length} files are not ${label} files.`;
      toast(`${detail} Only ${label} files can be uploaded here.`);
    },
  );

  const handle = (list: FileList | null) => {
    const chosen = list ? Array.from(list) : [];
    if (chosen.length === 0 || disabled || busy) return;
    void guardedUpload(chosen);
  };

  // Stop the browser navigating to a file dropped anywhere OUTSIDE the drop zone (dev-tool guard).
  useEffect(() => {
    const prevent = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", prevent);
    return () => {
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", prevent);
    };
  }, []);

  const locked = disabled || busy;

  return (
    <Card title={title} aside={<InfoTip text={info} align="right" label="What files are expected here" />}>
      {/* position:relative containing block so the visually-hidden ABSOLUTE input anchors to the card
          (inside #app-main's scroll region) rather than the document's initial containing block —
          where its static position near the page bottom would otherwise stretch <html>'s scroll
          height and create a stray document-level overscroll below the content. */}
      <div style={{ position: "relative" }}>
        <input
          id={inputId}
          type="file"
          accept={accept.join(",")}
          multiple={multiple}
          disabled={locked}
          style={VISUALLY_HIDDEN}
          onChange={(e) => {
            handle(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      <label
        htmlFor={inputId}
        onDragEnter={(e) => {
          e.preventDefault();
          if (!locked) setDragging(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (!locked) setDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!locked) handle(e.dataTransfer.files);
        }}
        style={{
          display: "block",
          border: `1px dashed ${dragging ? "var(--silver)" : "var(--smoke)"}`,
          background: dragging ? "var(--charcoal)" : "transparent",
          borderRadius: 4,
          padding: "28px 24px",
          textAlign: "center",
          cursor: locked ? "not-allowed" : "pointer",
          transition: "border-color 200ms, background-color 200ms",
          marginBottom: children ? 16 : 0,
        }}
      >
        <p
          style={{
            margin: 0,
            fontSize: 13,
            color: dragging ? "var(--ivory)" : "var(--silver)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          {busy ? (
            <>
              <Spinner size={12} label="Uploading" /> Uploading.
            </>
          ) : (
            "Drop a PDF here, or click to browse."
          )}
        </p>
        <p style={{ margin: "6px 0 0", fontSize: 12, color: "var(--stone)" }}>{description}</p>
      </label>
      {children}
    </Card>
  );
}

export default FileUpload;
