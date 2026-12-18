"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bookmark, Check, Folder } from "lucide-react";

type TargetType = "WORK" | "CURATION";
type ShelfOption = { id: string; name: string; isDefault: boolean };

export function SaveControl({ targetType, targetId, initialSaved, canSave, className, children, label = "Save", savedLabel = "Saved", allowMove = false, menuWhenSaved = false, onSavedChange, ariaLabel, tip }: {
  targetType: TargetType; targetId: string; initialSaved: boolean; canSave: boolean;
  className: string; children?: ReactNode; label?: string; savedLabel?: string;
  allowMove?: boolean;
  /** A saved click opens the folder menu (move or 보관 해제) instead of removing at once, for icon bars with no room for a separate move button. */
  menuWhenSaved?: boolean;
  onSavedChange?: (saved: boolean) => void;
  /** For icon-only buttons: an accessible name and a hover caption (data-tip), given the saved state. */
  ariaLabel?: (saved: boolean) => string;
  tip?: (saved: boolean) => string;
}) {
  const [saved, setSaved] = useState(initialSaved);
  const [shelves, setShelves] = useState<ShelfOption[] | null>(null);
  const [savedCollectionIds, setSavedCollectionIds] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const rootRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => setSaved(initialSaved), [initialSaved]);
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  async function showFolders(force = false) {
    setStatus("");
    if (!canSave) { setStatus("로그인하면 보관함을 사용할 수 있어요."); return; }
    if (saved && !force && !menuWhenSaved) { await removeSaved(); return; }
    const nextOpen = !open;
    setOpen(nextOpen);
    if (!nextOpen || shelves) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ targetType, targetId });
      const response = await fetch(`/api/me/collections?${params}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? "폴더 목록을 불러오지 못했어요.");
      const nextShelves: ShelfOption[] = body.shelves ?? [];
      setShelves(nextShelves);
      setSavedCollectionIds(body.savedCollectionIds ?? []);
      const defaultFolder = nextShelves.find((shelf) => shelf.isDefault);
      if (!saved && !nextShelves.some((shelf) => !shelf.isDefault) && defaultFolder) {
        setOpen(false);
        await chooseShelf(defaultFolder);
      } else if (!nextShelves.length) {
        setOpen(false);
        await saveToDefault();
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "폴더 목록을 불러오지 못했어요.");
    } finally { setLoading(false); }
  }

  async function chooseShelf(shelf: ShelfOption) {
    const alreadyHere = savedCollectionIds.includes(shelf.id);
    setBusyId(shelf.id);
    setStatus("");
    try {
      const response = await fetch("/api/me/saves", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ targetType, targetId, action: saved ? "move" : "save", collectionId: shelf.id }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? "보관하지 못했어요.");
      setSaved(true);
      setSavedCollectionIds(body.collectionIds ?? (alreadyHere ? savedCollectionIds : [...savedCollectionIds, shelf.id]));
      onSavedChange?.(true);
      setOpen(false);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "보관하지 못했어요.");
    } finally { setBusyId(null); }
  }

  async function saveToDefault() {
    setBusyId("default");
    setStatus("");
    try {
      const response = await fetch("/api/me/saves", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ targetType, targetId, action: "save" }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? "Could not save this work.");
      setSaved(true);
      setSavedCollectionIds(body.collectionIds ?? []);
      onSavedChange?.(true);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not save this work.");
    } finally { setBusyId(null); }
  }

  async function removeSaved() {
    setBusyId("remove");
    setStatus("");
    try {
      const response = await fetch("/api/me/saves", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ targetType, targetId, action: "remove" }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? "보관 해제에 실패했어요.");
      setSaved(false);
      setSavedCollectionIds([]);
      onSavedChange?.(false);
      setOpen(false);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "보관 해제에 실패했어요.");
    } finally { setBusyId(null); }
  }

  return (
    <span ref={rootRef} className="save-control">
      <button type="button" className={className} aria-pressed={saved} aria-label={ariaLabel?.(saved)} data-tip={tip?.(saved)} aria-expanded={open} disabled={busyId !== null || loading} onClick={(event) => { event.preventDefault(); event.stopPropagation(); void showFolders(); }}>
        {children ?? <><Bookmark size={16} aria-hidden />{saved ? savedLabel : label}</>}
      </button>
      {saved && allowMove && <button type="button" className="save-control-move" aria-label="Move to a folder" title="Move to a folder" aria-expanded={open} disabled={busyId !== null || loading} onClick={(event) => { event.preventDefault(); event.stopPropagation(); void showFolders(true); }}><Folder size={15} aria-hidden /></button>}
      {open && <div className="save-folder-menu" role="menu" aria-label="저장할 폴더">
        <span className="save-folder-menu-title">{saved ? "폴더 이동 또는 보관 해제" : "저장할 폴더"}</span>
        {loading && <span className="save-folder-message">폴더를 불러오는 중…</span>}
        {!loading && shelves?.map((shelf) => {
          const active = savedCollectionIds.includes(shelf.id);
          return <button key={shelf.id} type="button" className="save-folder-option" role="menuitem" disabled={busyId !== null || (saved && active)} onClick={() => void chooseShelf(shelf)}>
            <Folder size={15} aria-hidden />
            <span>{shelf.name}{shelf.isDefault ? " / 기본" : ""}</span>
            {active && <Check size={15} aria-label="현재 폴더" />}
            {!active && saved && <small>이동</small>}
          </button>;
        })}
        {!loading && !shelves?.length && <span className="save-folder-message">사용할 폴더가 없어요.</span>}
        {saved && <button type="button" className="save-folder-remove" role="menuitem" disabled={busyId !== null} onClick={() => void removeSaved()}>보관 해제</button>}
        {status && <span className="save-folder-message" role="status">{status}</span>}
      </div>}
      {!open && status && <span className="save-control-status" role="status">{status}</span>}
    </span>
  );
}
