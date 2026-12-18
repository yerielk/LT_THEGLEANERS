"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ChevronDown, Folder, FolderPlus, MoreHorizontal, Search, Star } from "lucide-react";
import { CurationCover, curationDisplayTitle } from "@/components/CurationCover";
import { WorkImage } from "@/components/WorkImage";
import type { LibraryView } from "@/lib/services/library";

const LIBRARY_SCROLL_KEY = "lecta.library.return-scroll.v1";
const TAB_FOLDERS = 3;

type Destination = "curations" | "liked" | "saved" | `folder:${string}`;
type Shelf = LibraryView["shelves"][number];

function unique<T extends { id: string }>(items: T[]) {
  return [...new Map(items.map((item) => [item.id, item])).values()];
}

/** Starred folders first (oldest star first), then the folders something was saved to most recently. */
function tabFolders(shelves: Shelf[]): Shelf[] {
  const starred = shelves.filter((s) => s.pinnedAt).sort((a, b) => a.pinnedAt!.localeCompare(b.pinnedAt!));
  const recent = shelves.filter((s) => !s.pinnedAt).sort((a, b) => b.lastAddedAt.localeCompare(a.lastAddedAt));
  return [...starred, ...recent].slice(0, TAB_FOLDERS);
}

export function MyLibrary({ initialLibrary, canManage, curationsContent, draftsContent, draftCount, curationCount }: { initialLibrary: LibraryView; canManage: boolean; curationsContent: ReactNode; draftsContent: ReactNode; draftCount: number; curationCount: number }) {
  const [library, setLibrary] = useState(initialLibrary);
  const [active, setActive] = useState<Destination>("curations");
  const [showingDrafts, setShowingDrafts] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const barRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setShowingDrafts(new URLSearchParams(window.location.search).get("drafts") === "1");
  }, []);

  // one click outside closes whichever menu is open
  useEffect(() => {
    if (!menuFor && !moreOpen && !creating) return;
    const close = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest(".lib-menu, .lib-more-pop, .lib-tab-more, .lib-more-btn, .lib-create-form, .lib-new-btn")) return;
      setMenuFor(null); setMoreOpen(false);
      if (creating) { setCreating(false); setNewName(""); }
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { setMenuFor(null); setMoreOpen(false); setCreating(false); } };
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("click", close); document.removeEventListener("keydown", onKey); };
  }, [menuFor, moreOpen, creating]);

  useEffect(() => {
    const restore = () => {
      try {
        const raw = sessionStorage.getItem(LIBRARY_SCROLL_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw) as { href?: string; top?: number; at?: number };
        if (saved.href !== `${location.pathname}${location.search}` || typeof saved.top !== "number" || Date.now() - (saved.at ?? 0) > 15 * 60_000) {
          sessionStorage.removeItem(LIBRARY_SCROLL_KEY);
          return;
        }
        requestAnimationFrame(() => requestAnimationFrame(() => {
          window.scrollTo(0, saved.top!);
          sessionStorage.removeItem(LIBRARY_SCROLL_KEY);
        }));
      } catch { /* ignore unavailable or malformed session storage */ }
    };
    const onPopState = () => window.setTimeout(restore, 0);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function rememberLibraryPosition(event: React.MouseEvent<HTMLAnchorElement>) {
    event.stopPropagation();
    try { sessionStorage.setItem(LIBRARY_SCROLL_KEY, JSON.stringify({ href: `${location.pathname}${location.search}`, top: window.scrollY, at: Date.now() })); } catch { /* browser storage may be unavailable */ }
  }

  const isCurations = active === "curations";
  const folderId = active.startsWith("folder:") ? active.slice("folder:".length) : "";
  const activeShelf = library.shelves.find((shelf) => shelf.id === folderId);
  const savedWorks = unique(library.shelves.flatMap((shelf) => shelf.works));
  const savedCurations = unique(library.shelves.flatMap((shelf) => shelf.curations));
  const content = active === "liked"
    ? library.liked
    : active === "saved"
      ? { works: savedWorks, curations: savedCurations }
      : activeShelf ?? { works: [], curations: [] };
  const itemCount = (shelf: Shelf) => shelf.works.length + shelf.curations.length;

  const inTabs = useMemo(() => tabFolders(library.shelves), [library.shelves]);
  // a folder opened from the list stays visible in the row while it is open
  const shownFolders = activeShelf && !inTabs.some((s) => s.id === activeShelf.id) ? [...inTabs, activeShelf] : inTabs;
  const hiddenCount = library.shelves.length - inTabs.length;
  const starred = library.shelves.filter((s) => s.pinnedAt).sort((a, b) => a.pinnedAt!.localeCompare(b.pinnedAt!));
  const q = query.trim().toLocaleLowerCase();
  const matches = (s: Shelf) => !q || s.name.toLocaleLowerCase().includes(q);
  const others = library.shelves.filter((s) => !s.pinnedAt).sort((a, b) => b.lastAddedAt.localeCompare(a.lastAddedAt));

  async function api(input: string, init: RequestInit, fallback: string) {
    const response = await fetch(input, init);
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body?.error?.message ?? fallback);
    return body;
  }

  async function createFolder(event: FormEvent) {
    event.preventDefault();
    if (!newName.trim()) return;
    setBusy(true); setStatus("");
    try {
      const body = await api("/api/me/collections", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: newName }) }, "폴더를 만들지 못했어요.");
      const shelf: Shelf = { ...body, pinnedAt: null, lastAddedAt: new Date().toISOString(), works: [], curations: [] };
      setLibrary((state) => ({ ...state, shelves: [...state.shelves, shelf] }));
      setActive(`folder:${shelf.id}`); setNewName(""); setCreating(false);
    } catch (error) { setStatus(error instanceof Error ? error.message : "폴더를 만들지 못했어요."); }
    finally { setBusy(false); }
  }

  async function renameFolder(id: string) {
    const name = editName.trim();
    if (!name) { setEditing(null); return; }
    setBusy(true); setStatus("");
    try {
      const body = await api(`/api/me/collections/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) }, "폴더 이름을 바꾸지 못했어요.");
      setLibrary((state) => ({ ...state, shelves: state.shelves.map((shelf) => shelf.id === id ? { ...shelf, name: body.name } : shelf) }));
      setEditing(null);
    } catch (error) { setStatus(error instanceof Error ? error.message : "폴더 이름을 바꾸지 못했어요."); }
    finally { setBusy(false); }
  }

  async function deleteFolder(shelf: Shelf) {
    setMenuFor(null); setBusy(true); setStatus("");
    try {
      const body = await api(`/api/me/collections/${shelf.id}`, { method: "DELETE" }, "폴더를 삭제하지 못했어요.");
      setLibrary((state) => ({ ...state, shelves: state.shelves.filter((item) => item.id !== shelf.id).map((item) => item.id === body.movedTo ? {
        ...item, works: unique([...item.works, ...shelf.works]), curations: unique([...item.curations, ...shelf.curations]),
      } : item) }));
      if (active === `folder:${shelf.id}`) setActive(body.movedTo ? `folder:${body.movedTo}` : "saved");
    } catch (error) { setStatus(error instanceof Error ? error.message : "폴더를 삭제하지 못했어요."); }
    finally { setBusy(false); }
  }

  async function toggleStar(shelf: Shelf) {
    const pinned = !shelf.pinnedAt;
    setBusy(true); setStatus("");
    try {
      const body = await api(`/api/me/collections/${shelf.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ pinned }) }, "즐겨찾기를 바꾸지 못했어요.") as { starred: string[] };
      // keep the server's order of stars: spread them a millisecond apart so the oldest stays first
      const base = Date.now() - body.starred.length;
      const order = new Map(body.starred.map((id, i) => [id, new Date(base + i).toISOString()]));
      setLibrary((state) => ({ ...state, shelves: state.shelves.map((s) => ({ ...s, pinnedAt: order.get(s.id) ?? null })) }));
    } catch (error) { setStatus(error instanceof Error ? error.message : "즐겨찾기를 바꾸지 못했어요."); }
    finally { setBusy(false); }
  }

  function startRename(shelf: Shelf) { setMenuFor(null); setEditing(shelf.id); setEditName(shelf.name); setStatus(""); }
  function open(destination: Destination) { setActive(destination); setMenuFor(null); setMoreOpen(false); }

  const folderRow = (shelf: Shelf) => (
    <li key={shelf.id}>
      <button type="button" className="lib-more-item" aria-current={active === `folder:${shelf.id}` ? "page" : undefined} onClick={() => open(`folder:${shelf.id}`)}>
        <Folder size={15} strokeWidth={1.6} aria-hidden /><span className="lib-more-name">{shelf.name}<sup>{itemCount(shelf)}</sup></span>
      </button>
      {canManage && (
        <button type="button" className={`lib-star${shelf.pinnedAt ? " on" : ""}`} disabled={busy} aria-pressed={!!shelf.pinnedAt}
          aria-label={shelf.pinnedAt ? `${shelf.name} 즐겨찾기 해제` : `${shelf.name} 즐겨찾기`} title={shelf.pinnedAt ? "즐겨찾기 해제" : "즐겨찾기"} onClick={() => void toggleStar(shelf)}>
          <Star size={15} strokeWidth={1.5} fill={shelf.pinnedAt ? "currentColor" : "none"} aria-hidden />
        </button>
      )}
    </li>
  );

  return (
    <section className="my-library" aria-label="My Room sections">
      <nav ref={barRef} className="lib-bar" aria-label="My Room sections">
        <div className="lib-tabs">
          <button type="button" className="lib-tab" data-tour="library-tabs" aria-current={active === "curations" ? "page" : undefined} onClick={() => open("curations")}>Curations<sup>{curationCount}</sup></button>
          <button type="button" className="lib-tab" data-tour="library-tabs" aria-current={active === "liked" ? "page" : undefined} onClick={() => open("liked")}>Liked<sup>{library.liked.works.length + library.liked.curations.length}</sup></button>
          <button type="button" className="lib-tab" data-tour="library-tabs" aria-current={active === "saved" ? "page" : undefined} onClick={() => open("saved")}>Saved<sup>{savedWorks.length + savedCurations.length}</sup></button>
          {shownFolders.length > 0 && <span className="lib-gap" aria-hidden />}
          {shownFolders.map((shelf) => editing === shelf.id ? (
            <form key={shelf.id} className="lib-edit-form" onSubmit={(event) => { event.preventDefault(); void renameFolder(shelf.id); }}>
              <input value={editName} maxLength={40} aria-label="Folder name" autoFocus onChange={(event) => setEditName(event.target.value)} onBlur={() => void renameFolder(shelf.id)} onKeyDown={(event) => { if (event.key === "Escape") setEditing(null); }} />
            </form>
          ) : (
            <span key={shelf.id} className="lib-folder" data-tour="library-folders">
              <button type="button" className="lib-tab" aria-current={active === `folder:${shelf.id}` ? "page" : undefined} onClick={() => open(`folder:${shelf.id}`)}>
                {shelf.pinnedAt
                  ? <Star size={13} strokeWidth={1.5} fill="currentColor" className="lib-mark" aria-label="즐겨찾기 폴더" />
                  : <Folder size={14} strokeWidth={1.6} className="lib-mark" aria-hidden />}
                <span className="lib-tab-name">{shelf.name}</span><sup>{itemCount(shelf)}</sup>
              </button>
              {canManage && active === `folder:${shelf.id}` && (
                <button type="button" className="lib-tab-more" aria-label={`${shelf.name} 폴더 메뉴`} aria-expanded={menuFor === shelf.id} onClick={() => setMenuFor(menuFor === shelf.id ? null : shelf.id)}>
                  <MoreHorizontal size={16} strokeWidth={1.6} aria-hidden />
                </button>
              )}
              {menuFor === shelf.id && (
                <span className="lib-menu" role="menu">
                  <button type="button" role="menuitem" onClick={() => { setMenuFor(null); void toggleStar(shelf); }}>{shelf.pinnedAt ? "즐겨찾기 해제" : "즐겨찾기"}</button>
                  <button type="button" role="menuitem" onClick={() => startRename(shelf)}>이름 바꾸기</button>
                  <button type="button" role="menuitem" disabled={shelf.isDefault || busy} onClick={() => void deleteFolder(shelf)}>
                    삭제{shelf.isDefault && <small>기본 폴더는 지울 수 없어요</small>}
                  </button>
                </span>
              )}
            </span>
          ))}
          {hiddenCount > 0 && (
            <span className="lib-more" data-tour="library-folders">
              <button type="button" className="lib-more-btn" aria-expanded={moreOpen} onClick={() => { setMoreOpen((v) => !v); setMenuFor(null); }}>
                폴더 {hiddenCount}개 더 <ChevronDown size={14} strokeWidth={1.6} aria-hidden />
              </button>
              {moreOpen && (
                <div className="lib-more-pop">
                  <label className="lib-search"><Search size={15} strokeWidth={1.6} aria-hidden /><input value={query} placeholder="폴더 찾기" aria-label="폴더 찾기" autoFocus onChange={(event) => setQuery(event.target.value)} /></label>
                  {starred.some(matches) && <><p className="lib-more-group"><span>즐겨찾기 {starred.length} / {TAB_FOLDERS}</span></p><ul>{starred.filter(matches).map(folderRow)}</ul></>}
                  {others.some(matches) && <><p className="lib-more-group"><span>{starred.length ? "나머지" : "모든 폴더"} {others.length}개</span><span>최근 담은 순</span></p><ul>{others.filter(matches).map(folderRow)}</ul></>}
                  {!starred.some(matches) && !others.some(matches) && <p className="lib-more-empty">맞는 폴더가 없어요</p>}
                  {canManage && starred.length >= TAB_FOLDERS && <p className="lib-more-note">하나 더 즐겨찾기하면 &quot;{starred[0].name}&quot; 대신 들어가요</p>}
                </div>
              )}
            </span>
          )}
          {canManage && (creating ? (
            <form className="lib-create-form" onSubmit={createFolder}>
              <input value={newName} maxLength={40} placeholder="새 폴더 이름" aria-label="New folder name" autoFocus onChange={(event) => setNewName(event.target.value)} />
              <button type="submit" disabled={busy || !newName.trim()}>Create</button>
            </form>
          ) : (
            <button type="button" className="lib-new-btn" data-tour="library-folders" aria-label="New folder" title="New folder" onClick={() => { setCreating(true); setStatus(""); setMoreOpen(false); }}>
              <FolderPlus size={18} strokeWidth={1.6} aria-hidden />
            </button>
          ))}
        </div>
        <Link className="btn btn-sm lib-create-curation" data-tour="library-create" href="/exhibitions/new">Create a curation</Link>
      </nav>
      {status && <p className="library-status" role="status">{status}</p>}

      <div className="my-library-content" aria-live="polite">
        {isCurations ? (showingDrafts ? <>
          <header className="library-content-head">
            <h2 className="h3">임시저장함</h2>
            <span className="caption">{draftCount}개</span>
            <button type="button" className="btn-ghost" style={{ marginLeft: "auto" }} onClick={() => setShowingDrafts(false)}>큐레이션 목록으로</button>
          </header>
          {draftCount ? draftsContent : <div className="library-empty"><p className="h3">임시저장한 큐레이션이 없어요</p></div>}
        </> : <>
          {draftCount > 0 && <p className="library-drafts-line"><button type="button" className="lib-tab" data-tour="library-drafts" onClick={() => setShowingDrafts(true)}>임시저장함<sup>{draftCount}</sup></button></p>}
          {curationsContent}
        </>) : <>
        <header className="library-content-head">
          <h2 className="h3">{activeShelf && (activeShelf.pinnedAt ? <Star size={22} strokeWidth={1.4} fill="currentColor" className="lib-head-mark" aria-hidden /> : <Folder size={24} strokeWidth={1.4} className="lib-head-mark" aria-hidden />)}{active === "liked" ? "Liked" : active === "saved" ? "Saved" : activeShelf?.name ?? "Saved"}</h2>
          <span className="caption">{content.works.length + content.curations.length} items</span>
        </header>
        {content.works.length + content.curations.length ? (
          <div className="library-grid">
            {content.curations.map((ex) => <Link key={ex.id} href={`/exhibitions/${ex.id}`} className="shelf-item">
              <CurationCover number={ex.number} title={ex.title} works={ex.items} cover={ex.curationData?.coverPage} curator={ex.curationData?.curator || ex.ownerName} receipt />
              <b>{curationDisplayTitle(ex.title)}</b><small>Curation / {ex.items.length} works</small>
            </Link>)}
            {content.works.map((work) => <Link key={work.id} href={`/works/${work.id}`} className="shelf-item" scroll={false} onClick={rememberLibraryPosition}>
              <WorkImage work={work} mini /><b>{work.title}</b><small>{work.creator}</small>
            </Link>)}
          </div>
        ) : (
          <div className="library-empty">
            <p className="h3">{active === "liked" ? "아직 좋아요한 작품이 없어요" : active === "saved" ? "아직 담은 작품이 없어요" : "비어 있는 폴더예요"}</p>
            <p className="muted">{canManage ? "작품을 둘러보고 좋아요나 저장을 누르면 여기에 모여요." : "로그인하면 작품을 저장하고 보관함을 만들 수 있어요."}</p>
            <Link className="btn btn-sm" href="/discover">작품 둘러보기</Link>
          </div>
        )}
        </>}
      </div>
    </section>
  );
}
