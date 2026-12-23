/**
 * Text in the display font (Playfair) that never blocks or swaps (B6a, round
 * 4: "the fallback at once, then a 200 ms crossfade to Playfair").
 *
 * Two layers share one grid cell (globals.css `.pf-swap`): the fallback,
 * drawn by `::before` from `data-text`, and the text itself in Playfair. The
 * text stays the element's one text node, so its `textContent` and accessible
 * name are unchanged (the `::before` content has empty alt text). The head
 * script in the root layout decides between the crossfade and showing
 * Playfair directly (lib/head-scripts.ts).
 *
 * The parent sets the display font, as before; `block` for a heading that
 * can wrap (it fills the heading's width instead of sitting inline).
 *
 * Pure: no hooks, no `'use client'`.
 */
export default function DisplayText({
  children,
  block = false,
  testId,
}: {
  children: string;
  block?: boolean;
  testId?: string;
}) {
  return (
    <span className={block ? 'pf-swap pf-block' : 'pf-swap'} data-text={children} data-testid={testId}>
      <span className="pf-face">{children}</span>
    </span>
  );
}
