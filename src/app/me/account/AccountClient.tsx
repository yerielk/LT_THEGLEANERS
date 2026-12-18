"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useRouter } from "next/navigation";
import { Camera, Check, ImageIcon, Minus, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { Avatar } from "@/components/Avatar";
import { ApiKeys } from "@/components/ApiKeys";
import type { ProfileView } from "@/lib/services/profile";

const HANDLE = /^[a-z0-9_]{3,20}$/;
const RING = 240;   // the round frame in the crop stage, in CSS pixels
const OUT = 512;    // the stored square

async function call(input: string, init?: RequestInit) {
  const res = await fetch(input, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
  return body;
}

export function AccountClient({ initial, mcpOAuthUrl = null }: { initial: ProfileView; mcpOAuthUrl?: string | null }) {
  const router = useRouter();
  const [profile, setProfile] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [handle, setHandle] = useState(initial.handle ?? "");
  const [bio, setBio] = useState(initial.bio ?? "");
  const [handleState, setHandleState] = useState<"idle" | "ok" | "taken" | "bad">("idle");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [menu, setMenu] = useState(false);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const dirty = name.trim() !== profile.name || handle.trim().toLowerCase() !== (profile.handle ?? "") || bio.trim() !== (profile.bio ?? "");

  useEffect(() => {
    const value = handle.trim().toLowerCase();
    if (!value || value === profile.handle) { setHandleState("idle"); return; }
    if (!HANDLE.test(value)) { setHandleState("bad"); return; }
    const timer = window.setTimeout(() => {
      call(`/api/me/profile?handle=${encodeURIComponent(value)}`).then((b) => setHandleState(b.available ? "ok" : "taken")).catch(() => setHandleState("idle"));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [handle, profile.handle]);

  useEffect(() => {
    if (!menu) return;
    const close = (event: MouseEvent) => { if (!(event.target as HTMLElement).closest(".avatar-edit")) setMenu(false); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menu]);

  async function save() {
    setBusy(true); setStatus(null);
    try {
      const next = await call("/api/me/profile", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, handle: handle.trim().toLowerCase(), bio }) });
      setProfile(next); setName(next.name); setHandle(next.handle ?? ""); setBio(next.bio ?? "");
      setStatus({ tone: "ok", text: "저장했어요." });
      router.refresh();
    } catch (e) { setStatus({ tone: "error", text: (e as Error).message }); }
    finally { setBusy(false); }
  }

  function reset() { setName(profile.name); setHandle(profile.handle ?? ""); setBio(profile.bio ?? ""); setStatus(null); }

  async function uploadAvatar(blob: Blob) {
    setBusy(true); setStatus(null);
    try {
      const next = await call("/api/me/avatar", { method: "PUT", headers: { "content-type": blob.type || "image/webp" }, body: blob });
      setProfile(next); setCropSrc(null); router.refresh();
    } catch (e) { setStatus({ tone: "error", text: (e as Error).message }); }
    finally { setBusy(false); }
  }

  async function removeAvatar() {
    setMenu(false); setBusy(true); setStatus(null);
    try { setProfile(await call("/api/me/avatar", { method: "DELETE" })); router.refresh(); }
    catch (e) { setStatus({ tone: "error", text: (e as Error).message }); }
    finally { setBusy(false); }
  }

  function pickFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { setStatus({ tone: "error", text: "사진은 20MB보다 작은 파일로 골라 주세요." }); return; }
    setCropSrc(URL.createObjectURL(file));
  }

  const joined = new Date(profile.createdAt).toLocaleDateString("ko-KR");

  return (
    <div className="wrap account">
      <header className="account-head">
        <h1 className="display">Account.</h1>
      </header>
      <div className="account-grid">
        <aside className="account-id">
          <div className="avatar-edit">
            <Avatar src={profile.avatarUrl} size={160} label={`${profile.name} 프로필 사진`} />
            <button type="button" className={`avatar-cam${menu ? " on" : ""}`} aria-label="프로필 사진 바꾸기" aria-expanded={menu} title="프로필 사진 바꾸기" onClick={() => setMenu((v) => !v)} disabled={busy}>
              <Camera size={18} strokeWidth={1.6} aria-hidden />
            </button>
            {menu && (
              <div className="avatar-menu" role="menu">
                <button type="button" role="menuitem" aria-label="사진 고르기" title="사진 고르기" onClick={() => { setMenu(false); fileRef.current?.click(); }}><ImageIcon size={20} strokeWidth={1.6} aria-hidden /></button>
                {profile.avatarUrl && <button type="button" role="menuitem" className="danger" aria-label="사진 지우기" title="사진 지우기" onClick={() => void removeAvatar()}><Trash2 size={20} strokeWidth={1.6} aria-hidden /></button>}
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/heic" hidden onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
          <p className="account-name">{profile.name}</p>
          {profile.handle && <p className="account-handle">@{profile.handle}</p>}
          <p className="account-meta">{profile.signInLabel}으로 로그인했어요<br />{joined}부터 함께했어요</p>
          <button type="button" className="btn-ghost" onClick={async () => { await authClient.signOut(); router.push("/"); router.refresh(); }}>로그아웃</button>
        </aside>

        <form className="account-form" onSubmit={(e) => { e.preventDefault(); if (dirty && handleState !== "taken" && handleState !== "bad") void save(); }}>
          <label className="field">
            <span className="field-label">에디터 이름</span>
            <input className="field-input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            <span className="field-hint">큐레이션에 &quot;Curated by {name.trim() || profile.name}&quot;으로 보여요</span>
          </label>
          <label className="field">
            <span className="field-label">에디터 아이디</span>
            <span className="field-input field-prefixed"><span aria-hidden>@</span><input value={handle} maxLength={20} placeholder="yeeun_reads" autoCapitalize="none" spellCheck={false} onChange={(e) => setHandle(e.target.value)} /></span>
            <span className={`field-hint${handleState === "ok" ? " ok" : handleState === "taken" || handleState === "bad" ? " bad" : ""}`}>
              {handleState === "ok" ? "쓸 수 있는 아이디예요" : handleState === "taken" ? "이미 쓰고 있는 아이디예요" : handleState === "bad" ? "영문 소문자, 숫자, 밑줄로 3~20자예요" : "영문 소문자, 숫자, 밑줄로 3~20자"}
            </span>
          </label>
          <label className="field">
            <span className="field-label">소개 한 줄</span>
            <input className="field-input" value={bio} maxLength={80} placeholder="어떤 작품을 모으는지 한 줄로 적어 주세요" onChange={(e) => setBio(e.target.value)} />
          </label>
          <div className="account-actions">
            <button type="submit" className="btn" disabled={busy || !dirty || handleState === "taken" || handleState === "bad"}>저장</button>
            {dirty && <button type="button" className="btn-ghost" onClick={reset}>취소</button>}
            {status && <span className={`account-status${status.tone === "error" ? " error" : ""}`} role="status">{status.text}</span>}
          </div>
        </form>

        <div className="account-keys"><ApiKeys oauthUrl={mcpOAuthUrl} /></div>
      </div>
      {cropSrc && <AvatarCropper src={cropSrc} busy={busy} onCancel={() => { URL.revokeObjectURL(cropSrc); setCropSrc(null); }} onDone={(blob) => void uploadAvatar(blob)} />}
    </div>
  );
}

/** Drag to place, zoom and rotate inside a round frame, then export a 512px square. */
function AvatarCropper({ src, busy, onCancel, onDone }: { src: string; busy: boolean; onCancel: () => void; onDone: (blob: Blob) => void }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [turn, setTurn] = useState(0);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    const image = new Image();
    image.onload = () => setImg(image);
    image.src = src;
  }, [src]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const sideways = turn % 180 !== 0;
  const w = img ? (sideways ? img.naturalHeight : img.naturalWidth) : 1;
  const h = img ? (sideways ? img.naturalWidth : img.naturalHeight) : 1;
  const base = RING / Math.min(w, h);
  const scale = base * zoom;

  function onDown(e: ReactPointerEvent<HTMLDivElement>) {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  }
  function onMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    setOffset({ x: drag.current.ox + e.clientX - drag.current.x, y: drag.current.oy + e.clientY - drag.current.y });
  }

  function exportSquare() {
    if (!img) return;
    const canvas = document.createElement("canvas");
    canvas.width = OUT; canvas.height = OUT;
    const ctx = canvas.getContext("2d")!;
    const k = OUT / RING;
    ctx.translate(OUT / 2 + offset.x * k, OUT / 2 + offset.y * k);
    ctx.rotate((turn * Math.PI) / 180);
    ctx.scale(scale * k, scale * k);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    canvas.toBlob((blob) => { if (blob) onDone(blob); }, "image/webp", 0.9);
  }

  return (
    <div className="cropper" role="dialog" aria-modal="true" aria-label="프로필 사진 맞추기">
      <div className="cropper-panel">
        <div className="cropper-stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
          {img && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt="" draggable={false} style={{ width: img.naturalWidth, height: img.naturalHeight, transform: `translate(${offset.x}px, ${offset.y}px) rotate(${turn}deg) scale(${scale}) translate(-50%, -50%)` }} />
          )}
          <span className="cropper-ring" aria-hidden />
        </div>
        <div className="cropper-tools">
          <button type="button" aria-label="작게" title="작게" onClick={() => setZoom((z) => Math.max(1, +(z - .1).toFixed(2)))}><Minus size={18} strokeWidth={1.6} aria-hidden /></button>
          <input type="range" min={1} max={3} step={0.01} value={zoom} aria-label="확대" onChange={(e) => setZoom(Number(e.target.value))} />
          <button type="button" aria-label="크게" title="크게" onClick={() => setZoom((z) => Math.min(3, +(z + .1).toFixed(2)))}><Plus size={18} strokeWidth={1.6} aria-hidden /></button>
          <span className="cropper-sep" aria-hidden />
          <button type="button" aria-label="돌리기" title="돌리기" onClick={() => setTurn((t) => (t + 270) % 360)}><RotateCcw size={18} strokeWidth={1.6} aria-hidden /></button>
          <button type="button" aria-label="취소" title="취소" onClick={onCancel}><X size={18} strokeWidth={1.6} aria-hidden /></button>
          <button type="button" className="cropper-ok" aria-label="이 사진으로" title="이 사진으로" disabled={!img || busy} onClick={exportSquare}><Check size={18} strokeWidth={2} aria-hidden /></button>
        </div>
      </div>
    </div>
  );
}
