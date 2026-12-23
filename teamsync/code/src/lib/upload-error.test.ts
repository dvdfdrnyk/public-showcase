import { describe, it, expect } from 'vitest';
import { uploadErrorMessage } from './upload-error';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

describe('uploadErrorMessage: the real reason an image upload was refused', () => {
  it("shows the route's own reason for a refused type or size", async () => {
    expect(await uploadErrorMessage(json(400, { error: 'Only PNG, JPEG, GIF or WebP images are supported' }))).toBe(
      'Only PNG, JPEG, GIF or WebP images are supported',
    );
    expect(await uploadErrorMessage(json(400, { error: 'Image must be under 5MB' }))).toBe('Image must be under 5MB');
  });

  it('turns a 429 into a wait time, not the raw code', async () => {
    const msg = await uploadErrorMessage(json(429, { error: 'rate_limited', retryAfter: 125 }, { 'Retry-After': '125' }));
    expect(msg).not.toContain('rate_limited');
    expect(msg).toContain('3 minutes');
    expect(await uploadErrorMessage(json(429, { error: 'rate_limited' }, { 'Retry-After': '20' }))).toContain('1 minute.');
  });

  it('falls back to the generic text when the body has no reason', async () => {
    expect(await uploadErrorMessage(new Response('oops', { status: 500 }))).toBe('Image upload failed. Try again.');
  });
});
