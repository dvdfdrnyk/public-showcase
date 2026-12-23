'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';

const COLORS = ['#FFD700', '#FF6B6B', '#4ECDC4', '#45B7D1', '#FFEAA7', '#A8E063', '#FF9FF3', '#C7ECEE'];

interface ConfettiProps {
  /** Viewport x coordinate (centre of burst) */
  x: number;
  /** Viewport y coordinate (centre of burst) */
  y: number;
  onDone: () => void;
  /** Number of particles (default 22) */
  count?: number;
  /** Distance multiplier — 1 = normal, 2 = twice as far (default 1) */
  spread?: number;
  /** Particle size multiplier — 1 = normal (default 1) */
  particleSize?: number;
  /** Duration before onDone fires in ms (default 900) */
  duration?: number;
  /** Per-particle animation duration in ms (default 850) */
  particleDuration?: number;
}

export default function Confetti({
  x,
  y,
  onDone,
  count = 22,
  spread = 1,
  particleSize = 1,
  duration = 900,
  particleDuration = 850,
}: ConfettiProps) {
  // Under reduced motion the burst is skipped (Q1, David 2026-12-22;
  // REDUCED_MOTION_LOOPS.confetti in src/lib/motion.ts): nothing is drawn and
  // onDone comes at once.
  const skip = usePrefersReducedMotion();

  useEffect(() => {
    const timer = setTimeout(onDone, skip ? 0 : duration);
    return () => clearTimeout(timer);
  }, [onDone, duration, skip]);

  if (skip || typeof document === 'undefined') return null;

  /* eslint-disable react-hooks/purity -- Decorative one-shot confetti burst.
     The per-particle jitter is intentionally randomized at render to seed a
     fire-and-forget CSS animation; there is no derived render state to compute,
     and the component unmounts (via onDone) before it can re-render, so the
     "unstable across re-renders" concern the rule guards against cannot occur. */
  const particles = Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * 360 + (Math.random() - 0.5) * (360 / count);
    const radians = (angle * Math.PI) / 180;
    const distance = (48 + Math.random() * 52) * spread;
    const tx = Math.cos(radians) * distance;
    // bias upward: subtract extra Y so burst goes up more than down
    const ty = Math.sin(radians) * distance - 18 * spread;
    const size = (5 + Math.random() * 5) * particleSize;
    const isCircle = i % 3 !== 0;
    const delay = Math.random() * 80;
    return {
      id: i,
      tx,
      ty,
      size,
      color: COLORS[i % COLORS.length],
      isCircle,
      delay,
    };
  });
  /* eslint-enable react-hooks/purity */

  return createPortal(
    <>
      <style>{`
        @keyframes confetti-burst {
          0%   { transform: translate(0, 0) scale(1); opacity: 1; }
          70%  { opacity: 0.9; }
          100% { transform: translate(var(--cx-tx), var(--cx-ty)) scale(0.3); opacity: 0; }
        }
      `}</style>
      {particles.map((p) => (
        <div
          key={p.id}
          style={
            {
              position: 'fixed',
              left: x,
              top: y,
              width: p.size,
              height: p.size,
              backgroundColor: p.color,
              borderRadius: p.isCircle ? '50%' : '2px',
              pointerEvents: 'none',
              zIndex: 9999,
              transform: 'translate(-50%, -50%)',
              '--cx-tx': `${p.tx}px`,
              '--cx-ty': `${p.ty}px`,
              animation: `confetti-burst ${particleDuration}ms ease-out ${p.delay}ms forwards`,
            } as React.CSSProperties
          }
        />
      ))}
    </>,
    document.body,
  );
}
