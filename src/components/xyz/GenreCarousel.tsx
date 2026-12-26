"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Ic from "./Ic";

/**
 * A row of round genre icons that scrolls sideways.
 * Phones swipe it; on a computer two round buttons move it one screen at a time
 * (they only show when there is more to see in that direction).
 */
export default function GenreCarousel({ label, children }: { label: string; children: React.ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });

  const update = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const start = el.scrollLeft <= 4;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
    setEdge((e) => (e.start === start && e.end === end ? e : { start, end }));
  }, []);

  useEffect(() => {
    const el = row.current;
    if (!el) return;
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [update]);

  const move = (dir: 1 | -1) => {
    const el = row.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: reduce ? "auto" : "smooth" });
  };

  return (
    <div className="xgc">
      <div className="xgn" ref={row} role="list" aria-label={label}>
        {children}
      </div>
      <button type="button" className="xgc-btn xgc-prev" onClick={() => move(-1)} aria-label="Previous genres" hidden={edge.start}>
        <Ic n="back" size={20} />
      </button>
      <button type="button" className="xgc-btn xgc-next" onClick={() => move(1)} aria-label="More genres" hidden={edge.end}>
        <Ic n="chevron" size={20} />
      </button>
    </div>
  );
}
