"use client";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { placeBox, spotlight, type Rect, type Size } from "@/lib/tour/placement";
import { hasSeenTour, markTourSeen, resetTours, wasJustMade, withoutTourReset } from "@/lib/tour/seen";
import type { TourStep } from "@/lib/tour/steps";

const DEFAULT_WAIT_MS = 600;
const TRANSITION_LIMIT_MS = 3000; // never hold the tour back longer than this
const HOLE_RADIUS = 10;
const BOX_ROOM = 260; // height the explanation needs above or below its target
const BOX_SIDE = 380; // width it needs beside it
const HEADER_AIR = 16; // a target may sit this much closer to the header than where it is scrolled to
const GLIDE_END_MS = 120; // the page has stood still this long: the scroll is over
const MAX_GLIDES = 3; // a page still loading may move the target away again

type Frame = { target: Rect; view: Size };

/** True while the page glides in from another one. Browsers without the selector are treated as settled. */
function pageTransitioning(): boolean {
  try { return document.documentElement.matches(":active-view-transition"); } catch { return false; }
}

/** How a tour ended. "seen": it did not open, because this user has had it before. */
export type TourEnd = "done" | "skipped" | "seen";

/** Every element in this document that carries this `data-tour` value and is not hidden. */
function findTargets(name: string, doc: Document | null | undefined): HTMLElement[] {
  return [...(doc?.querySelectorAll<HTMLElement>(`[data-tour="${CSS.escape(name)}"]`) ?? [])].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}

/** The smallest rectangle around all of them, or just the first one where the group would leave no room for the box. */
function around(els: HTMLElement[], viewHeight: number): DOMRect {
  const all = els.map((el) => el.getBoundingClientRect());
  const left = Math.min(...all.map((r) => r.left)), top = Math.min(...all.map((r) => r.top));
  const right = Math.max(...all.map((r) => r.right)), bottom = Math.max(...all.map((r) => r.bottom));
  return bottom - top + BOX_ROOM > viewHeight ? all[0] : new DOMRect(left, top, right - left, bottom - top);
}

/** True when the target can be explained where it is: all of it in view, with room for the box on some side. */
function readable(r: DOMRect, view: Size, highest: number): boolean {
  if (r.top < highest || r.bottom > view.height) return false;
  return Math.max(r.top, view.height - r.bottom) >= BOX_ROOM || Math.max(r.left, view.width - r.right) >= BOX_SIDE;
}

/** The hole as a path with rounded corners, so the dimmed layer and the frame share one outline. */
function holePath({ left, top, width, height }: Rect) {
  const r = Math.min(HOLE_RADIUS, width / 2, height / 2);
  const w = width - 2 * r, h = height - 2 * r;
  return `M${left + r} ${top}h${w}a${r} ${r} 0 0 1 ${r} ${r}v${h}a${r} ${r} 0 0 1 ${-r} ${r}h${-w}a${r} ${r} 0 0 1 ${-r} ${-r}v${-h}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
}

const sameFrame = (a: Frame | null, b: Frame) => !!a && a.view.width === b.view.width && a.view.height === b.view.height
  && a.target.left === b.target.left && a.target.top === b.target.top && a.target.width === b.target.width && a.target.height === b.target.height;

/**
 * A first-visit walkthrough: dims the page, lights one `data-tour` target at a time and explains it.
 * Shown once per user and tour. Opening any page that has a tour with `?tour=reset` makes every tour show once more.
 * With `frame`, the targets are looked up inside that same-origin iframe, and `onStep` is told which target comes next
 * (null once the tour is over) so the frame can bring it on screen.
 * With `justMade`, it opens only right after that curation was finished in the editor.
 * While a step is on, its target carries `data-tour-active`, so CSS can show the target's hover look.
 */
export function SpotlightTour({ tourId, userId, steps, frame: iframe, justMade, onStep, onEnd }: {
  tourId: string; userId: string; steps: TourStep[];
  frame?: RefObject<HTMLIFrameElement | null>; justMade?: string; onStep?: (target: string | null) => void; onEnd?: (how: TourEnd) => void;
}) {
  const [index, setIndex] = useState<number | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [touch, setTouch] = useState(false);
  const [place, setPlace] = useState<ReturnType<typeof placeBox> | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const scrollBefore = useRef<number | null>(null);
  const ending = useRef<TourEnd>("done");
  const wasOpen = useRef(false);
  const handlers = useRef({ onStep, onEnd });
  useLayoutEffect(() => { handlers.current = { onStep, onEnd }; });
  const textId = useId();
  const step = index === null ? undefined : steps[index];
  const shown = frame !== null;
  const open = step !== undefined;

  const close = useCallback((how: TourEnd) => { ending.current = how; setIndex(null); setFrame(null); }, []);
  const next = useCallback(() => {
    setFrame(null);
    setIndex((i) => (i === null || i + 1 >= steps.length ? null : i + 1));
  }, [steps.length]);

  useEffect(() => {
    const cleaned = withoutTourReset(window.location.href);
    if (cleaned) {
      resetTours(userId);
      // drop the parameter, so a refresh behaves like a normal second visit
      window.history.replaceState(window.history.state, "", cleaned);
    }
    setTouch(!window.matchMedia("(hover: hover) and (pointer: fine)").matches);
    if (hasSeenTour(tourId, userId)) { handlers.current.onEnd?.("seen"); return; }
    if (justMade && !wasJustMade(justMade)) return;
    // A page transition paints named elements (covers, the header) above everything, the dimmed layer included,
    // so the tour opens once it is over.
    const began = performance.now();
    let raf = 0;
    const start = () => {
      if (pageTransitioning() && performance.now() - began < TRANSITION_LIMIT_MS) raf = requestAnimationFrame(start);
      else setIndex(0);
    };
    start();
    return () => cancelAnimationFrame(raf);
  }, [tourId, userId, justMade]);

  // Follow the target on every frame: images, late sections and resizes all move it.
  useLayoutEffect(() => {
    if (!step) return;
    handlers.current.onStep?.(step.target);
    const find = (name: string) => findTargets(name, iframe ? iframe.current?.contentDocument : document);
    let raf = 0;
    let active: HTMLElement[] = [];
    const release = () => active.forEach((el) => el.removeAttribute("data-tour-active"));
    const began = performance.now();
    let missingSince = began;
    let held = !!step.after;
    let glides = 0;
    let glide: { y: number; since: number } | null = null;
    const tick = () => {
      if (held) {
        held = !find(step.after!).length && performance.now() - began < (step.waitMs ?? DEFAULT_WAIT_MS);
        if (held) { raf = requestAnimationFrame(tick); return; }
        missingSince = performance.now();
      }
      const els = find(step.target);
      if (els.length !== active.length || els.some((el, i) => el !== active[i])) {
        release();
        els.forEach((el) => el.setAttribute("data-tour-active", ""));
        active = els;
        if (!els.length) { missingSince = performance.now(); setFrame(null); }
      }
      if (!els.length) {
        if (performance.now() - missingSince > (step.waitMs ?? DEFAULT_WAIT_MS)) { next(); return; }
      } else {
        const view = { width: document.documentElement.clientWidth, height: window.innerHeight };
        let r = around(els, view.height);
        if (iframe?.current) {
          const at = iframe.current.getBoundingClientRect();
          r = new DOMRect(r.left + at.left, r.top + at.top, r.width, r.height);
        }
        // a target narrower than a third of the screen leaves room beside it
        const top = step.middle && r.width < view.width / 3 ? Math.max(step.top ?? 0, (view.height - r.height) / 2) : step.top;
        const want = top ?? (r.top < 0 || r.bottom > view.height ? Math.max(0, (view.height - r.height) / 2) : r.top);
        if (glide) {
          // the explanation waits until the page has come to rest
          if (window.scrollY !== glide.y) glide = { y: window.scrollY, since: performance.now() };
          if (performance.now() - glide.since < GLIDE_END_MS) { raf = requestAnimationFrame(tick); return; }
          glide = null;
        }
        if (!iframe && glides < MAX_GLIDES && Math.abs(r.top - want) > 1 && !readable(r, view, step.top === undefined ? 0 : step.top - HEADER_AIR)) {
          glides++;
          scrollBefore.current ??= window.scrollY;
          const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          window.scrollBy({ top: r.top - want, behavior: calm ? "instant" : "smooth" });
          glide = { y: window.scrollY, since: performance.now() };
          setFrame(null);
          raf = requestAnimationFrame(tick);
          return;
        }
        const now: Frame = { target: { left: r.left, top: r.top, width: r.width, height: r.height }, view };
        setFrame((old) => (sameFrame(old, now) ? old : now));
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => { cancelAnimationFrame(raf); release(); };
  }, [step, next, iframe]);

  useLayoutEffect(() => {
    if (!frame || !box.current) { setPlace(null); return; }
    const size = { width: box.current.offsetWidth, height: box.current.offsetHeight };
    setPlace(placeBox(spotlight(frame.target, frame.view), size, frame.view, step?.stretch));
  }, [frame, step]);

  useEffect(() => {
    if (!shown) return;
    markTourSeen(tourId, userId);
    nextButton.current?.focus({ preventScroll: true });
  }, [shown, index, tourId, userId]);

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    // give focus back only to keyboard users: after a click it would draw a focus ring around what was clicked
    const byKeyboard = !!before?.matches(":focus-visible");
    const overlay = root.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const buttons = [...(box.current?.querySelectorAll("button") ?? [])];
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close("skipped"); }
      else if (e.key === "Enter") {
        // a focused button handles its own Enter; a held key must not run through every step
        if (at >= 0 && !e.repeat) return;
        e.preventDefault();
        if (!e.repeat && buttons.length) next();
      } else if (e.key === "Tab") {
        e.preventDefault();
        if (buttons.length) buttons[(at + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
      }
    };
    // the page behind stays put; overflow: hidden would shift it by the scrollbar's width
    const hold = (e: Event) => e.preventDefault();
    document.addEventListener("keydown", onKey, true);
    overlay?.addEventListener("wheel", hold, { passive: false });
    overlay?.addEventListener("touchmove", hold, { passive: false });
    return () => {
      document.removeEventListener("keydown", onKey, true);
      overlay?.removeEventListener("wheel", hold);
      overlay?.removeEventListener("touchmove", hold);
      if (byKeyboard) before?.focus({ preventScroll: true });
    };
  }, [open, close, next]);

  // Once the tour ends, put the page back where it was. Leaving for another page unmounts this and skips it.
  useEffect(() => {
    if (open || scrollBefore.current === null) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: scrollBefore.current, behavior: calm ? "instant" : "smooth" });
    scrollBefore.current = null;
  }, [open]);

  useEffect(() => {
    if (open) { wasOpen.current = true; ending.current = "done"; return; }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    handlers.current.onStep?.(null);
    handlers.current.onEnd?.(ending.current);
  }, [open]);

  if (!step || index === null) return null;
  const hole = frame && spotlight(frame.target, frame.view);
  const line = place?.line;
  const onHole = (x: number, y: number) => !!hole && x >= hole.left && x <= hole.left + hole.width && y >= hole.top && y <= hole.top + hole.height;
  return createPortal(
    // a double click on the backdrop counts once
    <div ref={root} className="tour" onClick={(e) => {
      if (!shown || e.detail > 1) return;
      const lit = step.press && onHole(e.clientX, e.clientY) ? document.querySelector<HTMLElement>("[data-tour-active]") : null;
      if (lit) { close("done"); lit.click(); } else next();
    }}>
      <svg className="tour-layer" aria-hidden>
        <path className="tour-dim" fillRule="evenodd" d={`M0 0H9999V9999H0Z${hole ? holePath(hole) : ""}`} />
        {hole && <path className="tour-line" d={holePath(hole)} />}
        {line && <polyline className="tour-line" points={line.join(" ")} />}
      </svg>
      {frame && (
        <div ref={box} className="tour-box" data-over={(place && !line) || undefined} role="dialog" aria-modal="true" aria-label="화면 안내" aria-describedby={textId} style={{ left: place?.left ?? 0, top: place?.top ?? 0 }}>
          <p id={textId} aria-live="polite">{(touch && step.touchText) || step.text}</p>
          <div className="tour-actions">
            <button type="button" className="text-btn" onClick={(e) => { e.stopPropagation(); close("skipped"); }}>건너뛰기</button>
            <button ref={nextButton} type="button" className="btn btn-sm btn-light" onClick={(e) => { e.stopPropagation(); next(); }}>{index + 1 === steps.length ? "완료" : "다음"}</button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
