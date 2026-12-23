/**
 * error-text: a screen shows the server's text only when it is a plain
 * sentence (an approved template from lib/limits.ts, the blanket write
 * refusal); a code, a status number or developer text becomes the screen's
 * fallback, and a 429 always reads "Too many attempts. Try again later."
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  TOO_MANY_ATTEMPTS,
  bodyErrorText,
  errorText,
  isPlainSentence,
  responseErrorText,
} from './error-text';
import { tooLongMessage, tooManyMessage } from '@/lib/limits';
import { WRITE_REFUSED_TEXT } from '@/lib/write-guard';
import { DEMO_TOO_MANY_ATTEMPTS_MESSAGE } from '@/lib/demo';

const FALLBACK = 'Could not save that change. Try again.';

afterEach(() => vi.restoreAllMocks());

describe('isPlainSentence', () => {
  it('accepts the approved templates and the blanket write refusal', () => {
    expect(isPlainSentence(tooLongMessage('Title', 120))).toBe(true);
    expect(isPlainSentence(tooManyMessage('A project', 20, 'tags'))).toBe(true);
    expect(isPlainSentence(tooLongMessage('Body', 20_000))).toBe(true);
    expect(isPlainSentence(WRITE_REFUSED_TEXT)).toBe(true);
  });

  it.each([
    'invalid_body',
    'invalid_path',
    'unsupported_file_type',
    'message_too_long',
    'payload_too_large',
    'rate_limited',
    'save_failed_400',
    'close_failed_500',
    'Save failed: invalid_path.',
    'Request failed (500).',
    'Could not load file (404).',
    'Preview failed (HTTP 502).',
    'Failed with status 422.',
    'status must be active, paused or archived',
    'status must be active, paused or archived.',
    'Expected string, received number',
    'Forbidden',
    'Unexpected token < in JSON at position 0',
    'Error: boom.\n    at fn (file.ts:1:1)',
    `A${' long'.repeat(80)}.`,
    '',
    null,
    undefined,
    42,
  ])('refuses %j', (text) => {
    expect(isPlainSentence(text)).toBe(false);
  });
});

describe('errorText', () => {
  it('shows a plain sentence, trimmed', () => {
    expect(errorText('  Title must be 120 characters or fewer. ', FALLBACK)).toBe('Title must be 120 characters or fewer.');
  });

  it('shows the fallback for a code', () => {
    expect(errorText('invalid_body', FALLBACK)).toBe(FALLBACK);
  });

  it('a 429 is always the approved too-many sentence', () => {
    expect(TOO_MANY_ATTEMPTS).toBe(DEMO_TOO_MANY_ATTEMPTS_MESSAGE);
    expect(errorText('rate_limited', FALLBACK, 429)).toBe('Too many attempts. Try again later.');
    expect(errorText('Slow down a little.', FALLBACK, 429)).toBe('Too many attempts. Try again later.');
  });
});

describe('bodyErrorText / responseErrorText', () => {
  it('prefers a plain `message`, then a plain `error`, then the fallback, and logs the code', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(bodyErrorText({ error: 'name_taken', message: 'Another member already uses this name.' }, 409, FALLBACK, 'x')).toBe(
      'Another member already uses this name.',
    );
    expect(bodyErrorText({ error: 'Path must be 1,024 characters or fewer.' }, 400, FALLBACK, 'x')).toBe(
      'Path must be 1,024 characters or fewer.',
    );
    expect(bodyErrorText({ error: 'invalid_path' }, 400, FALLBACK, 'x')).toBe(FALLBACK);
    expect(bodyErrorText(null, 500, FALLBACK, 'x')).toBe(FALLBACK);
    expect(log).toHaveBeenCalledWith('[x]', 400, 'invalid_path');

    const res = new Response(JSON.stringify({ error: 'rate_limited' }), { status: 429 });
    expect(await responseErrorText(res, FALLBACK, 'x')).toBe(TOO_MANY_ATTEMPTS);
    const html = new Response('<html>Bad gateway</html>', { status: 502 });
    expect(await responseErrorText(html, FALLBACK, 'x')).toBe(FALLBACK);
  });
});
