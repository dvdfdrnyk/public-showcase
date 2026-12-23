'use client';

import { useRef, useState, useEffect } from 'react';

export interface ScrollTag {
  slug: string;
  label: string;
  bright?: boolean;
}

interface TagScrollerProps {
  tags: ScrollTag[];
  bgColor?: string;
  /** Applied to the shields on parent element hover via a CSS variable. */
  hoverBgColor?: string;
  className?: string;
}

export default function TagScroller({ tags, bgColor = '#121212', hoverBgColor, className }: Readonly<TagScrollerProps>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragStartX = useRef(0);
  const dragScrollLeft = useRef(0);

  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollRight(el.scrollWidth > el.clientWidth);
  }, [tags]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 0);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 1);
  }

  function handleMouseDown(e: React.MouseEvent<HTMLDivElement>) {
    const el = scrollRef.current;
    if (!el) return;
    dragStartX.current = e.clientX;
    dragScrollLeft.current = el.scrollLeft;

    function onMouseMove(ev: MouseEvent) {
      if (!scrollRef.current) return;
      scrollRef.current.scrollLeft = dragScrollLeft.current - (ev.clientX - dragStartX.current);
    }

    function onMouseUp() {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    }

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }

  if (tags.length === 0) return null;

  return (
    <div className={`relative${className ? ` ${className}` : ''}`}>
      {canScrollLeft && (
        <div className="absolute left-0 top-0 bottom-0 w-8 pointer-events-none z-10">
          <div
            className={`absolute inset-0 transition-opacity${hoverBgColor ? ' group-hover:opacity-0' : ''}`}
            style={{ background: `linear-gradient(to right, ${bgColor}, transparent)` }}
          />
          {hoverBgColor && (
            <div className="absolute inset-0 opacity-0 transition-opacity group-hover:opacity-100" style={{ background: `linear-gradient(to right, ${hoverBgColor}, transparent)` }} />
          )}
        </div>
      )}
      {canScrollRight && (
        <div className="absolute right-0 top-0 bottom-0 w-8 pointer-events-none z-10">
          <div
            className={`absolute inset-0 transition-opacity${hoverBgColor ? ' group-hover:opacity-0' : ''}`}
            style={{ background: `linear-gradient(to left, ${bgColor}, transparent)` }}
          />
          {hoverBgColor && (
            <div className="absolute inset-0 opacity-0 transition-opacity group-hover:opacity-100" style={{ background: `linear-gradient(to left, ${hoverBgColor}, transparent)` }} />
          )}
        </div>
      )}
      <div
        ref={scrollRef}
        className="overflow-x-auto [&::-webkit-scrollbar]:h-[2px] select-none cursor-grab active:cursor-grabbing flex items-center"
        onScroll={handleScroll}
        onMouseDown={handleMouseDown}
      >
        <div className="flex items-center gap-1.5 min-w-max">
          {tags.map((tag) => (
            <span
              key={tag.slug}
              className={`text-xs btn-trim btn-pad-0.5 tracking-widest whitespace-nowrap border ${
                tag.bright
                  ? 'border-[#EFECE7]/40 text-[#EFECE7] uppercase'
                  : 'border-[rgba(222,222,222,0.25)] text-[#A39C8F]'
              }`}
            >
              {tag.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
