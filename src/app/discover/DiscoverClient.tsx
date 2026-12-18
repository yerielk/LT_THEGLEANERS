"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Search, X } from "lucide-react";
import type { WorkView } from "@/lib/services/works";
import { MEDIUM_PLURAL } from "@/components/WorkCover";
import { useRecommendationSelection } from "@/lib/recommendation/selection";
import { MEDIA, type Medium as WorkMedium } from "@/lib/media";
import { ExternalResults } from "./ExternalResults";
import { DiscoverWorkCard } from "@/components/DiscoverWorkCard";

const ORDER = ["FILM", "SERIES", "BOOK", "ALBUM", "TRACK", "PERFORMANCE", "EXHIBITION"];
const DISCOVER_SCROLL_KEY = "lecta.discover.return-scroll.v1";
// the last list this tab showed, so coming back from a work paints it at once instead of refetching from the top
const DISCOVER_LIST_KEY = "lecta.discover.list.v1";
import { CurationRecommendations } from "./CurationRecommendations";
import { CurationDiscovery } from "./CurationDiscovery";
import { CurationSearchResults } from "./CurationSearchResults";

type Filter = "CURATION" | WorkMedium;
type TagGroup = { key: string; ko: string; tags: { key: string; ko: string }[] };
// tracks sit next to albums so music reads as one group
const TAB_ORDER: WorkMedium[] = [...MEDIA].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));

/** Re-hang the grid inside a view transition so works glide to their new places. */
function rehang(update: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (doc.startViewTransition && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) doc.startViewTransition(() => flushSync(update));
  else update();
}

type Reaction = { liked: boolean; saved: boolean; likes: number; canReact: boolean };
type ReturnScroll = { href: string; top: number; at: number; workId?: string; offset?: number };
type ListSnapshot = { href: string; works: WorkView[]; total: number; reactions: Record<string, Reaction> };

function readReturnScroll(): ReturnScroll | null {
  try {
    const raw = sessionStorage.getItem(DISCOVER_SCROLL_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<ReturnScroll>;
    if (saved.href !== `${location.pathname}${location.search}` || typeof saved.top !== "number" || Date.now() - (saved.at ?? 0) > 15 * 60_000) {
      sessionStorage.removeItem(DISCOVER_SCROLL_KEY);
      return null;
    }
    return saved as ReturnScroll;
  } catch { return null; /* ignore unavailable or malformed session storage */ }
}

/** Put the opened card back where it sat in the viewport; fall back to the raw offset. */
function scrollToReturn(saved: ReturnScroll): HTMLElement | null {
  const card = saved.workId ? document.querySelector<HTMLElement>(`[data-work-id="${CSS.escape(saved.workId)}"]`) : null;
  if (card && typeof saved.offset === "number") window.scrollTo(0, window.scrollY + card.getBoundingClientRect().top - saved.offset);
  else window.scrollTo(0, saved.top);
  try { sessionStorage.removeItem(DISCOVER_SCROLL_KEY); } catch { /* ignore */ }
  return card;
}

function restoreDiscoverScroll() {
  const saved = readReturnScroll();
  if (saved) requestAnimationFrame(() => requestAnimationFrame(() => scrollToReturn(saved)));
}

function readListSnapshot(href: string): ListSnapshot | null {
  try {
    const snap = JSON.parse(sessionStorage.getItem(DISCOVER_LIST_KEY) ?? "null") as ListSnapshot | null;
    return snap && snap.href === href && Array.isArray(snap.works) && snap.works.length > 0 ? snap : null;
  } catch { return null; }
}

async function fetchReactions(list: WorkView[], signal: AbortSignal): Promise<Record<string, Reaction> | null> {
  if (!list.length) return {};
  const reactionUrl = new URLSearchParams();
  list.forEach((work) => reactionUrl.append("id", work.id));
  const reactionResponse = await fetch(`/api/works/reactions?${reactionUrl}`, { signal });
  return reactionResponse.ok ? (await reactionResponse.json()).reactions ?? {} : null;
}

export function DiscoverClient({ initial, initialMedium, initialQ = "", initialTag = "", initialGenre = "", genresByMedium = {}, tagLabels, tagGroups = [], mode = "works" }: { initial: WorkView[]; initialMedium: Filter; initialQ?: string; initialTag?: string; initialGenre?: string; genresByMedium?: Record<string, { key: string; ko: string }[]>; tagLabels: Record<string, string>; tagGroups?: TagGroup[]; mode?: "works" | "curation" }) {
  const [q, setQ] = useState(initialQ);
  const [tag, setTag] = useState(initialTag);
  const [genre, setGenre] = useState(initialGenre);
  const [medium, setMedium] = useState<Filter>(initialMedium);
  const [works, setWorks] = useState<WorkView[]>(initial);
  const [reactions, setReactions] = useState<Record<string, { liked: boolean; saved: boolean; likes: number; canReact: boolean }>>({});
  const [total, setTotal] = useState(initial.length);
  const [state, setState] = useState<"idle" | "loading" | "error">(
    initial.length === 0 && initialMedium !== "CURATION" ? "loading" : "idle",
  );
  const [retry, setRetry] = useState(0);
  const first = useRef(true);
  const composing = useRef(false);
  const animate = useRef(false);
  const selectionViewportAnchor = useRef<{ card: HTMLElement; top: number } | null>(null);
  const recommendationSelection = useRecommendationSelection(q, medium);
  const pick = (next: () => void) => { animate.current = true; next(); };
  const changeQuery = (next: string) => { selectionViewportAnchor.current = null; recommendationSelection.changeContext(next, medium); setState("loading"); setQ(next); };
  const changeMedium = (next: Filter) => { selectionViewportAnchor.current = null; recommendationSelection.changeContext(q, next); setState("loading"); setMedium(next); if (genre && !genresByMedium[next]?.some((g) => g.key === genre)) setGenre(""); };
  const changeTag = (next: string) => { if (next === tag) return; selectionViewportAnchor.current = null; setState("loading"); setTag(next); };
  const changeGenre = (next: string) => { if (next === genre) return; selectionViewportAnchor.current = null; setState("loading"); setGenre(next); };
  const genres = genresByMedium[medium] ?? [];
  const genreLabel = genres.find((g) => g.key === genre)?.ko ?? genre;

  const pendingReturn = useRef<ReturnScroll | null>(null);
  const snapshotWorks = useRef<WorkView[] | null>(null);

  useEffect(() => {
    const onPopState = () => window.setTimeout(restoreDiscoverScroll, 0);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Coming back from a work: paint the list this tab last showed before the first frame, so the page never flashes at the top.
  useLayoutEffect(() => {
    if (mode !== "works" || initialMedium === "CURATION") return;
    const saved = readReturnScroll();
    const snap = saved && readListSnapshot(saved.href);
    if (!saved || !snap) return;
    pendingReturn.current = saved;
    snapshotWorks.current = snap.works;
    setWorks(snap.works);
    setTotal(snap.total);
    setReactions(snap.reactions ?? {});
    setState("idle");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- mount only

  useLayoutEffect(() => {
    const saved = pendingReturn.current;
    if (!saved || works.length === 0) return;
    pendingReturn.current = null;
    const card = scrollToReturn(saved);
    // a recommendation band that appears late keeps this card in place through the same anchor a selection uses
    if (card) selectionViewportAnchor.current = { card, top: card.getBoundingClientRect().top };
  }, [works]);

  useEffect(() => {
    if (mode !== "works" || medium === "CURATION" || state !== "idle" || works.length === 0) return;
    try {
      const snap: ListSnapshot = { href: `${location.pathname}${location.search}`, works, total, reactions };
      sessionStorage.setItem(DISCOVER_LIST_KEY, JSON.stringify(snap));
    } catch { /* browser storage may be unavailable or full */ }
  }, [mode, medium, state, works, total, reactions]);

  useEffect(() => {
    const isInitialLoad = first.current;
    if (isInitialLoad) {
      first.current = false;
      if (medium === "CURATION") return;
      const restored = snapshotWorks.current;
      if (restored) {
        // the list came from the snapshot; only likes may have changed on the work page
        const ctl = new AbortController();
        fetchReactions(restored, ctl.signal).then((next) => { if (next) setReactions(next); }).catch(() => { /* keep the snapshot's likes */ });
        return () => ctl.abort();
      }
    }
    const url = new URL(window.location.href);
    url.searchParams.set("medium", medium);
    q.trim() ? url.searchParams.set("q", q.trim()) : url.searchParams.delete("q");
    tag ? url.searchParams.set("tag", tag) : url.searchParams.delete("tag");
    genre ? url.searchParams.set("genre", genre) : url.searchParams.delete("genre");
    window.history.replaceState(window.history.state, "", url);
    if (medium === "CURATION") {
      setWorks([]);
      setTotal(0);
      setState("idle");
      animate.current = false;
      return;
    }
    const ctl = new AbortController();
    // wait longer while a Hangul syllable is still being composed
    const delay = isInitialLoad ? 0 : composing.current ? 700 : 400;
    const t = setTimeout(async () => {
      setState("loading");
      const sp = new URLSearchParams({ limit: "60" });
      if (q.trim()) sp.set("q", q.trim());
      if (tag) sp.set("tag", tag);
      if (genre) sp.set("genre", genre);
      sp.set("medium", medium);
      try {
        const res = await fetch(`/api/works?${sp}`, { signal: ctl.signal });
        const body = await res.json();
        if (!res.ok) throw new Error(body?.error?.message ?? "Search failed");
        const apply = () => { setWorks(body.works); setTotal(body.total); setState("idle"); restoreDiscoverScroll(); };
        // re-hang only for filter clicks; typing swaps results in place
        if (animate.current) rehang(apply); else apply();
        animate.current = false;
        const nextReactions = await fetchReactions(body.works, ctl.signal);
        if (nextReactions) setReactions(nextReactions);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setState("error");
      }
    }, delay);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q, medium, tag, genre, retry]);

  const detailHref = (id: string) => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    params.set("medium", medium);
    return `/works/${id}?${params.toString()}`;
  };

  return (
    <>
      <div className="wrap">
        <div className="toolbar" role="search">
          <label className="search" data-tour="search">
            <Search size={17} aria-hidden />
            <span className="sr-only">Search works</span>
            <input value={q} onChange={(e) => { animate.current = false; changeQuery(e.target.value); }}
              onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }} placeholder={mode === "curation" ? "큐레이션 제목, 담긴 작품, 분위기로 검색 / 퇴근길, Aftersun" : "제목, 창작자, 분위기로 검색 / memory, Ishiguro, 그리움"} />
            {q && <button type="button" onClick={() => changeQuery("")} aria-label="Clear search"><X size={16} /></button>}
          </label>
          {mode === "works" && <div className="toggles" role="group" aria-label="Medium filters" data-tour="medium">
            {TAB_ORDER.map((m) => (
              <button key={m} type="button" className="toggle" aria-pressed={medium === m} onClick={() => pick(() => changeMedium(m))}>
                {MEDIUM_PLURAL[m]}
              </button>
            ))}
          </div>}
          {mode === "works" && tag && (
            <button type="button" className="tag-chip" onClick={() => pick(() => changeTag(""))} aria-label={`${tagLabels[tag] ?? tag} 태그 필터 해제`}>
              #{tagLabels[tag] ?? tag} <X size={13} aria-hidden />
            </button>
          )}
          {mode === "works" && genre && (
            <button type="button" className="tag-chip" onClick={() => pick(() => changeGenre(""))} aria-label={`${genreLabel} 장르 필터 해제`}>
              장르 / {genreLabel} <X size={13} aria-hidden />
            </button>
          )}
          <span className="caption" aria-live="polite">{q.trim() || medium !== "CURATION" ? state === "loading" ? "Searching…" : medium === "CURATION" ? "Curation" : `${total} works` : ""}</span>
        </div>
      </div>
      {mode === "works" && (tagGroups.length > 0 || genres.length > 0) && (
        <div className="wrap">
          <details className="tag-browser">
            <summary>Tag</summary>
            {medium !== "CURATION" && genres.length > 0 && (
              <div className="tag-group" role="group" aria-label="장르">
                <span className="tag-group-k">장르</span>
                <p>{genres.map((g) => <button key={g.key} type="button" className="tag-link" aria-pressed={genre === g.key} onClick={() => pick(() => changeGenre(genre === g.key ? "" : g.key))}>{g.ko}</button>)}</p>
              </div>
            )}
            {tagGroups.map((g) => (
              <div key={g.key} className="tag-group" role="group" aria-label={g.ko}>
                <span className="tag-group-k">{g.ko}</span>
                <p>{g.tags.map((t) => <button key={t.key} type="button" className="tag-link" aria-pressed={tag === t.key} onClick={() => pick(() => changeTag(tag === t.key ? "" : t.key))}>{t.ko}</button>)}</p>
              </div>
            ))}
          </details>
        </div>
      )}
      {mode === "curation" && <CurationDiscovery active={medium === "CURATION" && !q.trim()} />}
      {mode === "curation" && medium === "CURATION" && q.trim() && <CurationSearchResults query={q} medium={medium} />}
      {/* Related curations sit in their own band above the grid, so the rows of works are never split. */}
      {medium !== "CURATION" && <div className="wrap"><CurationRecommendations query={q} medium={medium} onVisibilityChange={() => {
        const anchor = selectionViewportAnchor.current;
        if (!anchor) return;
        window.requestAnimationFrame(() => {
          if (!anchor.card.isConnected || selectionViewportAnchor.current !== anchor) return;
          const delta = anchor.card.getBoundingClientRect().top - anchor.top;
          if (Math.abs(delta) > 1) {
            window.scrollTo(0, window.scrollY + delta);
            selectionViewportAnchor.current = null;
          }
        });
      }} /></div>}
      {medium === "TRACK" && !q.trim() && !tag && !genre && works.length === 0 && state === "idle" && <div className="wrap"><p className="muted" style={{ margin: "40px 0 0" }}>곡은 제목이나 가수 이름으로 검색하면 찾아 와요. 찾은 곡에 + 를 누르면 담겨요.</p></div>}
      {medium !== "CURATION" && <section className="wrap" aria-label="Works">
        {state === "error" ? (
          <div className="empty">
            <p className="notice error" role="alert">
              검색 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.{" "}
              <button className="text-btn" onClick={() => setRetry((n) => n + 1)}>Retry</button>
            </p>
          </div>
        ) : works.length === 0 && (!!q.trim() || !!tag || !!genre) && state === "idle" ? (
          <div className="empty">
            <p className="h3">“{[q.trim(), tag ? `#${tagLabels[tag] ?? tag}` : "", genre ? genreLabel : ""].filter(Boolean).join(" ")}”에 맞는 작품이 아직 없어요.</p>
            <p className="muted">다른 제목이나 창작자, 혹은 ‘기억’, ‘solitude’ 같은 분위기 단어로 찾아보세요.</p>
            <button className="btn" onClick={() => pick(() => { changeTag(""); changeGenre(""); changeQuery(""); })}>Reset search</button>
          </div>
        ) : works.length === 0 ? null : (
          <div className="catalog" style={{ opacity: state === "loading" ? 0.6 : 1, transition: "opacity .25s" }}>
            {works.map((w, i) => <DiscoverWorkCard key={w.id} work={w} tourTarget={i === 0 ? "work-card" : undefined} detailHref={detailHref(w.id)} tagLabels={tagLabels} activeTag={tag}
              reaction={reactions[w.id] ?? { liked: false, saved: false, likes: 0, canReact: false }}
              onSelect={(work, card) => {
                if (card) selectionViewportAnchor.current = { card, top: card.getBoundingClientRect().top };
                recommendationSelection.toggle(work);
              }} onTag={(key) => pick(() => changeTag(key))} />)}
          </div>
        )}
      </section>}
      {medium !== "CURATION" && <ExternalResults q={q} medium={medium} onSaved={(w) => {
        if (works.some((x) => x.id === w.id)) return;
        setWorks([w, ...works]);
        setTotal(total + 1);
      }} />}
    </>
  );
}
