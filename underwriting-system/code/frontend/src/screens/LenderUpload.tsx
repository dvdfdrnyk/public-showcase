import { toast } from "sonner";

import { LenderFrame } from "@/components/LenderFrame";
import { FileUpload } from "@/components/FileUpload";

/*
  LenderUpload — the Upload criteria section of an opened lender (inside LenderFrame). The standalone
  Upload Criteria screen folded in here so a criteria sheet is uploaded FOR a specific lender. The
  parse-and-apply functionality is deferred (revisited after the tab work); the dropzone is wired to a
  safe stub for now so the structure + UX are in place.
*/
export default function LenderUpload() {
  return (
    <LenderFrame active="upload">
      <FileUpload
        title="Upload criteria sheet"
        description="A lender criteria sheet PDF, parsed to update this lender's criteria."
        info="Upload the lender's criteria sheet as a PDF. Parsing it to auto-fill the criteria form is coming soon; for now the file is accepted but not yet processed."
        onUpload={async () => {
          toast("Criteria-sheet parsing is not yet wired. A criteria-parse endpoint is needed.");
        }}
      />
    </LenderFrame>
  );
}
