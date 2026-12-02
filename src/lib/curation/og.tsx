import { ImageResponse } from "next/og";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { getDb } from "../db";
import { curationAssets } from "../schema";
import { wallFor } from "../design";
import { curationView } from "./view";
import type { ExhibitionView } from "../services/exhibitions";

/**
 * The link preview of a curation: its cover page drawn at 1200x630, so a link pasted into a blog, a chat or
 * SNS shows the cover the way a video link shows its thumbnail. Only public curations reach this.
 */
export const OG_SIZE = { width: 1200, height: 630 };

const FONTS: Record<string, { latin: string; latinWeight: number; hangul: string; hangulWeight: number }> = {
  template: { latin: "Instrument Serif", latinWeight: 400, hangul: "Nanum Myeongjo", hangulWeight: 700 },
  editorial: { latin: "Fraunces", latinWeight: 500, hangul: "Nanum Myeongjo", hangulWeight: 700 },
  grotesk: { latin: "Space Grotesk", latinWeight: 600, hangul: "IBM Plex Sans KR", hangulWeight: 600 },
  black: { latin: "Archivo Black", latinWeight: 400, hangul: "Black Han Sans", hangulWeight: 400 },
  mono: { latin: "IBM Plex Mono", latinWeight: 500, hangul: "IBM Plex Sans KR", hangulWeight: 500 },
};
/** The same faces by their template names (L.FACES), for a cover title the author styled on its own. */
const FACES: Record<string, (typeof FONTS)[string]> = {
  bodoni: { latin: "Bodoni Moda", latinWeight: 500, hangul: "Nanum Myeongjo", hangulWeight: 700 },
  instrument: FONTS.template,
  fraunces: FONTS.editorial,
  dmserif: { latin: "DM Serif Display", latinWeight: 400, hangul: "Gowun Batang", hangulWeight: 700 },
  anton: { latin: "Anton", latinWeight: 400, hangul: "Black Han Sans", hangulWeight: 400 },
  archivo: { latin: "Archivo Narrow", latinWeight: 600, hangul: "IBM Plex Sans KR", hangulWeight: 600 },
  black: FONTS.black,
  grotesk: FONTS.grotesk,
  mono: FONTS.mono,
  pretendard: { latin: "IBM Plex Sans KR", latinWeight: 600, hangul: "IBM Plex Sans KR", hangulWeight: 600 },
  myeongjo: { latin: "Nanum Myeongjo", latinWeight: 700, hangul: "Nanum Myeongjo", hangulWeight: 700 },
  gowun: { latin: "Gowun Batang", latinWeight: 700, hangul: "Gowun Batang", hangulWeight: 700 },
  notoserif: { latin: "Noto Serif KR", latinWeight: 600, hangul: "Noto Serif KR", hangulWeight: 600 },
};

type Font = { name: string; data: ArrayBuffer; weight: 400 | 500 | 600 | 700; style: "normal" };

/** A subset of a Google Fonts (SIL OFL) face holding only the characters the card draws. */
async function googleFont(family: string, weight: number, text: string): Promise<Font | null> {
  try {
    const css = await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weight}&text=${encodeURIComponent(text)}`, { signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.text() : ""));
    const url = css.match(/src: url\((.+?)\) format\('(?:opentype|truetype)'\)/)?.[1];
    if (!url) return null;
    const data = await fetch(url, { signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.arrayBuffer() : null));
    return data ? { name: family, data, weight: weight as Font["weight"], style: "normal" } : null;
  } catch {
    return null;
  }
}

/** Satori draws PNG and JPEG only: every picture is re-encoded, and size and time are capped. */
async function pngDataUri(bytes: Buffer, width: number): Promise<string | null> {
  try {
    const png = await sharp(bytes).resize({ width, withoutEnlargement: true }).png().toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return null;
  }
}

async function remoteImage(url: string): Promise<string | null> {
  if (!/^https:\/\//i.test(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000), redirect: "follow" });
    if (!res.ok || !/^image\//.test(res.headers.get("content-type") ?? "")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 6 * 1024 * 1024 ? null : pngDataUri(buf, 900);
  } catch {
    return null;
  }
}

/** An uploaded cover image, read straight from storage and only when it belongs to this curation. */
async function uploadedImage(src: string, exhibitionId: string): Promise<string | null> {
  const id = src.match(/^\/api\/curation-assets\/([a-zA-Z0-9_-]+)$/)?.[1];
  if (!id) return null;
  const [asset] = await getDb().select().from(curationAssets).where(eq(curationAssets.id, id));
  if (!asset || asset.exhibitionId !== exhibitionId) return null;
  return pngDataUri(Buffer.from(asset.data, "base64"), 1200);
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function shade(hex: string, k: number) {
  return "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("");
}
/** The most present colour that is not near-white or near-black, like the templates' wall colour. */
function fieldColour(palette: { hex: string; weight: number }[] | null | undefined, fallback: string) {
  const usable = (palette ?? []).filter((p) => { const l = luminance(p.hex); return l > 0.03 && l < 0.8; });
  return (usable[0] ?? palette?.[0])?.hex ?? fallback;
}

export async function curationOgImage(ex: ExhibitionView): Promise<ImageResponse> {
  const doc = curationView(ex);
  const cover = doc.coverPage;
  const style = cover?.style && cover.style !== "template" ? cover.style : "poster";
  const hero = ex.items[0]?.work;
  const field = fieldColour(cover?.palette ?? doc.items[0]?.palette, wallFor(ex.number).hex);
  const onField = luminance(field) > 0.45 ? "#14171C" : "#ffffff";
  const deep = shade(field, 0.32);
  const title = doc.title || "Untitled";
  const n = doc.items.length;
  const meta = `${doc.curator ? `Curated by ${doc.curator}` : "Curation"}, ${n} ${n === 1 ? "work" : "works"}`;

  // the picture: an uploaded cover first, else the first work's catalog artwork (never an address typed into the document)
  const picture = (cover?.image?.src ? await uploadedImage(cover.image.src, ex.id) : null) ?? (hero?.artwork?.url ? await remoteImage(hero.artwork.url) : null);

  const own = doc.typography?.roles?.coverTitle?.font;
  const f = (own && FACES[own]) || FONTS[doc.typography?.title ?? "template"] || FONTS.template;
  const text = `${title}${doc.subtitle}${meta}Lecta Curation works 0123456789`;
  const fonts = (await Promise.all([
    googleFont(f.latin, f.latinWeight, text), googleFont(f.hangul, f.hangulWeight, text), googleFont("IBM Plex Sans KR", 500, text),
  ])).filter((x): x is Font => !!x);
  const titleFamily = `"${f.latin}", "${f.hangul}"`;
  const smallFamily = `"IBM Plex Sans KR"`;
  const len = [...title].reduce((s, c) => s + (/[ㄱ-힣]/.test(c) ? 1.7 : 1), 0);
  const size = len <= 10 ? 150 : len <= 20 ? 116 : len <= 34 ? 88 : len <= 56 ? 66 : 50;

  const small = { fontFamily: smallFamily, fontSize: 20, letterSpacing: 2, textTransform: "uppercase" as const };
  const wordmark = <div style={{ display: "flex", fontFamily: titleFamily, fontSize: 34 }}>Lecta</div>;

  let body: React.ReactElement;
  if (style === "magazine") {
    const fg = picture ? "#fff" : onField;
    body = (
      <div style={{ display: "flex", width: "100%", height: "100%", position: "relative", background: picture ? deep : field, color: fg }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {picture ? <img src={picture} alt="" width={1200} height={630} style={{ position: "absolute", inset: 0, width: 1200, height: 630, objectFit: "cover" }} /> : null}
        {picture ? <div style={{ position: "absolute", inset: 0, background: "rgba(8,10,14,.3)", display: "flex" }} /> : null}
        <div style={{ position: "relative", display: "flex", flexDirection: "column", padding: "44px 56px", width: "100%", height: "100%" }}>
          <div style={{ display: "flex", justifyContent: "space-between", borderBottom: `3px solid ${fg}`, paddingBottom: 10 }}><div style={small}>Lecta Curation</div><div style={small}>{`${n} ${n === 1 ? "work" : "works"}`}</div></div>
          <div style={{ display: "flex", fontFamily: titleFamily, fontSize: size * 1.12, lineHeight: 0.9, letterSpacing: -2, wordBreak: "keep-all", marginTop: 14 }}>{title}</div>
          <div style={{ display: "flex", flex: 1, alignItems: "flex-end", justifyContent: "space-between" }}>
            <div style={{ display: "flex", fontSize: 24, maxWidth: 640, fontFamily: smallFamily }}>{doc.subtitle}</div>
            <div style={small}>{doc.curator ? `Curated by ${doc.curator}` : ""}</div>
          </div>
        </div>
      </div>
    );
  } else if (style === "split") {
    body = (
      <div style={{ display: "flex", width: "100%", height: "100%" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 660, height: "100%", background: field, color: onField, padding: "48px 56px" }}>
          <div style={small}>Lecta Curation</div>
          <div style={{ display: "flex", fontFamily: titleFamily, fontSize: Math.min(size, 104), lineHeight: 0.92, letterSpacing: -2, wordBreak: "keep-all" }}>{title}</div>
          <div style={small}>{meta}</div>
        </div>
        <div style={{ display: "flex", width: 540, height: "100%", background: deep, overflow: "hidden" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {picture ? <img src={picture} alt="" width={540} height={630} style={{ width: 540, height: 630, objectFit: "cover" }} /> : null}
        </div>
      </div>
    );
  } else if (style === "photo" && picture) {
    body = (
      <div style={{ display: "flex", width: "100%", height: "100%", position: "relative", background: deep, color: "#fff" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={picture} alt="" width={1200} height={630} style={{ position: "absolute", inset: 0, width: 1200, height: 630, objectFit: "cover" }} />
        <div style={{ position: "absolute", inset: 0, background: "rgba(8,10,14,.36)", display: "flex" }} />
        <div style={{ position: "relative", display: "flex", flexDirection: "column", justifyContent: "flex-end", padding: "56px 64px", width: "100%" }}>
          <div style={small}>{meta}</div>
          <div style={{ display: "flex", fontFamily: titleFamily, fontSize: size * 0.9, lineHeight: 1, wordBreak: "keep-all", marginTop: 18 }}>{title}</div>
        </div>
      </div>
    );
  } else if (style === "field") {
    body = (
      <div style={{ display: "flex", width: "100%", height: "100%", background: field, color: onField, padding: "56px 64px", justifyContent: "space-between" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 680 }}>
          <div style={small}>{meta}</div>
          <div style={{ display: "flex", fontFamily: titleFamily, fontSize: Math.min(size, 104), lineHeight: 1.02, wordBreak: "keep-all" }}>{title}</div>
        </div>
        <div style={{ display: "flex", width: 400, height: 518, borderRadius: "50%", background: deep, alignItems: "center", justifyContent: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {picture ? <img src={picture} alt="" width={180} height={260} style={{ width: 180, height: 260, objectFit: "contain" }} /> : null}
        </div>
      </div>
    );
  } else if (style === "vertical") {
    body = (
      <div style={{ display: "flex", width: "100%", height: "100%", background: "#F6F7F9", color: "#14171C", padding: "56px 64px", justifyContent: "space-between" }}>
        <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: 700 }}>
          <div style={{ display: "flex", fontFamily: titleFamily, fontSize: Math.min(size, 120), lineHeight: 1, wordBreak: "keep-all" }}>{title}</div>
          <div style={{ display: "flex", justifyContent: "space-between", borderTop: "1px solid #14171C", paddingTop: 14 }}><div style={small}>{meta}</div>{wordmark}</div>
        </div>
        <div style={{ display: "flex", width: 340, height: 518, background: field, overflow: "hidden" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {picture ? <img src={picture} alt="" width={340} height={518} style={{ width: 340, height: 518, objectFit: "cover" }} /> : null}
        </div>
      </div>
    );
  } else {
    body = (
      <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", background: field, color: onField, padding: "48px 64px" }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}><div style={small}>{meta}</div>{wordmark}</div>
        <div style={{ display: "flex", flex: 1, alignItems: "flex-end", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontFamily: titleFamily, fontSize: size, lineHeight: 0.95, wordBreak: "keep-all", maxWidth: picture ? 860 : 1070 }}>{title}</div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {picture ? <img src={picture} alt="" width={170} height={250} style={{ width: 170, height: 250, objectFit: "cover" }} /> : null}
        </div>
      </div>
    );
  }
  return new ImageResponse(body, { ...OG_SIZE, fonts: fonts.length ? fonts : undefined, headers: { "cache-control": "public, max-age=600, s-maxage=3600" } });
}

/** Shown for a link to a draft or a missing curation: the wordmark only, nothing about the draft. */
export function fallbackOgImage(): ImageResponse {
  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", background: "#1c4286", color: "#fff", alignItems: "flex-end", padding: "56px 64px", fontSize: 120 }}>Lecta</div>,
    OG_SIZE,
  );
}
