import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { Fragment, isValidElement, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { getDb } from "../db";
import { curationAssets } from "../schema";
import { curationView } from "./view";
import { coverTheme } from "./cover-theme";
import { googleFont, type Font } from "./og";
import { SLIDE_RATIOS, slidePlan, type Slide, type SlideOptions } from "./slide-plan";
import type { CurationDocument, CurationItem } from "./document";
import type { ExhibitionView } from "../services/exhibitions";

/**
 * The pictures "이미지로 공유" saves, drawn after the reviewed mockup (lecta-improvements/share-export-v1): the Search
 * cover (a quiet search field, the title typed in, a caret in the curation's colour), a page per work (big picture, or
 * picture with the curator's note), one list of the works, and a closing page with the address.
 * Titles: Hahmlet with Bagnard for Latin. Labels: DINish. Names: Karrik with Noto Sans KR.
 * A story (9:16) keeps everything inside the part Instagram does not cover.
 */

type Pic = { uri: string; w: number; h: number };

async function picture(src: string | undefined | null, exhibitionId: string, max = 1100): Promise<Pic | null> {
  if (!src) return null;
  try {
    let bytes: Buffer | null = null;
    const asset = src.match(/^\/api\/curation-assets\/([a-zA-Z0-9_-]+)$/)?.[1];
    if (asset) {
      const [row] = await getDb().select().from(curationAssets).where(eq(curationAssets.id, asset));
      if (row && row.exhibitionId === exhibitionId) bytes = Buffer.from(row.data, "base64");
    } else if (/^\/curation\/scenes\/[a-zA-Z0-9_-]+\.(?:webp|jpe?g|png)$/.test(src)) {
      bytes = await readFile(path.join(process.cwd(), "public", src));
    } else if (/^https:\/\//i.test(src)) {
      const res = await fetch(src, { signal: AbortSignal.timeout(5000), redirect: "follow" });
      if (res.ok && /^image\//.test(res.headers.get("content-type") ?? "")) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length <= 8 * 1024 * 1024) bytes = buf;
      }
    }
    if (!bytes) return null;
    const { data, info } = await sharp(bytes).resize({ width: max, height: max, fit: "inside", withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
    return { uri: `data:image/png;base64,${data.toString("base64")}`, w: info.width, h: info.height };
  } catch {
    return null;
  }
}

function fit(p: Pic, boxW: number, boxH: number) {
  const s = Math.min(boxW / p.w, boxH / p.h);
  return { width: Math.max(1, Math.round(p.w * s)), height: Math.max(1, Math.round(p.h * s)) };
}

const LOCAL_FONTS: { file: string; name: string; weight: 400 | 700 }[] = [
  { file: "Bagnard.otf", name: "Bagnard", weight: 400 },
  { file: "DINish-Regular.ttf", name: "DINish", weight: 400 },
  { file: "DINish-Bold.ttf", name: "DINish", weight: 700 },
  { file: "Karrik-Regular.ttf", name: "Karrik", weight: 400 },
];
let localFonts: Promise<Font[]> | null = null;
function loadLocalFonts(): Promise<Font[]> {
  localFonts ??= Promise.all(LOCAL_FONTS.map(async (f): Promise<Font | null> => {
    try {
      const buf = await readFile(path.join(process.cwd(), "public", "fonts", f.file));
      return { name: f.name, data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, weight: f.weight, style: "normal" };
    } catch { return null; }
  })).then((list) => list.filter((x): x is Font => !!x));
  return localFonts!;
}

const plain = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/[#*_>`]/g, "").replace(/\s+/g, " ").trim();
const clip = (s: string, n: number) => ([...s].length > n ? [...s].slice(0, n - 1).join("").trimEnd() + "…" : s);
const two = (n: number) => String(n).padStart(2, "0");
const width = (s: string) => [...s].reduce((sum, c) => sum + (/[ㄱ-힣]/.test(c) ? 1.7 : 1), 0);

export function itemNote(item: CurationItem): string {
  return clip(plain(item.reason || item.note || ""), 110);
}

const TITLE = `"Bagnard", "Hahmlet"`;
const DIN = `"DINish"`;
const NAME = `"Karrik", "Noto Sans KR"`;
const TEXT = `"Noto Sans KR"`;

interface Ctx {
  doc: CurationDocument; o: SlideOptions; pos: number; total: number; url: string; accent: string;
  W: number; H: number; /** the box everything sits in: the whole picture, or a story's safe part */ top: number; h: number;
  fg: string; wk: string; hr: string; bg: string; pad: number; u: number; square: boolean; wide: boolean;
}

/** u is 1% of the width, the mockup's cqw. */
const din = (c: Ctx, size: number, color = c.wk): CSSProperties => ({ display: "flex", fontFamily: DIN, fontSize: size * c.u, letterSpacing: size * c.u * 0.16, textTransform: "uppercase", color });
const at = (style: CSSProperties): CSSProperties => ({ position: "absolute", display: "flex", ...style });
const bottomOf = (c: Ctx) => c.H - c.top - c.h;

function shell(c: Ctx, children: ReactNode) {
  // Satori lays a fragment out as a box of its own, so its children go straight into the page
  const kids = isValidElement<{ children?: ReactNode }>(children) && children.type === Fragment ? children.props.children : children;
  return <div style={{ display: "flex", position: "relative", width: c.W, height: c.H, background: c.bg, color: c.fg }}>{kids}</div>;
}

function lens(c: Ctx, size: number) {
  const s = size * c.u;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c.fg} strokeWidth={1.6} strokeLinecap="round">
      <circle cx="10.5" cy="10.5" r="6" /><path d="M15 15l5 5" />
    </svg>
  );
}

function head(c: Ctx) {
  return (
    <div style={at({ left: c.pad, right: c.pad, top: c.top + (c.wide ? 4 : 6) * c.u, justifyContent: "space-between" })}>
      <div style={din(c, c.wide ? 1.4 : 2.1)}>Lecta</div>
      <div style={{ ...din(c, c.wide ? 1.4 : 2.1), maxWidth: c.W * 0.5, overflow: "hidden", whiteSpace: "nowrap" }}>{clip(c.doc.title, 30)}</div>
      <div style={{ display: "flex", gap: 8 }}><div style={{ ...din(c, c.wide ? 1.4 : 2.1, c.fg), fontWeight: 700 }}>{two(c.pos)}</div><div style={din(c, c.wide ? 1.4 : 2.1)}>{`/ ${two(c.total)}`}</div></div>
    </div>
  );
}

function curator(c: Ctx, bottom: number) {
  if (!c.doc.curator) return null;
  const k = c.wide ? 0.6 : 1;
  return (
    <div style={at({ left: c.pad, bottom, alignItems: "baseline" })}>
      <div style={{ ...din(c, 2.2 * k), marginRight: 1.6 * c.u * k }}>Curated by</div>
      <div style={{ display: "flex", fontFamily: NAME, fontSize: 2.9 * c.u * k, color: c.fg }}>{c.doc.curator}</div>
    </div>
  );
}

function titleFs(title: string) {
  const len = width(title);
  return len <= 4 ? 24 : len <= 14 ? 17 : len <= 24 ? 15 : len <= 40 ? 11 : 8.6;
}

/** The title as words, so lines break between words and the caret can sit after the last one. */
function typed(c: Ctx, title: string, fs: number, withCaret: boolean) {
  const words = title.split(/\s+/).filter(Boolean);
  const px = fs * c.u;
  return words.map((w, i) => (
    <span key={i} style={{ display: "flex", marginRight: i < words.length - 1 ? px * 0.24 : 0 }}>
      {w}
      {withCaret && i === words.length - 1 ? <span style={{ display: "flex", width: Math.max(2, px * 0.05), height: px * 0.92, background: c.accent, marginLeft: px * 0.07, marginTop: px * 0.12 }} /> : null}
    </span>
  ));
}

function searchField(c: Ctx) {
  return (
    <div style={at({ left: c.pad, right: c.pad, top: c.top + c.pad, height: (c.wide ? 6 : 11) * c.u, borderBottom: `${Math.max(2, 0.3 * c.u)}px solid ${c.fg}`, alignItems: "center", gap: 2.4 * c.u })}>
      {lens(c, c.wide ? 3 : 4.2)}<div style={din(c, c.wide ? 1.8 : 2.4)}>Lecta</div>
    </div>
  );
}

function cover(c: Ctx, photo: Pic | null) {
  const n = c.doc.items.length;
  const fs = c.wide ? Math.min(9, titleFs(c.doc.title) * 0.6) : titleFs(c.doc.title);
  const bottom = bottomOf(c);
  const titleStyle: CSSProperties = { flexWrap: "wrap", fontFamily: TITLE, fontSize: fs * c.u, lineHeight: 1.14, letterSpacing: -0.04 * fs * c.u };
  if (photo) {
    const s = Math.max(c.W / photo.w, c.H / photo.h);
    const lit: Ctx = { ...c, fg: "#ffffff", wk: "rgba(255,255,255,.82)", hr: "rgba(255,255,255,.4)" };
    return shell(c, <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo.uri} alt="" width={Math.round(photo.w * s)} height={Math.round(photo.h * s)} style={{ position: "absolute", left: Math.round((c.W - photo.w * s) / 2), top: Math.round((c.H - photo.h * s) / 2) }} />
      <div style={at({ left: 0, top: 0, width: c.W, height: c.H, background: "rgba(10,10,10,.26)" })} />
      {searchField(lit)}
      <div style={at({ left: c.pad, right: c.pad, bottom: bottom + c.pad + (c.wide ? 6 : 11) * c.u, color: "#fff", ...titleStyle })}>{typed(lit, c.doc.title, fs, true)}</div>
      {curator(lit, bottom + c.pad)}
    </>);
  }
  return shell(c, <>
    {searchField(c)}
    <div style={at({ left: c.pad, right: c.wide ? 30 * c.u : c.pad, top: c.top + (c.wide ? 16 : 26) * c.u, ...titleStyle })}>{typed(c, c.doc.title, fs, true)}</div>
    <div style={at({ left: c.pad, right: c.pad, bottom: bottom + c.pad + (c.wide ? 4 : 6.5) * c.u, justifyContent: "space-between", borderTop: `1px solid ${c.hr}`, paddingTop: (c.wide ? 1.6 : 2.6) * c.u })}>
      <div style={din(c, c.wide ? 1.4 : 2.2)}>Curation</div>
      <div style={{ display: "flex", gap: 0.8 * c.u }}><div style={{ ...din(c, c.wide ? 1.4 : 2.2, c.fg), fontWeight: 700 }}>{String(n)}</div><div style={din(c, c.wide ? 1.4 : 2.2)}>{n === 1 ? "work" : "works"}</div></div>
    </div>
    {curator(c, bottom + c.pad)}
  </>);
}

function workLine(item: CurationItem, index: number) {
  return `${two(index + 1)} / ${[item.medium, item.year].filter(Boolean).join(" ")}`;
}

function plate(c: Ctx, item: CurationItem, index: number, pic: Pic | null) {
  const bottom = bottomOf(c);
  const note = c.o.notes ? itemNote(item) : "";
  if (c.wide) {
    const p = pic && fit(pic, c.W * 0.34, c.H - 20 * c.u);
    return shell(c, <>
      {head(c)}
      <div style={at({ left: c.pad, top: 10 * c.u, width: c.W * 0.34, bottom: 5 * c.u, alignItems: "center", justifyContent: "center" })}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {pic && p ? <img src={pic.uri} alt="" width={p.width} height={p.height} style={{ boxShadow: "0 12px 30px rgba(0,0,0,.14)" }} /> : null}
      </div>
      <div style={at({ left: c.pad + c.W * 0.39, right: c.pad, top: 0, bottom: 0, flexDirection: "column", justifyContent: "center" })}>
        <div style={din(c, 1.5)}>{workLine(item, index)}</div>
        <div style={{ display: "flex", fontFamily: TITLE, fontSize: 4.6 * c.u, lineHeight: 1.1, marginTop: 1.6 * c.u }}>{clip(item.title, 60)}</div>
        <div style={{ display: "flex", fontFamily: NAME, fontSize: 2 * c.u, color: c.wk, marginTop: 1.2 * c.u }}>{clip(item.creator, 60)}</div>
        {note ? <div style={{ display: "flex", flexDirection: "column", marginTop: 3 * c.u }}><div style={{ display: "flex", width: 4 * c.u, height: 0.35 * c.u, background: c.accent, marginBottom: 2 * c.u }} /><div style={{ display: "flex", fontFamily: TITLE, fontSize: 2.4 * c.u, lineHeight: 1.5, wordBreak: "keep-all" }}>{note}</div></div> : null}
      </div>
    </>);
  }
  const picTop = c.top + (c.square ? 12 : 13) * c.u;
  const picBottom = bottom + (c.square ? 30 : 36) * c.u + (note ? 9 * c.u : 0);
  const p = pic && fit(pic, c.W - 2 * c.pad, c.H - picTop - picBottom);
  const tfs = c.square ? 5.4 : 6.4;
  return shell(c, <>
    {head(c)}
    <div style={at({ left: c.pad, right: c.pad, top: picTop, bottom: picBottom, alignItems: "center", justifyContent: "center" })}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {pic && p ? <img src={pic.uri} alt="" width={p.width} height={p.height} style={{ boxShadow: `0 ${1.2 * c.u}px ${3 * c.u}px rgba(0,0,0,.14)` }} /> : <div style={{ display: "flex", fontFamily: TITLE, fontSize: 9 * c.u, color: c.wk }}>{clip(item.title, 24)}</div>}
    </div>
    <div style={at({ left: c.pad, right: c.pad, bottom: bottom + c.pad, flexDirection: "column", borderTop: `1px solid ${c.hr}`, paddingTop: (c.square ? 2.6 : 3.2) * c.u })}>
      <div style={{ display: "flex", fontFamily: TITLE, fontSize: tfs * c.u, lineHeight: 1.1 }}>{clip(item.title, 48)}</div>
      <div style={{ display: "flex", marginTop: 1.4 * c.u, fontFamily: NAME, fontSize: 2.9 * c.u, lineHeight: 1.3, color: c.wk }}>{clip(item.creator, 60)}</div>
      {note ? <div style={{ display: "flex", marginTop: 2.4 * c.u, fontFamily: TITLE, fontSize: 3.1 * c.u, lineHeight: 1.45, wordBreak: "keep-all" }}>{note}</div> : null}
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 2.4 * c.u }}>
        <div style={{ display: "flex", gap: 0.8 * c.u }}>{item.medium ? <div style={din(c, 2.1)}>{item.medium}</div> : null}<div style={{ ...din(c, 2.1, c.fg), fontWeight: 700 }}>{item.year}</div></div>
        <div style={din(c, 2.1)}>{`${two(index + 1)} of ${two(c.doc.items.length)}`}</div>
      </div>
    </div>
  </>);
}

function note(c: Ctx, item: CurationItem, index: number, pic: Pic | null) {
  if (c.wide) return plate({ ...c, o: { ...c.o, notes: true } }, item, index, pic);
  const bottom = bottomOf(c);
  const text = itemNote(item);
  const p = pic && fit(pic, 36 * c.u, c.h * 0.42);
  const qfs = c.square ? 4.4 : 4.9;
  return shell(c, <>
    {head(c)}
    <div style={at({ left: c.pad, top: c.top + 15 * c.u, width: 36 * c.u })}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {pic && p ? <img src={pic.uri} alt="" width={p.width} height={p.height} /> : null}
    </div>
    <div style={at({ left: c.pad + 41 * c.u, right: c.pad, top: c.top + 15 * c.u, flexDirection: "column" })}>
      <div style={din(c, 2.1)}>{workLine(item, index)}</div>
      <div style={{ display: "flex", marginTop: 2 * c.u, fontFamily: TITLE, fontSize: 5.2 * c.u, lineHeight: 1.12 }}>{clip(item.title, 48)}</div>
      <div style={{ display: "flex", marginTop: 1.4 * c.u, fontFamily: NAME, fontSize: 2.6 * c.u, lineHeight: 1.35, color: c.wk }}>{clip(item.creator, 60)}</div>
    </div>
    {text ? (
      <div style={at({ left: c.pad, right: c.pad, bottom: bottom + c.pad + (c.square ? 5 : 8) * c.u, flexDirection: "column" })}>
        <div style={{ display: "flex", width: 6 * c.u, height: 0.5 * c.u, background: c.accent, marginBottom: 4 * c.u }} />
        <div style={{ display: "flex", fontFamily: TITLE, fontSize: qfs * c.u, lineHeight: 1.5, wordBreak: "keep-all", letterSpacing: -0.03 * qfs * c.u }}>{text}</div>
      </div>
    ) : null}
    {curator(c, bottom + c.pad)}
  </>);
}

function list(c: Ctx, thumbs: (Pic | null)[]) {
  const bottom = bottomOf(c);
  const k = c.wide ? 0.52 : 1;
  const rowH = 17.8 * c.u * k;
  const room = c.h - (c.wide ? 22 : 44) * c.u;
  const rows = Math.max(1, Math.floor(room / rowH));
  const items = c.doc.items.slice(0, rows);
  const more = c.doc.items.length - items.length;
  const tfs = c.wide ? 4.4 : 7;
  return shell(c, <>
    {head(c)}
    <div style={at({ left: c.pad, right: c.pad, top: c.top + (c.wide ? 9 : 14) * c.u, flexWrap: "wrap", fontFamily: TITLE, fontSize: tfs * c.u, lineHeight: 1.14, letterSpacing: -0.04 * tfs * c.u })}>{typed(c, c.doc.title, tfs, false)}</div>
    <div style={at({ left: c.pad, right: c.pad, bottom: bottom + c.pad + 6 * c.u * k, flexDirection: "column" })}>
      {items.map((item, i) => {
        const t = thumbs[i];
        const f = t && fit(t, 10 * c.u * k, 13 * c.u * k);
        return (
          <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 3 * c.u * k, padding: `${2.4 * c.u * k}px 0`, borderTop: `1px solid ${c.hr}` }}>
            <div style={{ ...din(c, 2.2 * k), width: 7 * c.u * k }}>{two(i + 1)}</div>
            <div style={{ display: "flex", width: 10 * c.u * k, height: 13 * c.u * k, alignItems: "center", justifyContent: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {t && f ? <img src={t.uri} alt="" width={f.width} height={f.height} /> : null}
            </div>
            <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
              <div style={{ display: "flex", fontFamily: NAME, fontSize: 3.4 * c.u * k, lineHeight: 1.25 }}>{clip(item.title, 40)}</div>
              <div style={{ display: "flex", fontFamily: NAME, fontSize: 2.5 * c.u * k, color: c.wk, marginTop: 0.6 * c.u * k }}>{clip(item.creator, 40)}</div>
            </div>
            <div style={din(c, 2.1 * k)}>{item.year}</div>
          </div>
        );
      })}
      {more > 0 ? <div style={{ ...din(c, 2.1 * k), paddingTop: 2.4 * c.u * k, borderTop: `1px solid ${c.hr}` }}>{`+ ${more} more`}</div> : null}
    </div>
    {curator(c, bottom + c.pad)}
  </>);
}

function end(c: Ctx) {
  const bottom = bottomOf(c);
  const address = c.url.replace(/^https?:\/\//, "");
  const fs = c.wide ? 5 : 9;
  const k = c.wide ? 0.6 : 1;
  const t = c.top + c.h * (c.wide ? 0.24 : 0.32);
  return shell(c, <>
    {head(c)}
    <div style={at({ left: c.pad, right: c.pad, top: t, flexWrap: "wrap", fontFamily: TITLE, fontSize: fs * c.u, lineHeight: 1.14, letterSpacing: -0.04 * fs * c.u })}>{typed(c, c.doc.title, fs, false)}</div>
    <div style={at({ left: c.pad, right: c.pad, top: t + (c.wide ? 15 : 30) * c.u, alignItems: "center", gap: 2.4 * c.u * k, borderBottom: `${Math.max(2, 0.3 * c.u)}px solid ${c.fg}`, paddingBottom: 2.4 * c.u * k })}>
      <svg width={4.2 * c.u * k} height={4.2 * c.u * k} viewBox="0 0 24 24" fill="none" stroke={c.fg} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      <div style={{ display: "flex", fontFamily: TEXT, fontWeight: 500, fontSize: 3.6 * c.u * k, whiteSpace: "nowrap" }}>Lecta에서 이어 보기</div>
    </div>
    <div style={{ ...din(c, 2.2 * k), position: "absolute", left: c.pad, right: c.pad, top: t + (c.wide ? 15 : 30) * c.u + 10 * c.u * k, textTransform: "none", letterSpacing: 0.06 * 2.2 * c.u * k }}>{clip(address, 60)}</div>
    <div style={at({ left: c.pad, bottom: bottom + c.pad, fontFamily: DIN, fontSize: 5 * c.u * k, letterSpacing: 0.02 * 5 * c.u })}>Lecta</div>
    <div style={{ ...din(c, 2.1 * k), position: "absolute", right: c.pad, bottom: bottom + c.pad }}>Link in bio</div>
  </>);
}

export async function curationSlide(ex: ExhibitionView, o: SlideOptions, n: number, url: string, canLink: boolean): Promise<ImageResponse | null> {
  const doc = curationView(ex);
  const plan = slidePlan(doc.items.length, o, canLink);
  const slide: Slide | undefined = plan[n];
  if (!slide) return null;
  const { width: W, height: H } = SLIDE_RATIOS[o.ratio];
  const story = o.ratio === "9x16";
  const dark = o.theme === "dark";
  const theme = coverTheme(ex.number, ex.items.map((i) => ({ palette: i.work.palette, coverTone: i.work.coverTone })));
  const c: Ctx = {
    doc, o, pos: n + 1, total: plan.length, url, accent: theme.hex,
    W, H, top: story ? Math.round(H * 0.12) : 0, h: story ? Math.round(H * 0.7) : H,
    fg: dark ? "#f2f1ed" : "#111111", wk: dark ? "#8f8d86" : "#8a8882", hr: dark ? "#2b2b2a" : "#e7e4df", bg: dark ? "#121212" : "#ffffff",
    pad: (W > H ? 5 : 8) * (W / 100), u: W / 100, square: W === H, wide: W > H,
  };

  let body: ReactElement;
  let text = `${doc.title}${doc.curator}LECTA Lecta Curation Curated by works work more Link in bio of 0123456789 / +…${url}`;
  if (slide.kind === "cover") {
    const cov = doc.coverPage;
    const photo = cov?.style !== "type" && cov?.style !== "index" && cov?.style !== "contents" && cov?.image?.src ? await picture(cov.image.src, ex.id, 1400) : null;
    body = cover(c, photo);
  } else if (slide.kind === "work") {
    const item = doc.items[slide.index];
    text += `${item.title}${item.creator}${item.year}${item.medium}${itemNote(item)}`;
    const pic = await picture(item.cover?.src, ex.id);
    body = o.layout === "note" ? note(c, item, slide.index, pic) : plate(c, item, slide.index, pic);
  } else if (slide.kind === "index") {
    text += doc.items.map((i) => `${i.title}${i.creator}${i.year}`).join("");
    body = list(c, await Promise.all(doc.items.slice(0, 12).map((i) => picture(i.cover?.src, ex.id, 240))));
  } else {
    text += "Lecta에서 이어 보기";
    body = end(c);
  }

  text += text.toUpperCase();
  const fonts = [
    ...(await loadLocalFonts()),
    ...(await Promise.all([googleFont("Hahmlet", 400, text), googleFont("Noto Sans KR", 400, text), googleFont("Noto Sans KR", 500, text)])).filter((x): x is Font => !!x),
  ];
  return new ImageResponse(body, { width: W, height: H, fonts: fonts.length ? fonts : undefined });
}
