import { ImageResponse } from "next/og";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { getDb } from "../db";
import { curationAssets } from "../schema";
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
/** The typographic cover's own title face when the author picked none (Archivo, narrow, as in the templates). */
const TYPE_COVER = { latin: "Archivo Narrow", latinWeight: 700, hangul: "IBM Plex Sans KR", hangulWeight: 700 };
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
  puddles: { latin: "Rubik Puddles", latinWeight: 400, hangul: "Black Han Sans", hangulWeight: 400 },
  pretendard: { latin: "IBM Plex Sans KR", latinWeight: 600, hangul: "IBM Plex Sans KR", hangulWeight: 600 },
  myeongjo: { latin: "Nanum Myeongjo", latinWeight: 700, hangul: "Nanum Myeongjo", hangulWeight: 700 },
  gowun: { latin: "Gowun Batang", latinWeight: 700, hangul: "Gowun Batang", hangulWeight: 700 },
  notoserif: { latin: "Noto Serif KR", latinWeight: 600, hangul: "Noto Serif KR", hangulWeight: 600 },
  notosans: { latin: "Noto Sans KR", latinWeight: 700, hangul: "Noto Sans KR", hangulWeight: 700 },
  gothica1: { latin: "Gothic A1", latinWeight: 700, hangul: "Gothic A1", hangulWeight: 700 },
  plexkr: { latin: "IBM Plex Sans KR", latinWeight: 600, hangul: "IBM Plex Sans KR", hangulWeight: 600 },
  nanumgothic: { latin: "Nanum Gothic", latinWeight: 700, hangul: "Nanum Gothic", hangulWeight: 700 },
  gowundodum: { latin: "Gowun Dodum", latinWeight: 400, hangul: "Gowun Dodum", hangulWeight: 400 },
  dohyeon: { latin: "Do Hyeon", latinWeight: 400, hangul: "Do Hyeon", hangulWeight: 400 },
  blackhan: { latin: "Black Han Sans", latinWeight: 400, hangul: "Black Han Sans", hangulWeight: 400 },
  jua: { latin: "Jua", latinWeight: 400, hangul: "Jua", hangulWeight: 400 },
  orbit: { latin: "Orbit", latinWeight: 400, hangul: "Orbit", hangulWeight: 400 },
  bagel: { latin: "Bagel Fat One", latinWeight: 400, hangul: "Bagel Fat One", hangulWeight: 400 },
  gasoek: { latin: "Gasoek One", latinWeight: 400, hangul: "Gasoek One", hangulWeight: 400 },
  hahmlet: { latin: "Hahmlet", latinWeight: 700, hangul: "Hahmlet", hangulWeight: 700 },
  songmyung: { latin: "Song Myung", latinWeight: 400, hangul: "Song Myung", hangulWeight: 400 },
  diphylleia: { latin: "Diphylleia", latinWeight: 400, hangul: "Diphylleia", hangulWeight: 400 },
  nanumpen: { latin: "Nanum Pen Script", latinWeight: 400, hangul: "Nanum Pen Script", hangulWeight: 400 },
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

export async function curationOgImage(ex: ExhibitionView): Promise<ImageResponse> {
  const doc = curationView(ex);
  const cover = doc.coverPage;
  // the same choice the templates make: the author's photo when there is one, otherwise the typographic cover
  const uploaded = cover?.style !== "type" && cover?.style !== "index" && cover?.image?.src ? await uploadedImage(cover.image.src, ex.id) : null;
  const hero = ex.items[0]?.work;
  const title = doc.title || "Untitled";
  const n = doc.items.length;
  const count = `${n} ${n === 1 ? "work" : "works"}`;
  // a small picture of the first work for the typographic card (never an address typed into the document)
  const thumb = uploaded ? null : hero?.artwork?.url ? await remoteImage(hero.artwork.url) : null;

  const own = doc.typography?.roles?.coverTitle?.font;
  const preset = doc.typography?.title && doc.typography.title !== "template" ? FONTS[doc.typography.title] : null;
  const f = (own && FACES[own]) || preset || TYPE_COVER;
  const base = `${title}${doc.subtitle}${doc.curator}Lecta Curation Curated by works 0123456789`;
  const text = base + base.toUpperCase();
  const fonts = (await Promise.all([
    googleFont(f.latin, f.latinWeight, text), googleFont(f.hangul, f.hangulWeight, text), googleFont("IBM Plex Mono", 500, text), googleFont("IBM Plex Sans KR", 500, text),
  ])).filter((x): x is Font => !!x);
  const titleFamily = `"${f.latin}", "${f.hangul}"`;
  const mono = `"IBM Plex Mono", "IBM Plex Sans KR"`;
  const len = [...title].reduce((s, c) => s + (/[ㄱ-힣]/.test(c) ? 1.7 : 1), 0);
  const size = len <= 10 ? 190 : len <= 20 ? 140 : len <= 34 ? 100 : len <= 56 ? 74 : 56;
  const tag = (fg: string) => ({ display: "flex", fontFamily: mono, fontSize: 19, letterSpacing: 0.5, textTransform: "uppercase" as const, color: fg });
  const tags = (fg: string) => (
    <div style={{ display: "flex", justifyContent: "space-between" }}>
      <div style={tag(fg)}>Lecta</div><div style={tag(fg)}>Curation</div><div style={tag(fg)}>{count}</div>
      {doc.curator ? <div style={tag(fg)}>{`Curated by ${doc.curator}`}</div> : null}
    </div>
  );

  const body = uploaded ? (
    <div style={{ display: "flex", width: "100%", height: "100%", position: "relative", background: "#111", color: "#fff" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={uploaded} alt="" width={1200} height={630} style={{ position: "absolute", inset: 0, width: 1200, height: 630, objectFit: "cover" }} />
      <div style={{ position: "absolute", inset: 0, background: "rgba(10,10,10,.24)", display: "flex" }} />
      <div style={{ position: "relative", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "44px 56px", width: "100%" }}>
        {tags("#fff")}
        <div style={{ display: "flex", fontFamily: titleFamily, fontSize: size * 0.85, lineHeight: 0.88, letterSpacing: -2, wordBreak: "keep-all" }}>{title}</div>
      </div>
    </div>
  ) : (
    <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", height: "100%", background: "#EDEDEB", color: "#111", padding: "44px 56px" }}>
      {tags("#111")}
      <div style={{ display: "flex", fontFamily: titleFamily, fontSize: size, lineHeight: 0.86, letterSpacing: -2, wordBreak: "keep-all" }}>{title}</div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
        <div style={{ display: "flex", fontFamily: mono, fontSize: 21, maxWidth: 760 }}>{doc.subtitle}</div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {thumb ? <img src={thumb} alt="" width={110} height={160} style={{ width: 110, height: 160, objectFit: "cover" }} /> : null}
      </div>
    </div>
  );
  return new ImageResponse(body, { ...OG_SIZE, fonts: fonts.length ? fonts : undefined, headers: { "cache-control": "public, max-age=600, s-maxage=3600" } });
}

/** Shown for a link to a draft or a missing curation: the wordmark only, nothing about the draft. */
export function fallbackOgImage(): ImageResponse {
  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", background: "#1c4286", color: "#fff", alignItems: "flex-end", padding: "56px 64px", fontSize: 120 }}>Lecta</div>,
    OG_SIZE,
  );
}
