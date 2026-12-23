'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { DeleteConfirmDialog } from './ConfirmDialog';
import Overlay from './ui/Overlay';

interface LightboxImage {
  src: string;
  fileId: string;
}

interface ImageLightboxProps {
  /** False while it fades out (the caller keeps it mounted for the exit). Default true. */
  open?: boolean;
  images: LightboxImage[];
  index: number;
  onNavigate: (index: number) => void;
  onClose: () => void;
  onDelete?: (fileId: string) => void;
}

export default function ImageLightbox({
  open = true,
  images,
  index,
  onNavigate,
  onClose,
  onDelete,
}: ImageLightboxProps) {
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragStart = useRef<{ mx: number; my: number; ox: number; oy: number } | null>(null);
  const isDragging = useRef(false);
  const current = images[index];
  const hasPrev = index > 0;
  const hasNext = index < images.length - 1;

  // The page behind is locked, Escape closes it (topmost only, so an open
  // delete confirmation takes Escape first), and it fades in and out: all
  // the shared overlay's (ui/Overlay.tsx, the "viewer" variant: its 90% black,
  // no blur).

  // Reset zoom and pan when navigating to a different image. Syncing local
  // view state to the `index` prop is a genuine effect use (external-driven
  // reset), not derivable render state.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reset view state on index change (prop sync)
  useEffect(() => { setZoom(1); setOffset({ x: 0, y: 0 }); }, [index]);

  // Reset pan when zooming back to 1
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.stopPropagation();
    setZoom((z) => {
      const next = Math.min(5, Math.max(1, z - e.deltaY * 0.001));
      if (next === 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (zoom <= 1) return;
    e.preventDefault();
    dragStart.current = { mx: e.clientX, my: e.clientY, ox: offset.x, oy: offset.y };
    isDragging.current = false;
   
  }, [zoom, offset]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!dragStart.current) return;
    const dx = e.clientX - dragStart.current.mx;
    const dy = e.clientY - dragStart.current.my;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) isDragging.current = true;
    setOffset({ x: dragStart.current.ox + dx, y: dragStart.current.oy + dy });
  }, []);

  const handleMouseUp = useCallback(() => {
    dragStart.current = null;
  }, []);

  // Arrows move between images, but not while the delete confirmation is
  // open (it would otherwise delete the image the arrow moved to).
  useEffect(() => {
    if (!open || showDeleteConfirm) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'ArrowLeft' && hasPrev) onNavigate(index - 1);
      if (e.key === 'ArrowRight' && hasNext) onNavigate(index + 1);
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, index, hasPrev, hasNext, onNavigate, showDeleteConfirm]);

  if (!current) return null;

  return (
    <>
    <Overlay
      open={open}
      onClose={onClose}
      variant="viewer"
      scroll={false}
      positionClassName=""
      className="w-full h-full flex items-center justify-center"
      // A click outside the image and the controls closes it, as before.
      panelProps={{
        onClick: (e) => {
          if (e.target === e.currentTarget) onClose();
        },
        onMouseMove: handleMouseMove,
        onMouseUp: handleMouseUp,
        onMouseLeave: handleMouseUp,
      }}
    >
      {/* Enlarged image */}
      <img
        src={current.src}
        alt=""
        className="max-w-[90vw] max-h-[80vh] object-contain select-none"
        style={{
          transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
          // Reading dragStart.current during render is intentional: it disables
          // the CSS transition mid-drag (mousemove sets offset → re-render, at
          // which point the drag ref is set) for 1:1 pointer tracking. It is a
          // rendering hint only, never state the component must react to.
          // eslint-disable-next-line react-hooks/refs -- transition hint reads drag ref; not reactive state
          transition: dragStart.current ? 'none' : 'transform 0.1s ease',
          cursor: zoom > 1 ? 'grab' : 'default',
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (isDragging.current) isDragging.current = false;
        }}
        onMouseDown={handleMouseDown}
        onWheel={handleWheel}
        draggable={false}
      />

      {/* Bottom floating controls */}
      <div
        className="fixed bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-[#232323] border border-[#383838] shadow-2xl px-3 py-2"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => onNavigate(index - 1)}
          disabled={!hasPrev}
          aria-label="Previous image"
          className="text-[#A39C8F] hover:text-[#EFECE7] disabled:opacity-25 transition-colors p-1"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 3L5 8l5 5" />
          </svg>
        </button>

        <span className="text-xs text-[#A39C8F] uppercase tracking-widest min-w-[48px] text-center">
          {index + 1} / {images.length}
        </span>

        <button
          type="button"
          onClick={() => onNavigate(index + 1)}
          disabled={!hasNext}
          aria-label="Next image"
          className="text-[#A39C8F] hover:text-[#EFECE7] disabled:opacity-25 transition-colors p-1"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 3l5 5-5 5" />
          </svg>
        </button>

        {onDelete && (
          <>
            <div className="w-px h-4 bg-[#383838] mx-1" />
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(true)}
              aria-label="Delete image"
              className="text-[#A39C8F] hover:text-red-400 transition-colors p-1"
            >
              <svg width="14" height="14" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 3h8M4 3V2h4v1M3 3l.5 7h5l.5-7" />
              </svg>
            </button>
          </>
        )}
      </div>
    </Overlay>

      {/* Outside the viewer's panel, so a click in the confirmation (Cancel,
          its backdrop) no longer bubbles to the viewer's click-outside close. */}
      <DeleteConfirmDialog
        isOpen={showDeleteConfirm}
        message="Remove this image from the reply? This cannot be undone."
        confirmLabel="Delete Image"
        onConfirm={() => {
          setShowDeleteConfirm(false);
          onDelete?.(current.fileId);
        }}
        onCancel={() => setShowDeleteConfirm(false)}
      />
    </>
  );
}
