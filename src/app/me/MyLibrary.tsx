"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ChevronDown, ChevronUp, FolderPlus, Pencil, Slash, Trash2 } from "lucide-react";
import { CurationCover, curationDisplayTitle } from "@/components/CurationCover";
import { WorkImage } from "@/components/WorkImage";
import type { LibraryView } from "@/lib/services/library";

const LIBRARY_SCROLL_KEY = "lecta.library.return-scroll.v1";

type Destination = "curations" | "liked" | "saved" | `folder:${string}`;
type Shelf = LibraryView["shelves"][number];

function unique<T extends { id: string }>(items: T[]) {
  return [...new Map(items.map((item) => [item.id, item])).values()];
}

export function MyLibrary({ initialLibrary, canManage, curationsContent, draftsContent, draftCount, curationCount }: { initialLibrary: LibraryView; canManage: boolean; curationsContent: ReactNode; draftsContent: ReactNode; draftCount: number; curationCount: number }) {
  const [library, setLibrary] = useState(initialLibrary);
  const [active, setActive] = useState<Destination>("curations");
  const [showingDrafts, setShowingDrafts] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const foldersRef = useRef<HTMLDivElement | null>(null);
  const [foldersOverflow, setFoldersOverflow] = useState(false);
  const [foldersAtTop, setFoldersAtTop] = useState(true);
  const [foldersAtBottom, setFoldersAtBottom] = useState(false);

  useEffect(() => {
    setShowingDrafts(new URLSearchParams(window.location.search).get("drafts") === "1");
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let previousY = window.scrollY;
    let frame = 0;
    let offset = 0;
    let target = 0;
    const animate = () => {
      offset += (target - offset) * 0.22;
      target *= 0.84;
      sidebarRef.current?.style.setProperty("--scroll-follow", `${offset.toFixed(2)}px`);
      if (Math.abs(offset) > 0.06 || Math.abs(target) > 0.06) {
        frame = window.requestAnimationFrame(animate);
      } else {
        offset = 0;
        target = 0;
        sidebarRef.current?.style.setProperty("--scroll-follow", "0px");
        frame = 0;
      }
    };
    const onScroll = () => {
      const currentY = window.scrollY;
      const delta = currentY - previousY;
      previousY = currentY;
      if (Math.abs(delta) < 0.5) return;
      target = delta > 0 ? 8 : -8;
      if (!frame) frame = window.requestAnimationFrame(animate);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const folders = foldersRef.current;
    if (!folders) return;
    const updateOverflow = () => {
      const overflow = folders.scrollHeight > folders.clientHeight + 2;
      setFoldersOverflow(overflow);
      setFoldersAtTop(!overflow || folders.scrollTop <= 2);
      setFoldersAtBottom(!overflow || folders.scrollTop + folders.clientHeight >= folders.scrollHeight - 2);
    };
    updateOverflow();
    folders.addEventListener("scroll", updateOverflow, { passive: true });
    const observer = new ResizeObserver(updateOverflow);
    observer.observe(folders);
    return () => {
      folders.removeEventListener("scroll", updateOverflow);
      observer.disconnect();
    };
  }, [library.shelves.length, editing, creating]);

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

  async function createFolder(event: FormEvent) {
    event.preventDefault();
    if (!newName.trim()) return;
    setBusy(true); setStatus("");
    try {
      const response = await fetch("/api/me/collections", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: newName }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? "폴더를 만들지 못했어요.");
      const shelf: Shelf = { ...body, works: [], curations: [] };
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
      const response = await fetch(`/api/me/collections/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? "폴더 이름을 바꾸지 못했어요.");
      setLibrary((state) => ({ ...state, shelves: state.shelves.map((shelf) => shelf.id === id ? { ...shelf, name: body.name } : shelf) }));
      setEditing(null);
    } catch (error) { setStatus(error instanceof Error ? error.message : "폴더 이름을 바꾸지 못했어요."); }
    finally { setBusy(false); }
  }

  async function deleteFolder(shelf: Shelf) {
    setBusy(true); setStatus("");
    try {
      const response = await fetch(`/api/me/collections/${shelf.id}`, { method: "DELETE" });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? "폴더를 삭제하지 못했어요.");
      setLibrary((state) => ({ ...state, shelves: state.shelves.filter((item) => item.id !== shelf.id).map((item) => item.id === body.movedTo ? {
        ...item, works: unique([...item.works, ...shelf.works]), curations: unique([...item.curations, ...shelf.curations]),
      } : item) }));
      if (active === `folder:${shelf.id}`) setActive(body.movedTo ? `folder:${body.movedTo}` : "saved");
    } catch (error) { setStatus(error instanceof Error ? error.message : "폴더를 삭제하지 못했어요."); }
    finally { setBusy(false); }
  }

  function startRename(shelf: Shelf) { setEditing(shelf.id); setEditName(shelf.name); setStatus(""); }
  function scrollFolders(direction: "up" | "down") {
    const folders = foldersRef.current;
    if (folders) folders.scrollBy({ top: (direction === "down" ? 1 : -1) * Math.max(120, folders.clientHeight * 0.75), behavior: "smooth" });
  }

  return (
    <section className={`my-library${isCurations ? " is-curations-view" : ""}`} aria-label="My Room sections">
      <aside ref={sidebarRef} className="my-library-sidebar" onClick={(event) => {
        if (creating && !(event.target as HTMLElement).closest(".library-create-form")) {
          setCreating(false);
          setNewName("");
        }
      }}>
        <h2 className="h3">Library</h2>
        <nav className="my-library-nav" aria-label="My Room sections">
          <button type="button" className="library-nav-item" aria-current={active === "curations" ? "page" : undefined} onClick={() => setActive("curations")}>
            <span>Curations</span><span className="library-nav-count">{curationCount}</span>
          </button>
          <button type="button" className="library-nav-item" aria-current={active === "liked" ? "page" : undefined} onClick={() => setActive("liked")}>
            <span>Liked</span><span className="library-nav-count">{library.liked.works.length + library.liked.curations.length}</span>
          </button>
          <button type="button" className="library-nav-item" aria-current={active === "saved" ? "page" : undefined} onClick={() => setActive("saved")}>
            <span>Saved</span><span className="library-nav-count">{savedWorks.length + savedCurations.length}</span>
          </button>
          <div className="library-folder-scroll-region">
            <div ref={foldersRef} className="my-library-folders" aria-label="Saved folders">
              {library.shelves.map((shelf) => (
                <div key={shelf.id} className="library-folder-row">
                  {editing === shelf.id ? (
                    <form className="library-folder-edit" onSubmit={(event) => { event.preventDefault(); void renameFolder(shelf.id); }}>
                      <input value={editName} maxLength={40} aria-label="Folder name" autoFocus onChange={(event) => setEditName(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") setEditing(null); }} />
                      <button type="submit" disabled={busy}>Save</button>
                    </form>
                  ) : (
                    <>
                      <button type="button" className="library-folder-select" aria-current={active === `folder:${shelf.id}` ? "page" : undefined} onClick={() => setActive(`folder:${shelf.id}`)}>
                        <span>{shelf.name}</span><span className="library-nav-count">{itemCount(shelf)}</span>
                      </button>
                      {canManage && <span className="library-folder-actions">
                        <button type="button" aria-label={`Rename ${shelf.name}`} title="Rename folder" onClick={() => startRename(shelf)}><Pencil size={14} /></button>
                        <button type="button" className={shelf.isDefault ? "library-folder-delete is-unavailable" : "library-folder-delete"} aria-label={shelf.isDefault ? "The default folder cannot be deleted" : `Delete ${shelf.name}`} title={shelf.isDefault ? "The default folder cannot be deleted" : "Delete folder"} disabled={busy || shelf.isDefault} onClick={() => void deleteFolder(shelf)}>
                          <span className="library-folder-delete-icon"><Trash2 size={14} />{shelf.isDefault && <Slash size={17} aria-hidden />}</span>
                        </button>
                      </span>}
                    </>
                  )}
                </div>
              ))}
            </div>
            {foldersOverflow && !foldersAtTop && <button type="button" className="library-folder-scroll-arrow is-up" aria-label="Scroll saved folders up" title="Scroll saved folders up" onClick={() => scrollFolders("up")}><ChevronUp size={15} aria-hidden /></button>}
            {foldersOverflow && !foldersAtBottom && <button type="button" className="library-folder-scroll-arrow is-down" aria-label="Scroll saved folders down" title="Scroll saved folders down" onClick={() => scrollFolders("down")}><ChevronDown size={15} aria-hidden /></button>}
          </div>
          {canManage && (creating ? (
            <form className="library-create-form" onSubmit={createFolder}>
              <input value={newName} maxLength={40} placeholder="Folder name" aria-label="New folder name" autoFocus onChange={(event) => setNewName(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") setCreating(false); }} />
              <button type="submit" disabled={busy || !newName.trim()}>Create</button>
            </form>
          ) : <button type="button" className="library-add-folder" onClick={() => { setCreating(true); setStatus(""); }}><FolderPlus size={16} /> New folder</button>)}
        </nav>
        {status && <p className="library-status" role="status">{status}</p>}
        <Link className="btn btn-sm library-create-curation" href="/exhibitions/new">Create a curation</Link>
      </aside>

      <div className="my-library-content" aria-live="polite">
        {isCurations ? (showingDrafts ? <>
          <header className="library-content-head">
            <h2 className="h2">임시저장</h2>
            <span className="caption">{draftCount}개</span>
            <button type="button" className="btn btn-sm" style={{ marginLeft: "auto" }} onClick={() => setShowingDrafts(false)}>Back to curation list</button>
          </header>
          {draftCount ? draftsContent : <div className="library-empty"><p className="h3">임시저장한 큐레이션이 없어요</p></div>}
        </> : <>
          {draftCount > 0 && <button type="button" className="library-drafts-notice" onClick={() => setShowingDrafts(true)}>임시저장 항목이 {draftCount}개 있습니다</button>}
          {curationsContent}
        </>) : <>
        <header className="library-content-head">
          <h2 className="h2">{active === "liked" ? "Liked" : active === "saved" ? "Saved" : activeShelf?.name ?? "Saved"}</h2>
          <span className="caption">{content.works.length + content.curations.length} items</span>
        </header>
        {content.works.length + content.curations.length ? (
          <div className="library-grid">
            {content.curations.map((ex) => <Link key={ex.id} href={`/exhibitions/${ex.id}`} className="shelf-item">
              <CurationCover number={ex.number} title={ex.title} works={ex.items} />
              <b>{curationDisplayTitle(ex.title)}</b><small>Curation / {ex.items.length} works</small>
            </Link>)}
            {content.works.map((work) => <Link key={work.id} href={`/works/${work.id}`} className="shelf-item" scroll={false} onClick={rememberLibraryPosition}>
              <WorkImage work={work} mini /><b>{work.title}</b><small>{work.creator}</small>
            </Link>)}
          </div>
        ) : (
          <div className="library-empty">
            <p className="h3">{active === "liked" ? "No liked works yet" : active === "saved" ? "No saved works yet" : "This folder is empty"}</p>
            <p className="muted">{canManage ? "Browse works and save or like something to find it here." : "Sign in to save works and keep your library."}</p>
            <Link className="btn btn-sm" href="/discover">Browse works</Link>
            {canManage && active === "saved" && <button type="button" className="btn-ghost" onClick={() => setCreating(true)}>Create a folder</button>}
          </div>
        )}
        </>}
      </div>
    </section>
  );
}
