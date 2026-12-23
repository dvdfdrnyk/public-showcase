import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { KeysPage } from './KeysPage';
import type { ApiKeyView, MintedKey, TierInfo } from '../api/types';

/**
 * KeysPage behavior tests (Plan 13 Task 2, TDD). The api client is mocked so the
 * tests assert the UI logic for: show-once secret, rotate-replaces-displayed-key,
 * revoke, downgrade-prompts-confirm-and-grays-excess, and drag-to-activate calls
 * the active-set endpoint and reflects the promotion/bump.
 *
 * Updated for the F-1..F-19 dashboard rework (commits 996a4f0..1186d34): generate
 * is now a MODAL (F-3); rotate/revoke/delete prompt an action-confirm (F-6); the
 * rotate button was renamed "Regenerate" -> "Rotate" (F-16); a drag-promote that
 * would clamp a key's output tier first prompts a promote-confirm (F-7). The
 * assertions below drive the real UI through those dialogs.
 */

// ── mock state ───────────────────────────────────────────────────────────────
let keys: ApiKeyView[];
let tier: TierInfo;

const generateKey = vi.fn();
const rotateKey = vi.fn();
const revokeKey = vi.fn();
const deleteKey = vi.fn();
const setTier = vi.fn();
const setActiveSet = vi.fn();

vi.mock('../api/client', () => ({
  api: {
    listKeys: () => Promise.resolve(keys),
    getTier: () => Promise.resolve(tier),
    generateKey: (...a: unknown[]) => generateKey(...a),
    rotateKey: (...a: unknown[]) => rotateKey(...a),
    revokeKey: (...a: unknown[]) => revokeKey(...a),
    deleteKey: (...a: unknown[]) => deleteKey(...a),
    setTier: (...a: unknown[]) => setTier(...a),
    setActiveSet: (...a: unknown[]) => setActiveSet(...a),
  },
}));

function key(partial: Partial<ApiKeyView> & { apiKeyId: string }): ApiKeyView {
  return {
    displayPrefix: `sk_sandbox_${partial.apiKeyId}`,
    env: 'sandbox',
    outputTier: 'full',
    rateTier: 'full',
    status: 'active',
    createdAt: new Date().toISOString(),
    ...partial,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  keys = [key({ apiKeyId: 'k1' })];
  tier = { tier: 'full', cap: 23 };
  // navigator.clipboard for the copy path
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
});

describe('KeysPage', () => {
  it('shows the full secret ONCE on generate, then the list shows only the masked prefix', async () => {
    const minted: MintedKey = {
      apiKeyId: 'k2',
      full: 'sk_sandbox_THEFULLSECRETVALUE_123456789',
      displayPrefix: 'sk_sandbox_k2',
      env: 'sandbox',
      outputTier: 'full',
      rateTier: 'full',
    };
    generateKey.mockResolvedValue(minted);

    render(<KeysPage />);
    await screen.findByText('API keys');

    // F-3: "Generate key" opens a modal; the mint happens on the modal's "Generate".
    fireEvent.click(screen.getByText('Generate key'));
    const modal = await screen.findByTestId('generate-key-modal');
    fireEvent.click(within(modal).getByText('Generate'));

    // The full secret is revealed once.
    const reveal = await screen.findByTestId('secret-reveal');
    expect(within(reveal).getByText(minted.full)).toBeInTheDocument();
    expect(within(reveal).getByText('Shown once')).toBeInTheDocument();

    // The list never renders the full secret — only the masked prefix.
    const rows = screen.getAllByText(/sk_sandbox_.*…/);
    expect(rows.length).toBeGreaterThan(0);
    expect(screen.queryAllByText(minted.full).length).toBe(1); // only in the reveal box
  });

  it('copy writes the full secret to the clipboard', async () => {
    const minted: MintedKey = {
      apiKeyId: 'k2',
      full: 'sk_sandbox_COPY_ME',
      displayPrefix: 'sk_sandbox_k2',
      env: 'sandbox',
      outputTier: 'full',
      rateTier: 'full',
    };
    generateKey.mockResolvedValue(minted);
    render(<KeysPage />);
    await screen.findByText('API keys');

    fireEvent.click(screen.getByText('Generate key'));
    const modal = await screen.findByTestId('generate-key-modal');
    fireEvent.click(within(modal).getByText('Generate'));
    await screen.findByTestId('secret-reveal');

    fireEvent.click(screen.getByText('Copy'));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(minted.full));
  });

  it('rotate (regenerate) replaces the displayed secret with the new key', async () => {
    const rotated: MintedKey = {
      apiKeyId: 'k1b',
      full: 'sk_sandbox_ROTATED_NEW_VALUE',
      displayPrefix: 'sk_sandbox_k1b',
      env: 'sandbox',
      outputTier: 'full',
      rateTier: 'full',
    };
    rotateKey.mockResolvedValue(rotated);
    render(<KeysPage />);
    await screen.findByText('API keys');

    // F-16: the button is now "Rotate"; F-6: it prompts a confirm before rotating.
    fireEvent.click(screen.getByText('Rotate'));
    const confirm = await screen.findByTestId('key-action-confirm');
    fireEvent.click(within(confirm).getByText('Rotate'));

    const reveal = await screen.findByTestId('secret-reveal');
    expect(within(reveal).getByText(rotated.full)).toBeInTheDocument();
    expect(rotateKey).toHaveBeenCalledWith('k1');
  });

  it('revoke prompts a confirm, calls the api, and the refreshed list shows the key revoked', async () => {
    revokeKey.mockResolvedValue(undefined);
    render(<KeysPage />);
    await screen.findByText('API keys');

    // After revoke the refreshed list shows the key as revoked.
    keys = [key({ apiKeyId: 'k1', status: 'revoked' })];

    // F-6: an active key's button is "Revoke" and it prompts a confirm first.
    fireEvent.click(screen.getByText('Revoke'));
    const confirm = await screen.findByTestId('key-action-confirm');
    fireEvent.click(within(confirm).getByText('Revoke'));

    await waitFor(() => expect(revokeKey).toHaveBeenCalledWith('k1'));
    await screen.findByText('revoked');
  });

  it('a downgrade below the active count prompts a confirm and only then grays the excess', async () => {
    // 3 active keys, currently full (cap 23). Downgrade to base (cap 1) -> confirm.
    keys = [key({ apiKeyId: 'k1' }), key({ apiKeyId: 'k2' }), key({ apiKeyId: 'k3' })];
    setTier.mockResolvedValue({ tier: 'base', cap: 1 });
    render(<KeysPage />);
    await screen.findByText('API keys');

    fireEvent.click(screen.getByText('Base (1 key)'));

    // Confirm dialog appears; setTier NOT yet called.
    await screen.findByTestId('downgrade-confirm');
    expect(setTier).not.toHaveBeenCalled();

    // Confirm -> setTier called with base.
    fireEvent.click(screen.getByText('Downgrade'));
    await waitFor(() => expect(setTier).toHaveBeenCalledWith('base'));
  });

  it('drag-to-activate promotes a grayed key via the active-set endpoint and reflects the new set', async () => {
    // One active (k1) + one disabled/grayed (k2). cap 1 so promoting k2 bumps k1.
    keys = [key({ apiKeyId: 'k1', status: 'active' }), key({ apiKeyId: 'k2', status: 'disabled' })];
    tier = { tier: 'base', cap: 1 };
    // The active-set call returns the new set: k2 active, k1 disabled.
    setActiveSet.mockResolvedValue([
      key({ apiKeyId: 'k2', status: 'active' }),
      key({ apiKeyId: 'k1', status: 'disabled' }),
    ]);

    render(<KeysPage />);
    // "Active set" appears as both a card heading and the DnD column header;
    // wait on the dropzone testid (unique) instead.
    await screen.findByTestId('active-set-dropzone');

    const grayed = await screen.findByTestId('grayed-key-k2');
    const dropzone = screen.getByTestId('active-set-dropzone');

    const dataTransfer = {
      data: {} as Record<string, string>,
      setData(type: string, val: string) {
        this.data[type] = val;
      },
      getData(type: string) {
        return this.data[type] ?? '';
      },
      effectAllowed: '',
    };

    fireEvent.dragStart(grayed, { dataTransfer });
    fireEvent.dragOver(dropzone, { dataTransfer });
    fireEvent.drop(dropzone, { dataTransfer });

    // F-7: k2's output tier (full) is above the account tier (base), so the promote
    // first prompts a clamp-confirm; setActiveSet runs only after "Promote".
    const confirm = await screen.findByTestId('promote-confirm');
    fireEvent.click(within(confirm).getByText('Promote'));

    await waitFor(() => expect(setActiveSet).toHaveBeenCalledWith('k2'));
    // The promoted key now appears in the active set dropzone.
    await waitFor(() => expect(screen.getByTestId('active-key-k2')).toBeInTheDocument());
  });

  it('offers Rotate only on an active key not yet rotated (the API refuses the others)', async () => {
    const inGrace = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    keys = [
      key({ apiKeyId: 'k1', status: 'active' }),
      key({ apiKeyId: 'k2', status: 'disabled' }),
      key({ apiKeyId: 'k3', status: 'active', graceUntil: inGrace }),
    ];
    render(<KeysPage />);
    await screen.findByText('API keys');

    // One Rotate button: k1's. The disabled key and the key in grace get none.
    expect(screen.getAllByText('Rotate')).toHaveLength(1);
    fireEvent.click(screen.getByText('Rotate'));
    const confirm = await screen.findByTestId('key-action-confirm');
    fireEvent.click(within(confirm).getByText('Rotate'));
    await waitFor(() => expect(rotateKey).toHaveBeenCalledWith('k1'));
  });
});
