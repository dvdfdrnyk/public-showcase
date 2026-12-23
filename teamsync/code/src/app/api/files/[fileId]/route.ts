import { NextResponse } from "next/server";
import { withAuth } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { getGridFSBucket } from "@/lib/gridfs";
import { canReadFile } from "@/lib/file-access";
import { detectImageType, cleanFileName } from "@/lib/image-type";
import { ObjectId } from "mongodb";
import { isUrlSegment } from "@/lib/limits";

/**
 * GET /api/files/:fileId — serve an uploaded attachment image from GridFS.
 *
 * Auth (added 2026-07-30, Phase 21 live-sweep follow-up): wrapped in `withAuth`
 * so the route ENFORCES an active-org-member session itself, rather than
 * depending solely on proxy.ts's coarse cookie gate. Before this, GET had no
 * auth of its own and was reachable by anything the proxy let through — the one
 * /api route protected by the proxy alone. Consequences of withAuth:
 *   - unauthenticated request → 401 (defense in depth: denied at the route even
 *     if the proxy gate were ever bypassed / a route were mistakenly made public);
 *   - a machine (Bearer) credential → 403: /api/files/** is NOT on the machine
 *     allowlist (machine-allowlist.ts), so withAuth's machine branch denies it by
 *     deny-by-default. The m365-mcp MCP has no business reading raw blobs.
 * Legitimate loads are same-origin <img> renders (MarkdownRenderer / ReplyItem),
 * so the session cookie is always present; no email/digest path embeds these URLs
 * (verified 2026-07-30). Cache-Control is `private` (not `public`) now that the
 * response is session-gated, so a shared cache can't serve one user's fetch to
 * another.
 *
 * Per-file authorization (2026-12-14): being a signed-in member is no longer
 * enough. The caller must be able to reach the file through the resource it is
 * attached to (a reply on a thread they can read, or a profile picture), or be
 * its uploader; see canReadFile in lib/file-access.ts for the full rule. A file
 * the caller can't reach gets 403, the same "not yours" answer the reply and
 * thread routes give. Before this, any member could read any attachment by id,
 * including uploads never attached and files from deleted replies.
 */
export const GET = withAuth(async (_req, context, user) => {
  const { fileId } = await context.params;
  await connectDB();

  // The URL allowlist's rule (lib/limits.ts): 24 hex digits, nothing else.
  if (!isUrlSegment("objectId", fileId)) {
    return NextResponse.json({ error: "Invalid file ID" }, { status: 400 });
  }
  const objectId = new ObjectId(fileId);

  const bucket = getGridFSBucket();

  // Check file exists
  const files = await bucket.find({ _id: objectId }).toArray();
  if (files.length === 0) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  const file = files[0];
  if (!(await canReadFile(user, file))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const downloadStream = bucket.openDownloadStream(objectId);

  // Collect stream into buffer (Next.js App Router does not support Node streams directly)
  const chunks: Buffer[] = [];
  for await (const chunk of downloadStream) {
    chunks.push(Buffer.from(chunk));
  }
  const buffer = Buffer.concat(chunks);

  // The type served is read from the bytes, as uploads are checked
  // (lib/image-type.ts), not from the stored label: files uploaded before
  // that check carry whatever type the browser declared, such as image/jpg.
  // Only PNG, JPEG, GIF and WebP bytes are served inline; anything else (an
  // SVG, for instance) goes out as a download, so it never renders as a
  // document on this origin. nosniff stops the browser guessing a type, and
  // the sandbox CSP keeps even a directly opened file from running script.
  const sniffedType = detectImageType(buffer);
  const inline = sniffedType !== null;
  const filename = cleanFileName(String(file.filename ?? "image"));
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": sniffedType ?? "application/octet-stream",
      "Content-Length": buffer.byteLength.toString(),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${encodeURIComponent(filename)}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
});
