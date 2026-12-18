"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { MEDIUM_LABEL, type CoverWork } from "./WorkCover";

type ReceiptWork = Pick<CoverWork, "title" | "originalTitle" | "creator" | "medium" | "releaseYear">;

/** Rows a 1:1 card can hold under a two-line title. The rest fold into "and N more". */
const VISIBLE = 5;

/* Code 39: each character is nine elements (bar, space, bar, ...), three of them wide. */
const CODE39: Record<string, string> = {
  "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn", "4": "nnnwwnnnw", "5": "wnnwwnnnn",
  "6": "nnwwwnnnn", "7": "nnnwnnwnw", "8": "wnnwnnwnn", "9": "nnwwnnwnn", A: "wnnnnwnnw", C: "wnwnnwnnn",
  E: "wnnnwwnnn", L: "nnnnwwnnw", T: "nnnnwnwwn", "*": "nwnnwnwnn",
};

/** Bars for `*LECTA0042*`, as [x, width] pairs in narrow-bar units. */
function code39(text: string) {
  const bars: [number, number][] = [];
  let x = 0;
  for (const ch of `*${text}*`) {
    const pattern = CODE39[ch];
    if (!pattern) continue;
    [...pattern].forEach((el, i) => {
      const w = el === "w" ? 2.6 : 1;
      if (i % 2 === 0) bars.push([x, w]);
      x += w;
    });
    x += 1;
  }
  return { bars, width: x - 1 };
}

function Barcode({ code }: { code: string }) {
  const { bars, width } = code39(code);
  return <span className="cr-barcode">
    <svg viewBox={`0 0 ${width.toFixed(1)} 24`} preserveAspectRatio="none" aria-hidden focusable="false">
      {bars.map(([x, w]) => <rect key={x} x={x.toFixed(1)} y="0" width={w} height="24" />)}
    </svg>
    <span className="cr-code">{code.replace(/^LECTA/, "LECTA ")}</span>
  </span>;
}

const hasHangul = (s: string) => /[ㄱ-힣]/.test(s);

/**
 * The receipt a 1:1 curation card shows on hover: it feeds down from the card's top edge over the blurred cover and
 * lists the works, one row each. The wheel or the arrows move the highlighted row; the row shows its year and maker.
 * The arrows are decorative for pointer users: keyboard and screen reader users get the whole curation on its page.
 */
export function CoverReceipt({ number, title, curator, works }: {
  number: number; title: string; curator?: string | null; works: ReceiptWork[];
}) {
  const [current, setCurrent] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);
  const at = useRef(0);
  at.current = current;
  const total = works.length;
  // The wheel moves the highlighted row and only scrolls the page once the list is at either end.
  // A native listener, because React's wheel handler is passive and cannot stop the page scrolling.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const step = e.deltaY > 0 ? 1 : e.deltaY < 0 ? -1 : 0;
      const next = Math.max(0, Math.min(total - 1, at.current + step));
      if (next === at.current) return;
      e.preventDefault();
      at.current = next;
      setCurrent(next);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [total]);
  if (!total) return null;
  const start = Math.max(0, Math.min(current - 2, total - VISIBLE));
  const shown = works.slice(start, start + VISIBLE);
  const more = total - (start + shown.length);
  const move = (step: number) => setCurrent((c) => Math.max(0, Math.min(total - 1, c + step)));
  const onArrow = (step: number) => (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); move(step); };

  return <span className="cover-receipt" aria-hidden ref={ref}>
    <span className="cr-paper">
      <span className="cr-label">Receipt</span>
      <span className={`cr-title${hasHangul(title) ? " hk" : ""}`}>{title}</span>
      <span className="cr-list">
        {shown.map((w, i) => {
          const index = start + i;
          const on = index === current;
          const name = w.originalTitle && !hasHangul(w.originalTitle) ? w.originalTitle : w.title;
          const detail = [w.releaseYear, w.creator].filter(Boolean).join(", ");
          return <span key={index} className={`cr-row${on ? " is-on" : ""}`} onMouseEnter={() => setCurrent(index)}>
            <span className="cr-no">{index + 1}</span>
            <span className={`cr-name${hasHangul(name) ? " hk" : ""}`}>{name}</span>
            <span className="cr-medium">{MEDIUM_LABEL[w.medium]}</span>
            {on && detail && <span className="cr-detail">{detail}</span>}
          </span>;
        })}
        {more > 0 && <span className="cr-more">and {more} more</span>}
      </span>
      <span className="cr-pager">
        <span className="cr-arrow" onClick={onArrow(-1)} data-off={current === 0 || undefined}>‹</span>
        <span className="cr-pos">{current + 1} of {total}</span>
        <span className="cr-arrow" onClick={onArrow(1)} data-off={current === total - 1 || undefined}>›</span>
      </span>
      <Barcode code={`LECTA${String(number).padStart(4, "0")}`} />
      {curator && <span className="cr-curator">Curated by <b className={hasHangul(curator) ? "hk" : undefined}>{curator}</b></span>}
    </span>
  </span>;
}
