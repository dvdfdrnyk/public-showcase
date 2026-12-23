import { useEffect, useState } from 'react';

/**
 * useScrollSpy — IntersectionObserver-based active-section tracker (Plan 17-07,
 * D-PP-07). Powers the ProjectTOC navigator's "current section" highlight as
 * the user scrolls. Hand-rolled per RESEARCH Pattern 5 (no library); pattern
 * sourced from the MDN IntersectionObserver docs (stable since 2017).
 *
 * Intentionally uses IntersectionObserver, NOT a `scroll` event listener:
 * the observer fires only when an observed section crosses the viewport
 * threshold, avoiding the per-frame layout thrash a scroll handler incurs.
 *
 * @param sectionIds  Element ids to observe, in document order.
 * @param rootMargin  Shrinks the observation box so the "active" section is
 *                    whatever sits in the upper-middle of the viewport rather
 *                    than the very top. Default biases to upper third.
 * @returns the id of the topmost currently-intersecting section, or the first
 *          id before any intersection is observed.
 */
export function useScrollSpy(
  sectionIds: string[],
  rootMargin = '-30% 0% -60% 0%',
): string {
  const [active, setActive] = useState<string>(sectionIds[0] ?? '');

  useEffect(() => {
    if (sectionIds.length === 0) return;
    if (typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort(
            (a, b) =>
              a.target.getBoundingClientRect().top -
              b.target.getBoundingClientRect().top,
          );
        if (visible.length > 0) {
          setActive(visible[0].target.id);
        }
      },
      { rootMargin, threshold: 0 },
    );

    for (const id of sectionIds) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }

    return () => observer.disconnect();
    // sectionIds is intentionally a dependency: re-observe if the section set
    // changes (e.g. tabs added in a future phase).
  }, [sectionIds, rootMargin]);

  return active;
}
