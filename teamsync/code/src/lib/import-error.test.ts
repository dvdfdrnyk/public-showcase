import { describe, it, expect } from 'vitest';
import { importErrorMessage } from './import-error';
import { IMAGE_TOO_LARGE, UPLOAD_FAILED, uploadErrorMessage } from './upload-error';
import { BYTES } from './limits';

/** Error codes become sentences; no bare code or developer detail reaches the user. */

describe('importErrorMessage', () => {
  it('one sentence per code, after "Import failed."', () => {
    expect(importErrorMessage('db_create_failed', 'internal error (details in the server log)')).toBe(
      'Import failed. The project could not be created. Try again.',
    );
    expect(importErrorMessage('rate_limited')).toBe('Import failed. Too many imports in a short time. Try again in a few minutes.');
    expect(importErrorMessage('validation', 'title: String must contain at most 200 character(s)')).toBe(
      'Import failed. Check the project details and try again.',
    );
  });

  it('the route\'s own sentence for no_push_access; "Try again." for anything unknown', () => {
    expect(importErrorMessage('no_push_access', 'Importing this repository adds .team-sync.yml, which needs write access.')).toBe(
      'Import failed. Importing this repository adds .team-sync.yml, which needs write access.',
    );
    expect(importErrorMessage('GitHubNotConnectedError')).toBe('Import failed. Try again.');
    expect(importErrorMessage(undefined)).toBe('Import failed. Try again.');
  });
});

describe('uploadErrorMessage', () => {
  const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  it('the request guard\'s payload_too_large becomes the size sentence', async () => {
    expect(await uploadErrorMessage(res(413, { error: 'payload_too_large' }))).toBe(IMAGE_TOO_LARGE);
    // Over the storage quota: its own sentence, with the quota's own number.
    expect(await uploadErrorMessage(res(413, { error: 'upload_quota_full' }))).toBe(
      'This image would go over your 200 MB of image storage. Delete replies with images you no longer need, then try again.',
    );
    expect(BYTES.uploadQuotaPerAccount).toBe(200_000_000);
  });

  it('a route sentence is shown as is; a bare code never is', async () => {
    expect(await uploadErrorMessage(res(400, { error: 'Image must be under 5MB' }))).toBe('Image must be under 5MB');
    expect(await uploadErrorMessage(res(500, { error: 'upload_failed' }))).toBe(UPLOAD_FAILED);
    expect(await uploadErrorMessage(res(429, { retryAfter: 120 }))).toBe('Too many image uploads. Try again in 2 minutes.');
  });
});
