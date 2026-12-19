"use client";
import { Link } from "next-view-transitions";
import { useEffect, useRef, useState } from "react";
import { Bookmark, Heart, MoreHorizontal } from "lucide-react";
import type { WorkView } from "@/lib/services/works";
import { MEDIUM_KO } from "@/components/WorkCover";
import { WorkImage } from "@/components/WorkImage";
import { SelectButton } from "@/components/SelectButton";
import { useSelection } from "@/lib/selection";
import { SaveControl } from "@/components/SaveControl";

const DISCOVER_SCROLL_KEY = "lecta.discover.return-scroll.v1";

type ReactionState = { liked: boolean; saved: boolean; likes: number; canReact: boolean };
export function DiscoverWorkCard({ work, detailHref, tagLabels, activeTag, reaction: initialReaction, onTag, onSelect, tourTarget }: {
  work: WorkView; detailHref: string; tagLabels: Record<string, string>; activeTag: string;
  reaction: ReactionState; onTag: (tag: string) => void; onSelect: (work: import("@/lib/selection").SelectedWork, card: HTMLElement | null) => void;
  /** Marks this card as a stop of the spotlight tour. */
  tourTarget?: string;
}) {
  const [pointerOver, setPointerOver] = useState(false);
  const [reaction, setReaction] = useState(initialReaction);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const selection = useSelection();
  const cardRef = useRef<HTMLElement | null>(null);
  const selected = selection.ready && selection.has(work.id);
  const selectedWork = { id: work.id, title: work.title, originalTitle: work.originalTitle, creator: work.creator, medium: work.medium, releaseYear: work.releaseYear, coverTone: work.coverTone, artwork: work.artwork };
  useEffect(() => setReaction(initialReaction), [initialReaction]);

  function rememberListPosition(event: React.MouseEvent<HTMLAnchorElement>) {
    event.stopPropagation();
    // workId and offset let the list put this card back where it sat in the viewport, even if the layout above it shifted
    const offset = cardRef.current?.getBoundingClientRect().top;
    try { sessionStorage.setItem(DISCOVER_SCROLL_KEY, JSON.stringify({ href: `${location.pathname}${location.search}`, top: window.scrollY, workId: work.id, offset, at: Date.now() })); } catch { /* browser storage may be unavailable */ }
  }

  async function toggleLike() {
    setNote("");
    if (!reaction.canReact) { setNote("로그인하면 좋아요와 보관함을 사용할 수 있어요."); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/me/likes", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ targetType: "WORK", targetId: work.id }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error?.message ?? "저장하지 못했어요.");
      setReaction((state) => ({ ...state, liked: body.liked, likes: body.likes }));
    } catch (error) { setNote(error instanceof Error ? error.message : "잠시 후 다시 시도해 주세요."); }
    finally { setBusy(false); }
  }

  return <article ref={cardRef} className="tile" data-medium={work.medium} data-work-id={work.id} data-tour={tourTarget}>
    <div className="tile-art">
      <div className="tile-cover" data-pointer-over={pointerOver} onPointerEnter={(event) => setPointerOver(event.pointerType === "mouse")} onMouseLeave={() => setPointerOver(false)}>
        <WorkImage work={work} vt={`work-${work.id}`} />
      {selected && <span className="tile-selected-mark" role="img" aria-label="Selected">✓</span>}
      <div className="tile-cover-actions" aria-label={`${work.title} actions`}>
        <SelectButton work={selectedWork} onAction={() => onSelect(selectedWork, cardRef.current)} />
        <SaveControl targetType="WORK" targetId={work.id} initialSaved={reaction.saved} canSave={reaction.canReact} className="cover-action bookmark-action" onSavedChange={(saved) => setReaction((state) => ({ ...state, saved }))}>
          <Bookmark size={18} aria-hidden />
        </SaveControl>
        <Link className="cover-action" href={detailHref} scroll={false} aria-label={`${work.title} 상세 페이지`} onClick={rememberListPosition}><MoreHorizontal size={19} aria-hidden /></Link>
      </div>
      </div>
    </div>
    <div className="meta">
      <div>
        <div className="work-title-meta">
          <Link href={detailHref} scroll={false} className="t-title" onClick={rememberListPosition}>{work.title}</Link>
          <div className="t-sub">{MEDIUM_KO[work.medium]} / {[work.creator.replace(/\s*\(.*?\)/g, ""), work.releaseYear].filter(Boolean).join(", ")}</div>
        </div>
        {work.medium === "TRACK" && work.album && <div className="t-sub">수록: {work.album}</div>}
      </div>
      <button type="button" className={`tile-like ${reaction.liked ? "is-liked" : ""}`} aria-pressed={reaction.liked} disabled={busy} onClick={(event) => { event.stopPropagation(); void toggleLike(); }} aria-label={reaction.liked ? `좋아요 취소, ${reaction.likes}개` : `좋아요, ${reaction.likes}개`}><Heart size={17} aria-hidden /> <span>{reaction.likes}</span></button>
    </div>
    {note && <span className="tile-reaction-note" role="status">{note}</span>}
    <div className="tags">{work.tagKeys.slice(0, 3).map((key) => <span key={key}><button type="button" className="tag-link" aria-pressed={activeTag === key} onClick={() => onTag(key)}>{tagLabels[key] ?? key}</button></span>)}</div>
  </article>;
}
