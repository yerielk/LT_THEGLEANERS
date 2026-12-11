"use client";
import { useEffect, useRef } from "react";
import type { CurationCard } from "@/lib/curation/document";

/** Bump with public/curation/shared/lecta-card.js so browsers fetch the new drawing code. */
const CARD_JS = "/curation/shared/lecta-card.js?v=2026121201";

type Mounted = { update(o: unknown): void; destroy(): void };
type LectaCardApi = { mount(el: HTMLElement, o: unknown): Mounted; colours(tone: string, hue: number): { bg: string } ; defaults(n: number, c: unknown, t: string): { tone: string; hue: number } };
declare global { interface Window { LectaCard?: LectaCardApi } }

let loading: Promise<LectaCardApi> | null = null;
function loadCard(): Promise<LectaCardApi> {
  if (window.LectaCard) return Promise.resolve(window.LectaCard);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = CARD_JS;
    s.async = true;
    s.onload = () => (window.LectaCard ? resolve(window.LectaCard) : reject(new Error("card script did not load")));
    s.onerror = () => { loading = null; reject(new Error("card script did not load")); };
    document.head.appendChild(s);
  });
  return loading;
}

/** Background of the card before the script draws it, so the grid does not flash white. Mirrors LectaCard.colours. */
const FIRST_BG: Record<string, string[]> = {
  calm: ["#ECEAE5", "#E8ECE8", "#EDE8E5", "#E7EAEE"],
  mid: ["#F5F0E8", "#F3F1E7", "#F4EFF0", "#EEF2F3"],
  bold: ["#2E3A8A", "#1F4A3D", "#8C2B2B", "#222222"],
};

export type PosterWork = { title: string; medium?: string | null };

/** A curation's poster card (list, rebus or specimen), drawn by lecta-card.js and scaled to the box it sits in. */
export function PosterCard({ number, title, subtitle, works, card, className = "", label }: {
  number: number; title: string; subtitle?: string | null; works: PosterWork[]; card?: CurationCard | null; className?: string; label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const mounted = useRef<Mounted | null>(null);
  const opts = JSON.stringify({ number, title, subtitle: subtitle || "", works: works.map((w) => ({ title: w.title, medium: w.medium || "" })), card: card ?? null });

  useEffect(() => {
    let live = true;
    loadCard().then((api) => {
      if (!live || !ref.current) return;
      const o = JSON.parse(opts);
      if (mounted.current) mounted.current.update(o);
      else mounted.current = api.mount(ref.current, o);
    }).catch(() => { /* the plain fallback below stays */ });
    return () => { live = false; };
  }, [opts]);
  useEffect(() => () => { mounted.current?.destroy(); mounted.current = null; }, []);

  const n = Math.max(0, number | 0);
  const tone = card?.tone ?? ["mid", "calm", "bold"][Math.floor(n / 3) % 3];
  const hue = card?.hue ?? n % 4;
  const portrait = card?.ratio === "portrait";
  return (
    <div ref={ref} className={`poster-card ${className}`} role="img" aria-label={label ?? title}
      style={{ aspectRatio: portrait ? "640 / 853" : "1", background: FIRST_BG[tone]?.[hue] ?? FIRST_BG.mid[0] }} />
  );
}
