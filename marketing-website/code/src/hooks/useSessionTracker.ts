import { useEffect, useRef } from 'react';

export interface SessionData {
  sections_viewed: string[];
  time_on_page_ms: number;
  cta_source: string;
  utm_params: Record<string, string>;
  referrer: string;
  device_type: 'mobile' | 'tablet' | 'desktop';
  viewport: { width: number; height: number };
}

export function useSessionTracker() {
  const dataRef = useRef<SessionData>({
    sections_viewed: [],
    time_on_page_ms: 0,
    cta_source: '',
    utm_params: Object.fromEntries(new URLSearchParams(window.location.search)),
    referrer: document.referrer,
    device_type: window.innerWidth < 768 ? 'mobile' : window.innerWidth < 1024 ? 'tablet' : 'desktop',
    viewport: { width: window.innerWidth, height: window.innerHeight },
  });
  const startTime = useRef(performance.now());

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            const id = entry.target.getAttribute('data-section');
            if (id && !dataRef.current.sections_viewed.includes(id)) {
              dataRef.current.sections_viewed.push(id);
            }
          }
        });
      },
      { threshold: 0.3 }
    );
    document.querySelectorAll('[data-section]').forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  const getSessionData = (ctaSource: string): SessionData => ({
    ...dataRef.current,
    cta_source: ctaSource,
    time_on_page_ms: Math.round(performance.now() - startTime.current),
  });

  return { getSessionData };
}
