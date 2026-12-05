"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

/**
 * First-visit tour of the home page. Everything except the element being explained is dimmed.
 * Targets are marked with data-tour="..." in the markup; a step whose target is missing or hidden
 * (for example a menu item hidden on phones) is skipped. Seen once, then only via TourReplayButton.
 */

interface Step { target?: string; title: string; body: string }

const STEPS: Step[] = [
  { title: "Lecta에 오신 걸 환영해요", body: "좋아하는 작품을 고르고 왜 좋았는지 한 줄을 남기면, 그것들이 하나의 방(큐레이션)이 돼요. 주요 기능을 짧게 알려 드릴게요." },
  { target: "nav-discover", title: "Browse work", body: "영화, 시리즈, 책, 앨범을 매체와 분위기로 찾아봐요. 마음에 드는 작품은 담아 두었다가 큐레이션에 쓸 수 있어요." },
  { target: "nav-curations", title: "Curation", body: "다른 사람들이 만든 큐레이션을 구경해요. 마음에 드는 방에 들어가 작품과 이유를 읽을 수 있어요." },
  { target: "nav-me", title: "My rooms", body: "내가 만든 큐레이션과 좋아요, 책장이 모이는 곳이에요." },
  { target: "auth", title: "로그인", body: "카카오 계정으로 로그인하면 만든 큐레이션과 좋아요가 내 계정에 저장돼요. 처음이면 자동으로 가입돼요." },
  { target: "home-actions", title: "바로 시작하기", body: "작품을 둘러보거나, 바로 큐레이션을 만들어 볼 수 있어요." },
  { target: "home-pick", title: "오늘의 추천 큐레이션", body: "지금 추천하는 방이에요. 'Enter the room'을 누르면 방 안으로 들어가요." },
  { target: "home-moods", title: "분위기로 찾기", body: "그리움, 고독 같은 분위기 단어를 누르면 그 정서를 가진 작품만 모아서 보여줘요." },
  { target: "tour-replay", title: "다시 보고 싶다면", body: "사용법은 언제든 맨 아래 '사용법 다시 보기'에서 다시 볼 수 있어요." },
];

const STORAGE_KEY = "lecta.tour.home.v1";
const START_EVENT = "lecta:tour-start";
const PAD = 8;
const GAP = 14;

function seen(): boolean {
  try { return window.localStorage.getItem(STORAGE_KEY) === "done"; } catch { return false; }
}
function markSeen() {
  try { window.localStorage.setItem(STORAGE_KEY, "done"); } catch { /* private window: show again next time */ }
}

function findTarget(name: string | undefined): HTMLElement | null {
  if (!name) return null;
  const el = document.querySelector<HTMLElement>(`[data-tour="${name}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
}

/** Indexes of the steps that can be shown on this screen right now. */
function availableSteps(): number[] {
  return STEPS.map((s, i) => (!s.target || findTarget(s.target) ? i : -1)).filter((i) => i >= 0);
}

type Rect = { top: number; left: number; width: number; height: number };
const sameRect = (a: Rect | null, b: Rect | null) =>
  a === b || (!!a && !!b && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height);

const MOVE_MS = 450; // spotlight glide between steps
const CLOSE_MS = 220; // fade-out when the tour ends
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const lerp = (a: Rect, b: Rect, t: number): Rect => ({
  top: a.top + (b.top - a.top) * t,
  left: a.left + (b.left - a.left) * t,
  width: a.width + (b.width - a.width) * t,
  height: a.height + (b.height - a.height) * t,
});
/** A step without a target: the spotlight shrinks to a point in the middle, so the whole screen is dimmed. */
const centrePoint = (): Rect => ({ top: window.innerHeight / 2, left: window.innerWidth / 2, width: 0, height: 0 });
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Where the target is right now, padded and kept inside the screen; null when the step has no target. */
function targetRect(name: string | undefined): Rect | null {
  const r = findTarget(name)?.getBoundingClientRect();
  if (!r) return null;
  const left = Math.max(4, r.left - PAD), right = Math.min(window.innerWidth - 4, r.right + PAD);
  return { top: r.top - PAD, left, width: right - left, height: r.height + PAD * 2 };
}

export function Tutorial() {
  const path = usePathname();
  const router = useRouter();
  const [order, setOrder] = useState<number[] | null>(null); // null = closed
  const [pos, setPos] = useState(0);
  const [closing, setClosing] = useState(false);
  const [spot, setSpot] = useState<Rect | null>(null); // drawn spotlight, mid-glide between steps
  const [target, setTarget] = useState<Rect | null>(null); // where the current target really is
  const [card, setCard] = useState<{ top: number; left: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const drawn = useRef<Rect | null>(null);

  const open = order !== null;
  const step = open ? STEPS[order[pos]] : null;

  const start = useCallback(() => {
    returnFocus.current = document.activeElement as HTMLElement | null;
    drawn.current = null;
    setClosing(false);
    setOrder(availableSteps());
    setPos(0);
  }, []);

  const close = useCallback(() => {
    markSeen();
    setClosing(true);
    window.setTimeout(() => {
      setOrder(null);
      setClosing(false);
      setSpot(null);
      setTarget(null);
      setCard(null);
      returnFocus.current?.focus?.();
    }, reducedMotion() ? 0 : CLOSE_MS);
  }, []);

  // First visit to the home page, or arriving from "사용법 다시 보기" on another page (/?tour=1).
  useEffect(() => {
    if (path !== "/") return;
    const asked = new URLSearchParams(window.location.search).get("tour") === "1";
    if (asked) router.replace("/", { scroll: false });
    if (!asked && seen()) return;
    const t = window.setTimeout(start, asked ? 300 : 700); // let images and the carousel settle first
    return () => window.clearTimeout(t);
  }, [path, router, start]);

  useEffect(() => {
    const onStart = () => start();
    window.addEventListener(START_EVENT, onStart);
    return () => window.removeEventListener(START_EVENT, onStart);
  }, [start]);

  // Bring the target into view when the step changes.
  useEffect(() => {
    if (!step?.target) return;
    const el = findTarget(step.target);
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top < 80 || r.bottom > window.innerHeight - 40) {
      el.scrollIntoView({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
    }
  }, [step]);

  // Each frame: glide the spotlight from where it was toward the new target, then follow the target
  // exactly while the page scrolls, resizes or lays out.
  useEffect(() => {
    if (!open) return;
    const from = drawn.current ?? centrePoint();
    const began = performance.now();
    const glide = !reducedMotion();
    let frame = 0;
    const tick = (now: number) => {
      const live = targetRect(step?.target);
      const end = live ?? centrePoint();
      const t = glide ? Math.min(1, (now - began) / MOVE_MS) : 1;
      const shown = t < 1 ? lerp(from, end, easeOut(t)) : end;
      drawn.current = shown;
      setSpot((prev) => (sameRect(prev, shown) ? prev : shown));
      setTarget((prev) => (sameRect(prev, live) ? prev : live));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [open, step]);

  // Place the card next to where the target ends up (not the gliding spotlight), so it does not chase it:
  // below the target, above it when there is no room, or centred when there is no target.
  useLayoutEffect(() => {
    const c = cardRef.current;
    if (!c || !open) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    const w = c.offsetWidth, h = c.offsetHeight;
    let top: number, left: number;
    if (!target) {
      top = (vh - h) / 2;
      left = (vw - w) / 2;
    } else {
      top = target.top + target.height + GAP;
      if (top + h > vh - 12) top = target.top - GAP - h;
      if (top < 12) top = Math.min(vh - h - 12, Math.max(12, target.top + target.height + GAP));
      left = target.left + target.width / 2 - w / 2;
    }
    left = Math.min(Math.max(12, left), vw - w - 12);
    setCard((prev) => (prev && prev.top === top && prev.left === left ? prev : { top, left }));
  }, [target, open, pos]);

  // Focus the card on each step, so keyboard and screen-reader users follow along.
  // Waits until the card is placed: a card still hidden for measuring cannot take focus.
  const placed = card !== null;
  useEffect(() => { if (open && placed) cardRef.current?.focus({ preventScroll: true }); }, [open, pos, placed]);

  const last = open && pos === order.length - 1;
  const next = useCallback(() => (last ? close() : setPos((p) => p + 1)), [last, close]);
  const prev = useCallback(() => setPos((p) => Math.max(0, p - 1)), []);

  useEffect(() => {
    if (!open || closing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); next(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closing, next, prev, close]);

  if (!open || !step) return null;

  return (
    <div className="tour" data-closing={closing ? "true" : undefined}>
      {/* catches clicks so the dimmed page cannot be used mid-tour */}
      <div className="tour-blocker" aria-hidden onClick={(e) => e.stopPropagation()} />
      {spot && <div className="tour-spot" aria-hidden style={{ top: spot.top, left: spot.left, width: spot.width, height: spot.height }} />}
      <div
        key={pos /* remount so each step fades in at its new place */}
        ref={cardRef}
        className="tour-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        tabIndex={-1}
        style={card ? { top: card.top, left: card.left } : { visibility: "hidden" }}
      >
        <p className="tour-count caption">{pos + 1} / {order.length}</p>
        <h2 id="tour-title" className="tour-title">{step.title}</h2>
        <p id="tour-body" className="tour-body">{step.body}</p>
        <div className="tour-actions">
          {!last ? <button type="button" className="text-btn tour-skip" onClick={close}>건너뛰기</button> : <span />}
          <div className="tour-nav">
            {pos > 0 && <button type="button" className="btn-ghost" onClick={prev}>이전</button>}
            <button type="button" className="btn btn-sm" onClick={next}>{last ? "시작하기" : "다음"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** "사용법 다시 보기": restarts the tour here on the home page, or goes home and starts it there. */
export function TourReplayButton() {
  const path = usePathname();
  const router = useRouter();
  return (
    <button
      type="button"
      className="text-btn"
      data-tour="tour-replay"
      onClick={() => (path === "/" ? window.dispatchEvent(new Event(START_EVENT)) : router.push("/?tour=1"))}
    >
      사용법 다시 보기
    </button>
  );
}
