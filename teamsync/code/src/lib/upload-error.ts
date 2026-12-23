/**
 * Client-side text for an image upload the server refused (/api/files). Safe
 * to import in client code: no server-only imports. Used by the reply
 * composer and the Settings avatar upload, so both say the same thing.
 */

import { BYTES } from '@/lib/limits';

// Same text as the upload route's refusal (api/files/route.ts).
export const UNSUPPORTED_IMAGE = 'Only PNG, JPEG, GIF or WebP images can be uploaded. Choose another image.';
// Same text as the upload route's size refusal (api/files/route.ts). The
// request guard refuses a much larger body first, with the bare code
// `payload_too_large` (lib/request-guard.ts); the user gets this sentence either way.
export const IMAGE_TOO_LARGE = `Images must be under ${BYTES.image / 1_000_000}MB. Choose a smaller one.`;
export const UPLOAD_FAILED = 'Image upload failed. Try again.';
// Over the account's storage quota (api/files/route.ts, BYTES.uploadQuotaPerAccount).
export const UPLOAD_QUOTA_FULL =
  `This image would go over your ${BYTES.uploadQuotaPerAccount / 1_000_000} MB of image storage. ` +
  'Delete replies with images you no longer need, then try again.';

/** The reason an upload was refused, from the route's own error and Retry-After. */
export async function uploadErrorMessage(res: Response): Promise<string> {
  const data = (await res.json().catch(() => null)) as { error?: unknown; retryAfter?: unknown } | null;
  if (res.status === 429) {
    const seconds = Number(data?.retryAfter ?? res.headers.get('Retry-After')) || 60;
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    return `Too many image uploads. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`;
  }
  // Over the account's storage quota (api/files/route.ts): its own sentence,
  // never the 5 MB one, which is wrong here.
  if (data?.error === 'upload_quota_full') return UPLOAD_QUOTA_FULL;
  if (res.status === 413 || data?.error === 'payload_too_large') return IMAGE_TOO_LARGE;
  // A sentence from the route is shown as is; a bare error code never is.
  if (typeof data?.error === 'string' && data.error && !/^[a-z0-9_]+$/.test(data.error)) return data.error;
  return UPLOAD_FAILED;
}
