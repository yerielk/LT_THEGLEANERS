"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DEFAULT_SLIDE_OPTIONS, SLIDE_RATIOS, slidePlan, slideQuery, type SlideCompose, type SlideLayout, type SlideOptions, type SlideRatio, type SlideTheme } from "@/lib/curation/slide-plan";
import { storedZip } from "@/lib/zip";
import { Check, Download, Link2, Share } from "lucide-react";

/**
 * Share a curation. "링크 복사" copies the address (a pasted link shows the cover as its preview, from the page's Open
 * Graph tags). "이미지로 공유" saves the cover, or the cover and its works as a carousel, as pictures for Instagram,
 * blogs and chats: on a phone they go to the share sheet, on a computer they download. Websites cannot post to
 * Instagram for someone, so the person posts the pictures themselves. The trigger is the export icon beside like and save.
 */
export function ShareCuration({ id, title, isDraft, works }: { id: string; title: string; isDraft: boolean; works: number }) {
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const wrap = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !wrap.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [menu]);

  async function copyLink() {
    setMenu(false);
    try { await navigator.clipboard.writeText(window.location.href.split(/[?#]/)[0]); setCopied("copied"); } catch { setCopied("failed"); }
    setTimeout(() => setCopied("idle"), 2400);
  }

  return (
    <span className="share-menu" ref={wrap}>
      <button type="button" data-tour="curation-share" className={`icon-action${copied !== "idle" ? " show-tip" : ""}`} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}
        aria-label={copied === "idle" ? "공유" : undefined} data-tip={copied === "copied" ? (isDraft ? "복사됨 (비공개)" : "링크 복사됨") : copied === "failed" ? "복사 실패" : "공유"}>
        {copied === "copied" ? <Check size={18} strokeWidth={1.7} aria-hidden /> : <Share size={18} strokeWidth={1.7} aria-hidden />}
      </button>
      {menu && (
        <span className="share-menu-pop" role="menu">
          <button type="button" role="menuitem" onClick={copyLink}>
            <Icon><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></Icon>
            <span><b>링크 복사</b><small>{isDraft ? "비공개 초안이라 다른 사람에게는 열리지 않아요" : "붙여 넣으면 표지가 미리보기로 떠요"}</small></span>
          </button>
          <button type="button" role="menuitem" onClick={() => { setMenu(false); setDialog(true); }}>
            <Icon><rect x="4" y="4" width="16" height="16" rx="1" /><path d="M4 16l5-5 4 4 2-2 5 5" /><circle cx="15.5" cy="8.5" r="1.3" /></Icon>
            <span><b>이미지로 공유</b><small>표지나 슬라이드를 인스타그램, 블로그에 올릴 이미지로 만들어요</small></span>
          </button>
        </span>
      )}
      {dialog && <ShareImages id={id} title={title} canLink={!isDraft} works={works} onClose={() => setDialog(false)} onCopy={copyLink} />}
    </span>
  );
}

function Icon({ children, size = 20 }: { children: ReactNode; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>;
}

/** Outline shapes over a label, as in a camera's ratio picker. */
function Shape({ w, h, children }: { w: number; h: number; children?: ReactNode }) {
  return (
    <svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x={22 - w / 2} y={22 - h / 2} width={w} height={h} rx={3.5} />{children}
    </svg>
  );
}

const COMPOSE: { id: SlideCompose; label: string; icon: ReactNode }[] = [
  { id: "cover", label: "표지만", icon: <Shape w={27} h={34}><path d="M14 15h12" /></Shape> },
  { id: "works", label: "표지와 작품", icon: <svg width="44" height="44" viewBox="0 0 44 44" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M33 9.5h2.5a2 2 0 0 1 2 2v21a2 2 0 0 1-2 2H33" /><rect x="7" y="7" width="23" height="30" rx="3.5" /></svg> },
  { id: "list", label: "목록 한 장", icon: <Shape w={27} h={34}><path d="M14 14h16M14 21h16M14 28h16" /></Shape> },
];
const RATIOS: { id: SlideRatio; label: string; use: string; icon: ReactNode }[] = [
  { id: "1x1", label: "1:1", use: "정사각", icon: <Shape w={30} h={30} /> },
  { id: "4x5", label: "4:5", use: "피드", icon: <Shape w={27} h={34} /> },
  { id: "9x16", label: "9:16", use: "스토리", icon: <Shape w={21} h={37} /> },
  { id: "blog", label: "1.91:1", use: "블로그", icon: <Shape w={38} h={20} /> },
];
const LAYOUTS: { id: SlideLayout; label: string; icon: ReactNode }[] = [
  { id: "plate", label: "사진 크게", icon: <Shape w={27} h={34}><rect x="14" y="10" width="16" height="17" rx="1" /><path d="M14 32h10" /></Shape> },
  { id: "note", label: "사진과 글", icon: <Shape w={27} h={34}><rect x="13" y="10" width="8" height="10" rx="1" /><path d="M13 26h18M13 31h12" /></Shape> },
  { id: "list", label: "목록", icon: <Shape w={27} h={34}><path d="M13 13h4M20 13h11M13 21h4M20 21h11M13 29h4M20 29h11" /></Shape> },
];
const THEMES: { id: SlideTheme; label: string; icon: ReactNode }[] = [
  { id: "light", label: "밝게", icon: <Icon size={24}><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" /></Icon> },
  { id: "dark", label: "어둡게", icon: <Icon size={24}><path d="M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5z" /></Icon> },
];

function Options<T extends string>({ items, value, onPick, sub }: { items: { id: T; label: string; icon: ReactNode }[]; value: T; onPick: (v: T) => void; sub?: (id: T) => string | undefined }) {
  return (
    <div className="share-opts" role="radiogroup">
      {items.map((it) => (
        <button key={it.id} type="button" role="radio" aria-checked={value === it.id} className={value === it.id ? "on" : ""} onClick={() => onPick(it.id)}>
          {it.icon}<span>{it.label}</span>{sub?.(it.id) ? <small>{sub(it.id)}</small> : null}
        </button>
      ))}
    </div>
  );
}

function Toggle({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="share-images-row">
      <span>{label}<small>{hint}</small></span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className={`share-toggle${on ? " on" : ""}`} onClick={() => onChange(!on)} />
    </div>
  );
}

type Tab = "compose" | "ratio" | "layout";

function ShareImages({ id, title, canLink, works, onClose, onCopy }: { id: string; title: string; canLink: boolean; works: number; onClose: () => void; onCopy: () => void }) {
  const [o, setO] = useState<SlideOptions>(DEFAULT_SLIDE_OPTIONS);
  const [current, setCurrent] = useState(0);
  const [tab, setTab] = useState<Tab>("ratio");
  const [pics, setPics] = useState<Record<string, string>>({});
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const blobs = useRef(new Map<string, Promise<Blob>>());

  const plan = useMemo(() => slidePlan(works, o, canLink), [works, o, canLink]);
  const query = slideQuery(o);
  const url = (n: number) => `/api/curations/${id}/slides/${n}?${query}`;
  const { width, height } = SLIDE_RATIOS[o.ratio];
  const set = (patch: Partial<SlideOptions>) => { setO((prev) => ({ ...prev, ...patch })); setCurrent(0); };

  // draw every picture as soon as the choice settles, so sharing needs no wait (a phone's share sheet must open right after the tap)
  useEffect(() => {
    const timer = setTimeout(() => {
      plan.forEach((_, n) => {
        const key = url(n);
        if (blobs.current.has(key)) return;
        const p = fetch(key).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); });
        blobs.current.set(key, p);
        p.then((b) => setPics((m) => ({ ...m, [key]: URL.createObjectURL(b) }))).catch(() => blobs.current.delete(key));
      });
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, plan.length]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", esc); document.body.style.overflow = overflow; };
  }, [onClose]);

  const phone = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

  async function save() {
    setState("busy");
    try {
      const all = await Promise.all(plan.map((_, n) => blobs.current.get(url(n)) ?? fetch(url(n)).then((r) => { if (!r.ok) throw new Error(); return r.blob(); })));
      const base = (title || "lecta").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 60) || "lecta";
      const files = all.map((b, n) => new File([b], `${base} ${String(n + 1).padStart(2, "0")}.png`, { type: "image/png" }));
      if (phone && navigator.canShare?.({ files })) {
        try { await navigator.share({ files, title }); } catch (e) { if ((e as Error)?.name !== "AbortError") throw e; }
      } else {
        const blob = files.length === 1 ? files[0] : await storedZip(files.map((f) => ({ name: f.name, data: f })));
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = files.length === 1 ? files[0].name : `${base}.zip`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  const pic = (n: number) => pics[url(n)];
  const groups: { id: Tab; label: string; body: ReactNode }[] = [
    { id: "compose", label: "구성", body: <Options items={COMPOSE} value={o.compose} onPick={(compose) => set({ compose })} sub={(c) => `${slidePlan(works, { ...o, compose: c }, canLink).length}장`} /> },
    { id: "ratio", label: "크기", body: <Options items={RATIOS} value={o.ratio} onPick={(ratio) => set({ ratio })} sub={(r) => RATIOS.find((x) => x.id === r)?.use} /> },
    ...(o.compose === "works" ? [{ id: "layout" as Tab, label: "작품 장", body: <Options items={LAYOUTS} value={o.layout} onPick={(layout) => set({ layout })} /> }] : []),
  ];
  const strip = (className: string) => (
    <div className={className}>
      {plan.map((_, n) => (
        <button key={`${query}-${n}`} type="button" className={n === current ? "on" : ""} style={{ aspectRatio: `${width} / ${height}` }} onClick={() => setCurrent(n)} aria-label={`${n + 1}번째 이미지 보기`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {pic(n) ? <img src={pic(n)} alt="" /> : null}
        </button>
      ))}
    </div>
  );
  const shownTab = groups.some((g) => g.id === tab) ? tab : "ratio";

  return (
    <div className="share-images" role="dialog" aria-modal="true" aria-label="이미지로 공유" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="share-images-box">
        <div className="share-images-preview">
          <div className="share-images-head"><span>Preview</span><span className="caption">{`${current + 1} / ${plan.length}   ${width} x ${height}`}</span></div>
          <div className="share-images-main" style={{ aspectRatio: `${width} / ${height}` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {pic(current) ? <img src={pic(current)} alt={`${current + 1}번째 이미지`} /> : <span className="caption">그리는 중</span>}
          </div>
          {strip("share-images-strip")}
        </div>
        <div className="share-images-options">
          <div className="share-images-head"><b>이미지로 공유</b><button type="button" className="text-btn" onClick={onClose}>닫기</button></div>
          {strip("share-images-strip share-images-strip-phone")}
          <div className="share-images-tabs" role="tablist">
            {groups.map((g) => <button key={g.id} type="button" role="tab" aria-selected={shownTab === g.id} className={shownTab === g.id ? "on" : ""} onClick={() => setTab(g.id)}>{g.label}</button>)}
          </div>
          {groups.map((g) => (
            <div key={g.id} className="share-images-group" data-shown={shownTab === g.id}>
              <span className="share-images-label">{g.label}</span>
              {g.body}
            </div>
          ))}
          <div className="share-images-rows">
            <div className="share-images-row">
              <span>배경<small>표지와 같게</small></span>
              <span className="share-opts share-opts-small" role="radiogroup">
                {THEMES.map((t) => <button key={t.id} type="button" role="radio" aria-checked={o.theme === t.id} aria-label={t.label} title={t.label} className={o.theme === t.id ? "on" : ""} onClick={() => set({ theme: t.id })}>{t.icon}</button>)}
              </span>
            </div>
            {canLink && <Toggle label="링크 장" hint="마지막에 주소 넣기" on={o.link} onChange={(link) => set({ link })} />}
            {o.compose === "works" && o.layout !== "list" && <Toggle label="메모" hint="작품별 메모 넣기" on={o.notes} onChange={(notes) => set({ notes })} />}
          </div>
          <div className="share-images-actions">
            <button type="button" className="btn" disabled={state === "busy"} onClick={save}>
              {phone ? <Share size={17} strokeWidth={1.7} aria-hidden /> : <Download size={17} strokeWidth={1.7} aria-hidden />}
              {state === "busy" ? "준비하는 중" : phone ? `이미지 ${plan.length}장 공유` : `이미지 ${plan.length}장 저장`}
            </button>
            {canLink && <button type="button" className="btn btn-soft" onClick={onCopy}><Link2 size={17} strokeWidth={1.7} aria-hidden />링크 복사</button>}
            <span className="caption" role="status">{state === "failed" ? "이미지를 만들지 못했어요. 다시 눌러 주세요." : `PNG ${plan.length}장, ${width} x ${height}`}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
