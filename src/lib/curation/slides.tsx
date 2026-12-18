import { ImageResponse } from "next/og";
import { Fragment, isValidElement, type ReactNode } from "react";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { getDb } from "../db";
import { curationAssets } from "../schema";
import { curationView } from "./view";
import { coverFace, googleFont, type Font } from "./og";
import { SLIDE_RATIOS, slidePlan, type Slide, type SlideOptions } from "./slide-plan";
import type { CurationDocument, CurationItem } from "./document";
import type { ExhibitionView } from "../services/exhibitions";

/**
 * The pictures "이미지로 공유" saves: the cover, a page per work (or one list of them all), and a closing picture with the
 * curation's address, drawn at Instagram feed (4:5), square, story (9:16) or blog (1200x630) size.
 * Hangul is set in IBM Plex Sans KR (gothic, as the link preview does); the cover title keeps the curation's own face.
 */

type Pic = { uri: string; w: number; h: number };

/** A work's or the cover's picture as PNG with its size (Satori needs both), or null when it cannot be read. */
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

/** Fit a picture inside a box, keeping its shape. */
function fit(p: Pic, boxW: number, boxH: number) {
  const s = Math.min(boxW / p.w, boxH / p.h);
  return { width: Math.round(p.w * s), height: Math.round(p.h * s) };
}

const plain = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/[#*_>`]/g, "").replace(/\s+/g, " ").trim();
const clip = (s: string, n: number) => ([...s].length > n ? [...s].slice(0, n - 1).join("").trimEnd() + "…" : s);
const two = (n: number) => String(n).padStart(2, "0");
/** Korean counts about 1.7 Latin letters wide; used to size titles. */
const width = (s: string) => [...s].reduce((sum, c) => sum + (/[ㄱ-힣]/.test(c) ? 1.7 : 1), 0);

export function itemNote(item: CurationItem): string {
  return clip(plain(item.reason || item.note || ""), 120);
}

interface Ctx {
  doc: CurationDocument; W: number; H: number; o: SlideOptions; pos: number; total: number; url: string;
  ink: string; sub: string; bg: string; hair: string; titleFamily: string;
  pad: number; top: number; bottom: number; wide: boolean;
}

const MONO = `"IBM Plex Mono", "IBM Plex Sans KR"`;
const SANS = `"IBM Plex Sans KR"`;

function label(c: Ctx, size = 22) {
  return { display: "flex", fontFamily: MONO, fontSize: size, letterSpacing: 1, textTransform: "uppercase" as const, color: c.sub };
}

function head(c: Ctx) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", width: "100%" }}>
      <div style={label(c)}>Lecta</div>
      <div style={{ ...label(c), maxWidth: c.W * 0.5, overflow: "hidden", whiteSpace: "nowrap" }}>{clip(c.doc.title, 28)}</div>
      <div style={{ ...label(c), color: c.ink }}>{`${two(c.pos)} / ${two(c.total)}`}</div>
    </div>
  );
}

function curatorLine(c: Ctx, size = 24) {
  return c.doc.curator ? (
    <div style={{ display: "flex", alignItems: "baseline", gap: 16 }}>
      <div style={label(c, size * 0.85)}>Curated by</div>
      <div style={{ display: "flex", fontFamily: SANS, fontSize: size, color: c.ink }}>{c.doc.curator}</div>
    </div>
  ) : <div style={{ display: "flex" }} />;
}

function titleSize(title: string, base: number) {
  const len = width(title);
  return Math.round(base * (len <= 10 ? 1 : len <= 20 ? 0.76 : len <= 34 ? 0.56 : len <= 56 ? 0.42 : 0.33));
}

function frame(c: Ctx, children: ReactNode) {
  // Satori lays a fragment out as a box of its own (a row), so its children are placed straight into the column
  const kids = isValidElement<{ children?: ReactNode }>(children) && children.type === Fragment ? children.props.children : children;
  return (
    <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", background: c.bg, color: c.ink, padding: `${c.top}px ${c.pad}px ${c.bottom}px` }}>
      {kids}
    </div>
  );
}

function cover(c: Ctx, photo: Pic | null, thumb: Pic | null) {
  const n = c.doc.items.length;
  const count = `${n} ${n === 1 ? "work" : "works"}`;
  const tags = (fg: string) => (
    <div style={{ display: "flex", justifyContent: "space-between", width: "100%" }}>
      <div style={{ ...label(c), color: fg }}>Lecta</div><div style={{ ...label(c), color: fg }}>Curation</div><div style={{ ...label(c), color: fg }}>{count}</div>
    </div>
  );
  const base = c.wide ? 190 : c.W * 0.17;
  const size = titleSize(c.doc.title, base);
  const hangul = /[ㄱ-힣]/.test(c.doc.title);
  if (photo) {
    const s = Math.max(c.W / photo.w, c.H / photo.h);
    return (
      <div style={{ display: "flex", width: "100%", height: "100%", position: "relative", background: "#111", color: "#fff" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo.uri} alt="" width={Math.round(photo.w * s)} height={Math.round(photo.h * s)} style={{ position: "absolute", left: Math.round((c.W - photo.w * s) / 2), top: Math.round((c.H - photo.h * s) / 2) }} />
        <div style={{ position: "absolute", left: 0, top: 0, width: c.W, height: c.H, background: "rgba(10,10,10,.28)", display: "flex" }} />
        <div style={{ position: "relative", display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", padding: `${c.top}px ${c.pad}px ${c.bottom}px` }}>
          {tags("#fff")}
          <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
            <div style={{ display: "flex", fontFamily: c.titleFamily, fontSize: size * 0.85, lineHeight: hangul ? 1.12 : 0.92, letterSpacing: -2, wordBreak: "keep-all" }}>{c.doc.title}</div>
            {c.doc.curator ? <div style={{ ...label(c), color: "#fff" }}>{`Curated by ${c.doc.curator}`}</div> : null}
          </div>
        </div>
      </div>
    );
  }
  const t = thumb && fit(thumb, c.wide ? 110 : c.W * 0.2, c.wide ? 160 : c.W * 0.28);
  return frame(c, <>
    {tags(c.sub)}
    <div style={{ display: "flex", flex: 1, alignItems: c.o.ratio === "9x16" ? "flex-end" : "center", paddingBottom: c.o.ratio === "9x16" ? c.W * 0.08 : 0 }}>
      <div style={{ display: "flex", fontFamily: c.titleFamily, fontSize: size, lineHeight: hangul ? 1.12 : 0.9, letterSpacing: -2, wordBreak: "keep-all", color: c.ink }}>{c.doc.title}</div>
    </div>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 32 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: c.W * 0.6 }}>
        {c.doc.subtitle ? <div style={{ display: "flex", fontFamily: SANS, fontSize: c.wide ? 22 : 28, lineHeight: 1.4, color: c.ink }}>{clip(c.doc.subtitle, 80)}</div> : null}
        {curatorLine(c)}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {thumb && t ? <img src={thumb.uri} alt="" width={t.width} height={t.height} /> : null}
    </div>
  </>);
}

function workMeta(c: Ctx, item: CurationItem, index: number) {
  return `${item.medium ? item.medium.toUpperCase() + " " : ""}${item.year}`.trim() || `${two(index + 1)} of ${two(c.doc.items.length)}`;
}

function plate(c: Ctx, item: CurationItem, index: number, pic: Pic | null) {
  const titleFs = c.wide ? 52 : c.W * 0.06;
  if (c.wide) {
    const p = pic && fit(pic, c.W * 0.36, c.H - c.top - c.bottom - 60);
    return frame(c, <>
      {head(c)}
      <div style={{ display: "flex", flex: 1, gap: 56, alignItems: "center", paddingTop: 24 }}>
        <div style={{ display: "flex", width: c.W * 0.36, justifyContent: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {pic && p ? <img src={pic.uri} alt="" width={p.width} height={p.height} /> : null}
        </div>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 16 }}>
          <div style={label(c)}>{`${two(index + 1)} / ${workMeta(c, item, index)}`}</div>
          <div style={{ display: "flex", fontFamily: c.titleFamily, fontSize: titleFs, lineHeight: 1.05, wordBreak: "keep-all" }}>{clip(item.title, 60)}</div>
          <div style={{ display: "flex", fontFamily: SANS, fontSize: 26, color: c.sub }}>{clip(item.creator, 60)}</div>
          {c.o.layout === "note" && itemNote(item) ? <div style={{ display: "flex", fontFamily: SANS, fontSize: 26, lineHeight: 1.5, marginTop: 16 }}>{itemNote(item)}</div> : null}
        </div>
      </div>
    </>);
  }
  const metaH = c.W * 0.25;
  const p = pic && fit(pic, c.W - c.pad * 2, c.H - c.top - c.bottom - metaH - 90);
  return frame(c, <>
    {head(c)}
    <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "center", paddingTop: 32, paddingBottom: 32 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {pic && p ? <img src={pic.uri} alt="" width={p.width} height={p.height} /> : <div style={{ display: "flex", fontFamily: c.titleFamily, fontSize: titleFs * 1.6, color: c.sub }}>{clip(item.title, 30)}</div>}
    </div>
    <div style={{ display: "flex", flexDirection: "column", borderTop: `2px solid ${c.hair}`, paddingTop: 32, gap: 12 }}>
      <div style={{ display: "flex", fontFamily: c.titleFamily, fontSize: titleFs, lineHeight: 1.05, wordBreak: "keep-all" }}>{clip(item.title, 60)}</div>
      <div style={{ display: "flex", fontFamily: SANS, fontSize: c.W * 0.027, color: c.sub }}>{clip(item.creator, 60)}</div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: 12 }}>
        <div style={label(c)}>{workMeta(c, item, index)}</div>
        <div style={label(c)}>{`${two(index + 1)} of ${two(c.doc.items.length)}`}</div>
      </div>
    </div>
  </>);
}

function note(c: Ctx, item: CurationItem, index: number, pic: Pic | null) {
  if (c.wide) return plate(c, item, index, pic);
  const text = itemNote(item);
  const picW = c.W * 0.38;
  const p = pic && fit(pic, picW, c.H * 0.36);
  return frame(c, <>
    {head(c)}
    <div style={{ display: "flex", gap: c.W * 0.05, marginTop: c.W * 0.07 }}>
      <div style={{ display: "flex", width: picW }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {pic && p ? <img src={pic.uri} alt="" width={p.width} height={p.height} /> : null}
      </div>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 16 }}>
        <div style={label(c)}>{`${two(index + 1)} / ${workMeta(c, item, index)}`}</div>
        <div style={{ display: "flex", fontFamily: c.titleFamily, fontSize: c.W * 0.052, lineHeight: 1.08, wordBreak: "keep-all" }}>{clip(item.title, 50)}</div>
        <div style={{ display: "flex", fontFamily: SANS, fontSize: c.W * 0.025, color: c.sub }}>{clip(item.creator, 50)}</div>
      </div>
    </div>
    <div style={{ display: "flex", flex: 1, alignItems: "flex-end", paddingBottom: 48 }}>
      {text ? <div style={{ display: "flex", fontFamily: SANS, fontSize: c.W * 0.046, lineHeight: 1.5, wordBreak: "keep-all" }}>{text}</div> : null}
    </div>
    {curatorLine(c)}
  </>);
}

function list(c: Ctx, thumbs: (Pic | null)[]) {
  const titleFs = c.wide ? 44 : c.W * 0.065;
  const rowH = c.wide ? 76 : c.W * 0.15;
  const room = c.H - c.top - c.bottom - (c.wide ? 160 : c.W * 0.42);
  const rows = Math.max(1, Math.floor(room / rowH));
  const items = c.doc.items.slice(0, rows);
  const more = c.doc.items.length - items.length;
  return frame(c, <>
    {head(c)}
    <div style={{ display: "flex", fontFamily: c.titleFamily, fontSize: titleFs, lineHeight: 1.05, marginTop: c.wide ? 24 : c.W * 0.06, wordBreak: "keep-all" }}>{clip(c.doc.title, 40)}</div>
    <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "flex-end", marginBottom: 32 }}>
      {items.map((item, i) => {
        const t = thumbs[i];
        const f = t && fit(t, rowH * 0.62, rowH * 0.8);
        return (
          <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 28, height: rowH, borderTop: `2px solid ${c.hair}` }}>
            <div style={{ ...label(c), width: 48 }}>{two(i + 1)}</div>
            <div style={{ display: "flex", width: rowH * 0.62, justifyContent: "center" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {t && f ? <img src={t.uri} alt="" width={f.width} height={f.height} /> : null}
            </div>
            <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 4 }}>
              <div style={{ display: "flex", fontFamily: SANS, fontSize: c.wide ? 22 : c.W * 0.03, fontWeight: 500 }}>{clip(item.title, 40)}</div>
              <div style={{ display: "flex", fontFamily: SANS, fontSize: c.wide ? 18 : c.W * 0.022, color: c.sub }}>{clip(item.creator, 40)}</div>
            </div>
            <div style={label(c)}>{item.year}</div>
          </div>
        );
      })}
      {more > 0 ? <div style={{ ...label(c), paddingTop: 16, borderTop: `2px solid ${c.hair}` }}>{`+ ${more} more`}</div> : null}
    </div>
    {curatorLine(c)}
  </>);
}

function end(c: Ctx) {
  const address = c.url.replace(/^https?:\/\//, "");
  return frame(c, <>
    {head(c)}
    <div style={{ display: "flex", flexDirection: "column", flex: 1, justifyContent: "center", gap: c.wide ? 32 : 56 }}>
      <div style={{ display: "flex", fontFamily: c.titleFamily, fontSize: c.wide ? 56 : c.W * 0.085, lineHeight: 1, letterSpacing: -1, wordBreak: "keep-all" }}>{clip(c.doc.title, 40)}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 16, borderBottom: `3px solid ${c.ink}`, paddingBottom: 24 }}>
        <div style={{ display: "flex", fontFamily: SANS, fontSize: c.wide ? 26 : c.W * 0.034, fontWeight: 500 }}>Lecta에서 이어 보기</div>
        <div style={{ ...label(c, c.wide ? 18 : 22), textTransform: "none" as const }}>{address}</div>
      </div>
    </div>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
      <div style={{ display: "flex", fontFamily: `"DM Serif Display"`, fontSize: c.wide ? 40 : 56, color: c.ink }}>Lecta</div>
      <div style={label(c)}>Link in bio</div>
    </div>
  </>);
}

export async function curationSlide(ex: ExhibitionView, o: SlideOptions, n: number, url: string, canLink: boolean): Promise<ImageResponse | null> {
  const doc = curationView(ex);
  const plan = slidePlan(doc.items.length, o, canLink);
  const slide: Slide | undefined = plan[n];
  if (!slide) return null;
  const { width: W, height: H } = SLIDE_RATIOS[o.ratio];
  const wide = W > H;
  const story = o.ratio === "9x16";
  const dark = o.theme === "dark";
  const pad = wide ? 56 : Math.round(W * 0.074);
  const c: Ctx = {
    doc, W, H, o, pos: n + 1, total: plan.length, url,
    ink: dark ? "#f2f1ed" : "#111111", sub: dark ? "#8f8d86" : "#6f6b64", bg: dark ? "#121212" : "#EDEDEB", hair: dark ? "#2e2d2b" : "#d6d3cd",
    titleFamily: "", pad, top: story ? 250 : wide ? 44 : pad, bottom: story ? 340 : wide ? 44 : pad, wide,
  };

  const f = coverFace(doc);
  c.titleFamily = `"${f.latin}", "${f.hangul}"`;

  let body: React.ReactElement;
  let text = `${doc.title}${doc.subtitle}${doc.curator}Lecta Curation Curated by works more Link in bio of 0123456789 / +…${url}`;
  if (slide.kind === "cover") {
    body = cover(c, ...(await coverPictures(ex, doc)));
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
  const fonts = (await Promise.all([
    googleFont(f.latin, f.latinWeight, text), googleFont(f.hangul, f.hangulWeight, text),
    googleFont("IBM Plex Mono", 500, text), googleFont("IBM Plex Sans KR", 400, text), googleFont("IBM Plex Sans KR", 500, text),
    slide.kind === "end" ? googleFont("DM Serif Display", 400, "Lecta") : Promise.resolve(null),
  ])).filter((x): x is Font => !!x);
  return new ImageResponse(body, { width: W, height: H, fonts: fonts.length ? fonts : undefined });
}

async function coverPictures(ex: ExhibitionView, doc: CurationDocument): Promise<[Pic | null, Pic | null]> {
  const cov = doc.coverPage;
  const photo = cov?.style !== "type" && cov?.style !== "index" && cov?.image?.src ? await picture(cov.image.src, ex.id, 1400) : null;
  return [photo, photo ? null : await picture(doc.items[0]?.cover?.src, ex.id, 400)];
}
