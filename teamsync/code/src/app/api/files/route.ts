import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { uploadToGridFS, storedBytesOf, MAX_IMAGE_SIZE_BYTES } from '@/lib/gridfs';
import { detectImageType, cleanFileName } from '@/lib/image-type';
import { rateLimitResponse } from '@/lib/rate-limit';
import { BYTES } from '@/lib/limits';

/**
 * The refusal once an account's images would pass its storage quota
 * (BYTES.uploadQuotaPerAccount): a code, which lib/upload-error.ts turns into
 * the screens' own text (a route file exports only handlers).
 */
const UPLOAD_QUOTA_FULL = 'upload_quota_full';

export const POST = withAuth(async (req, _context, user) => {
  await connectDB();
  const limited = await rateLimitResponse('upload', user._id);
  if (limited) return limited;

  const formData = await req.formData();
  const file = formData.get('file') as File | null;

  if (!file || typeof file === 'string') {
    return NextResponse.json({ error: 'Choose an image to upload.' }, { status: 400 });
  }

  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return NextResponse.json(
      { error: `Images must be under ${MAX_IMAGE_SIZE_BYTES / 1_000_000}MB. Choose a smaller one.` },
      { status: 400 },
    );
  }

  // The type comes from the bytes, not from the browser's declared type, and
  // only raster images are accepted (lib/image-type.ts): an SVG served from
  // this origin could run script with the viewer's session.
  const buffer = Buffer.from(await file.arrayBuffer());
  const type = detectImageType(buffer);
  if (!type) {
    return NextResponse.json({ error: 'Only PNG, JPEG, GIF or WebP images can be uploaded. Choose another image.' }, { status: 400 });
  }

  // Everything one account keeps is at most BYTES.uploadQuotaPerAccount. Two
  // uploads at once can each pass this check, so an account can end up over
  // by at most what it sends at the same moment (each image ≤ 5MB).
  const stored = await storedBytesOf(String(user._id));
  if (stored + buffer.byteLength > BYTES.uploadQuotaPerAccount) {
    return NextResponse.json({ error: UPLOAD_QUOTA_FULL }, { status: 413 });
  }

  const result = await uploadToGridFS(buffer, cleanFileName(file.name), type, String(user._id));

  return NextResponse.json(result, { status: 201 });
});
