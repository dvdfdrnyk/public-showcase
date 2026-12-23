'use client';

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { DiscardConfirmDialog, DISCARD_CLOSE_MESSAGE } from './ConfirmDialog';

/**
 * A1 (v2.0.11, David: "add the discard modal for destructive exits (when
 * there is a draft or any dirty fields / any user input)"): an overlay that
 * holds the user's input asks before a close would lose it.
 *
 * Every way out goes through `requestClose`: the overlay's `onClose` (Escape
 * and a click on the backdrop), Cancel and ✕. With input, it opens the
 * Discard confirmation ("You have unsaved changes. Discard them and close?");
 * Discard closes, Keep Editing goes back to the form. With no input (empty,
 * or a prefilled value unchanged) it closes at once, as before.
 *
 * The confirmation sits on top of the form (the shared overlay stack), so
 * Escape on it returns to the form. A form keeps its own busy guard
 * (`dismissible={false}` while saving). A picker's search or filter box is
 * not input here: the caller leaves it out of `hasInput`.
 *
 * Render `discardDialog` beside the overlay.
 */
export function useDiscardGuard(
  hasInput: boolean,
  close: () => void,
): { requestClose: () => void; discardDialog: ReactNode; asking: boolean } {
  const [asking, setAsking] = useState(false);

  // The latest input state and close, for a stable requestClose.
  const latest = useRef({ hasInput, close });
  useLayoutEffect(() => {
    latest.current = { hasInput, close };
  });

  const requestClose = useCallback(() => {
    if (latest.current.hasInput) setAsking(true);
    else latest.current.close();
  }, []);

  const discardDialog = (
    <DiscardConfirmDialog
      isOpen={asking}
      message={DISCARD_CLOSE_MESSAGE}
      onConfirm={() => {
        setAsking(false);
        latest.current.close();
      }}
      onCancel={() => setAsking(false)}
    />
  );

  return { requestClose, discardDialog, asking };
}
