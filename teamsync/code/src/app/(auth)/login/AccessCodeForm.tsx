'use client';

import { useState, type ClipboardEvent, type FormEvent } from 'react';
import { DEMO_CODE_FAILED_MESSAGE, DEMO_TOO_MANY_ATTEMPTS_MESSAGE } from '@/lib/demo';
import { formatAccessCodeInput } from '@/lib/access-code';
import { TEXT } from '@/lib/limits';

/**
 * Sign-in with an access code (spec step 2): the field "Access code" and the
 * button "Enter demo", then the confirmation page, then into the code's own
 * copy of the demo. The code goes only into POST bodies (/api/auth/code),
 * never into a URL.
 */

// The confirmation page's text (approved by David, 2026-12-15, exact: spec decision 3),
// shown as three centered paragraphs (David, 2026-12-20: layout only, the
// words unchanged).
export const DEMO_CONFIRMATION_PARAGRAPHS = [
  'You are about to enter a demo copy of TeamSync, not the real app. It runs on a fictional team and sample data.',
  "Click, edit and save anything you like: your changes stay in this access code's own copy of the demo until it " +
    'is reset. Nothing is sent to the real TeamSync, GitHub, email or AI.',
  'Some features rely on access the demo does not have due to the reduced scope, so they may work differently, ' +
    'be limited, or not work at all.',
] as const;

/** The whole approved text, as one string (the paragraphs joined). */
export const DEMO_CONFIRMATION_TEXT = DEMO_CONFIRMATION_PARAGRAPHS.join(' ');

// Approved by David (text pass 2026-12-18, rows 4–10). "Go back" returns to
// the form with the code still filled in.
export const ACCESS_CODE_TEXT = {
  codeFieldHint: 'XXXX-XXXX',
  confirmHeading: 'Before you enter',
  confirmButton: 'Continue to the demo',
  goBack: 'Go back',
  building: 'Opening your copy of the demo. The first visit can take a few seconds.',
  failed: 'Something went wrong. Try again in a moment.',
  backToGitHub: 'Back to GitHub sign-in',
} as const;

type View = 'form' | 'confirm' | 'entering';

const APPROVED_MESSAGES = new Set<string>([DEMO_CODE_FAILED_MESSAGE, DEMO_TOO_MANY_ATTEMPTS_MESSAGE]);

async function postCode(code: string, confirm: boolean): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const res = await fetch('/api/auth/code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(confirm ? { code, confirm: true } : { code }),
    });
    if (res.ok) return { ok: true };
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
    const message = typeof body?.error === 'string' && APPROVED_MESSAGES.has(body.error) ? body.error : ACCESS_CODE_TEXT.failed;
    return { ok: false, message };
  } catch {
    return { ok: false, message: ACCESS_CODE_TEXT.failed };
  }
}

const buttonStyle = { backgroundColor: '#EFECE7', color: '#121212', border: 'none' } as const;
const secondaryStyle = { color: '#A39C8F', border: '1px solid #383838', background: 'none' } as const;

/**
 * `onSubmit`: a code was sent to be checked (the login page then hides any
 * earlier notice, such as "no longer active", so it can't stand over the
 * confirmation for a new code).
 */
export default function AccessCodeForm({ onBack, onSubmit }: { onBack?: () => void; onSubmit?: () => void }) {
  const [view, setView] = useState<View>('form');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function check(e: FormEvent) {
    e.preventDefault();
    if (busy || !code.trim()) return;
    onSubmit?.();
    setBusy(true);
    setError(null);
    const result = await postCode(code, false);
    setBusy(false);
    if (result.ok) setView('confirm');
    else setError(result.message);
  }

  // A paste is formatted before it goes in: the field's maxLength (9) would
  // otherwise cut a pasted ` abcd efgh` (10 characters) before onChange sees it.
  function paste(e: ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData('text');
    if (!text) return;
    e.preventDefault();
    const input = e.currentTarget;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    setCode(formatAccessCodeInput(input.value.slice(0, start) + text + input.value.slice(end)));
  }

  async function enter() {
    if (busy) return;
    setBusy(true);
    setView('entering');
    const result = await postCode(code, true);
    if (result.ok) {
      // A full page load on purpose: the app starts fresh under the new
      // session, with nothing cached from the signed-out login page.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/projects');
      return;
    }
    setBusy(false);
    setError(result.message);
    setView('form');
  }

  if (view === 'confirm' || view === 'entering') {
    return (
      <div className="text-center">
        <h2 className="text-xs uppercase tracking-widest mb-4" style={{ color: '#A39C8F' }}>
          {ACCESS_CODE_TEXT.confirmHeading}
        </h2>
        <div className="mb-8 space-y-4" data-testid="demo-confirmation">
          {DEMO_CONFIRMATION_PARAGRAPHS.map((paragraph) => (
            <p key={paragraph} className="text-sm text-center" style={{ color: '#EFECE7', lineHeight: '22px' }}>
              {paragraph}
            </p>
          ))}
        </div>
        {view === 'entering' ? (
          <p role="status" aria-live="polite" className="text-xs" style={{ color: '#A39C8F' }}>
            {ACCESS_CODE_TEXT.building}
          </p>
        ) : (
          <>
            <button
              type="button"
              onClick={enter}
              disabled={busy}
              className="block text-center btn-trim btn-pad-2 text-xs font-medium uppercase tracking-widest w-full cursor-pointer"
              style={buttonStyle}
            >
              {ACCESS_CODE_TEXT.confirmButton}
            </button>
            <button
              type="button"
              onClick={() => setView('form')}
              className="block text-center btn-trim btn-pad-2 mt-3 text-xs font-medium uppercase tracking-widest w-full cursor-pointer"
              style={secondaryStyle}
            >
              {ACCESS_CODE_TEXT.goBack}
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <form method="post" onSubmit={check} noValidate>
      <label htmlFor="access-code" className="block text-xs uppercase tracking-widest mb-2" style={{ color: '#A39C8F' }}>
        Access code
      </label>
      <input
        id="access-code"
        name="access-code"
        value={code}
        onChange={(e) => setCode(formatAccessCodeInput(e.target.value))}
        onPaste={paste}
        placeholder={ACCESS_CODE_TEXT.codeFieldHint}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={TEXT.accessCode}
        className="block w-full px-3 py-2 mb-3 text-sm tracking-widest"
        style={{ backgroundColor: '#1E1E1E', color: '#EFECE7', border: '1px solid #383838' }}
      />
      {error && (
        <p role="alert" className="text-xs mb-3" style={{ color: '#E8A87C' }}>
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="block text-center btn-trim btn-pad-2 text-xs font-medium uppercase tracking-widest w-full cursor-pointer"
        style={buttonStyle}
      >
        Enter demo
      </button>
      {onBack && (
        <p className="text-xs text-center mt-3" style={{ color: '#A39C8F' }}>
          <button type="button" onClick={onBack} className="underline hover:text-[#EFECE7] cursor-pointer" style={{ background: 'none', border: 'none', color: 'inherit', padding: 0 }}>
            {ACCESS_CODE_TEXT.backToGitHub}
          </button>
        </p>
      )}
    </form>
  );
}
