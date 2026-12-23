'use client';

import { useEffect, useRef } from 'react';
import { DEMO_BANNER_TEXT } from '@/lib/demo';
import { isDemoClient } from './demo-client';

/**
 * The demo copy's persistent banner (approved text), fixed to the bottom of
 * the window on every page. It is in every page's markup and shown only when
 * <html data-demo="1"> (globals.css), so pages prerendered at build time get
 * it too, before they paint. Its height is measured (it wraps on a phone) and
 * reserved at the bottom of the page and under the app's toasts
 * (--demo-banner-height). It ignores the pointer, so nothing under it stops
 * being clickable.
 */
export default function DemoBanner() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !isDemoClient()) return;
    const root = document.documentElement;
    const measure = () => root.style.setProperty('--demo-banner-height', `${el.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--demo-banner-height');
    };
  }, []);

  return (
    <div
      ref={ref}
      className="demo-banner pointer-events-none fixed inset-x-0 bottom-0 z-[45] backdrop-blur-sm"
      style={{ backgroundColor: 'rgba(18, 18, 18, 0.9)', borderTop: '1px solid #383838' }}
    >
      <p className="px-4 py-2 text-center text-[11px]/[15px]" style={{ color: '#A39C8F', letterSpacing: '0.03em' }}>
        {DEMO_BANNER_TEXT}
      </p>
    </div>
  );
}
