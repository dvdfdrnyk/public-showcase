// pdf.ts — a tiny dependency-free PDF writer for the submission package (Plan 10-13).
//
// The submission-package assembly lives in NestJS (RESEARCH Architectural Responsibility
// Map: summary sheet in Python/reportlab at scrub time — 10-09; FINAL package assembly +
// the addressed-but-unsent email body in Nest). The application PDF is a standardized,
// data-only cover document populated from the deal's intake; the merchant's bank-statement
// PDFs and the Python summary sheet are bundled alongside it by reference (paths recorded on
// the SubmissionPackage row + folded into the contents hash).
//
// We deliberately add NO PDF dependency: a minimal, valid single-page PDF is emitted by hand.
// (The repo-root pnpm-lock.yaml must stay byte-identical; the no-transmission constraint also
// forbids pulling email/network libs.) The output is a real %PDF-1.4 file that any reader
// opens — enough for an internal-testing application cover sheet (full design-token fidelity
// is a later concern; this is a DATA PDF).
//
// Voice rules (req 14): the emitted text is declarative, ASCII-clean, with no exclamation
// mark, no em/en dash, and no emoji (the same discipline as the Python summary sheet).

/** Escape the characters that are special inside a PDF text string literal. */
function escapePdfText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Render a value as declarative, ASCII-clean text (no !/em-dash/emoji per req 14).
 * Mirrors the Python summary sheet's _clean sanitizer so the whole package shares one voice.
 */
export function cleanText(text: unknown): string {
  let s = String(text ?? '');
  const replacements: Array<[RegExp, string]> = [
    [/—/g, '-'], // em dash -> hyphen
    [/–/g, '-'], // en dash -> hyphen
    [/[‘’]/g, "'"], // smart single quotes -> apostrophe
    [/[“”]/g, '"'], // smart double quotes -> straight quote
    [/!/g, '.'], // no exclamation marks
  ];
  for (const [bad, good] of replacements) s = s.replace(bad, good);
  // Strip any remaining non-ASCII (emoji / exotic punctuation) defensively.
  // eslint-disable-next-line no-control-regex
  return s.replace(/[^\x00-\x7F]/g, '');
}

/**
 * Build a minimal valid single-page PDF whose body is the given lines of text.
 * Deterministic for identical input (no timestamps embedded) so a package assembled
 * from identical inputs hashes the same.
 */
export function buildSimplePdf(title: string, lines: string[]): Buffer {
  const cleanTitle = cleanText(title);
  const cleanLines = lines.map(cleanText);

  // Compose the text content stream: a title line then the body lines, top-down.
  const fontSize = 11;
  const leading = 16;
  let startY = 760;
  const textOps: string[] = [];
  textOps.push('BT');
  textOps.push('/F1 16 Tf');
  textOps.push(`72 ${startY} Td`);
  textOps.push(`(${escapePdfText(cleanTitle)}) Tj`);
  startY -= 28;
  textOps.push(`/F1 ${fontSize} Tf`);
  textOps.push(`0 -28 TD`);
  for (const line of cleanLines) {
    textOps.push(`(${escapePdfText(line)}) Tj`);
    textOps.push(`0 -${leading} TD`);
  }
  textOps.push('ET');
  const content = textOps.join('\n');
  const contentBytes = Buffer.byteLength(content, 'latin1');

  // Assemble the 5 PDF objects (catalog, pages, page, content stream, font), tracking
  // byte offsets for the xref table.
  const objects: string[] = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objects.push(
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
  );
  objects.push(`<< /Length ${contentBytes} >>\nstream\n${content}\nendstream`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (const off of offsets) {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  pdf += `startxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'latin1');
}
