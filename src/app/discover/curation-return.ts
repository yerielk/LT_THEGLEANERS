"use client";
import type { MouseEvent } from "react";

// Where the reader was on /curations when they opened a curation or a work, so coming back lands on the same card.
const RETURN_KEY = "lecta.curations.return-scroll.v1";
const MAX_AGE_MS = 15 * 60_000;

export type CurationReturn = { href: string; top: number; at: number; curationId?: string; nth?: number; offset?: number };

const here = () => `${location.pathname}${location.search}`;

/** onClickCapture on a list root: remember the card whose link was followed. */
export function rememberCurationReturn(event: MouseEvent<HTMLElement>) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
  const target = event.target as Element;
  if (!target.closest?.("a[href]")) return;
  const card = target.closest<HTMLElement>("[data-curation-id]");
  const curationId = card?.dataset.curationId;
  // the same curation can sit in more than one row, so keep which copy it was
  const nth = card && curationId ? [...event.currentTarget.querySelectorAll(`[data-curation-id="${CSS.escape(curationId)}"]`)].indexOf(card) : undefined;
  const saved: CurationReturn = { href: here(), top: window.scrollY, at: Date.now(), curationId, nth, offset: card?.getBoundingClientRect().top };
  try { sessionStorage.setItem(RETURN_KEY, JSON.stringify(saved)); } catch { /* browser storage may be unavailable */ }
}

export function readCurationReturn(): CurationReturn | null {
  try {
    const raw = sessionStorage.getItem(RETURN_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<CurationReturn>;
    if (saved.href !== here() || typeof saved.top !== "number" || Date.now() - (saved.at ?? 0) > MAX_AGE_MS) {
      sessionStorage.removeItem(RETURN_KEY);
      return null;
    }
    return saved as CurationReturn;
  } catch { return null; }
}

/** Put the opened card back where it sat in the viewport; fall back to the raw offset. */
export function restoreCurationReturn(root: HTMLElement | null, saved: CurationReturn) {
  const cards = root && saved.curationId ? root.querySelectorAll<HTMLElement>(`[data-curation-id="${CSS.escape(saved.curationId)}"]`) : null;
  const card = cards?.[saved.nth ?? 0] ?? cards?.[0];
  if (card && typeof saved.offset === "number") window.scrollTo(0, window.scrollY + card.getBoundingClientRect().top - saved.offset);
  else window.scrollTo(0, saved.top);
  try { sessionStorage.removeItem(RETURN_KEY); } catch { /* ignore */ }
}

export function readCache<T>(key: string): T | null {
  try { return JSON.parse(sessionStorage.getItem(key) ?? "null") as T | null; } catch { return null; }
}

export function writeCache(key: string, value: unknown) {
  try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* browser storage may be unavailable or full */ }
}
