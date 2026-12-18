import { ImageResponse } from "next/og";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { getDb } from "../db";
import { curationAssets } from "../schema";
import { curationView } from "./view";
import type { ExhibitionView } from "../services/exhibitions";
import { cardColour, cardCover } from "./card-cover";
import { coverTheme } from "./cover-theme";
import { caretColour, colourLabel, recommendColours } from "./material";
import { TITLE_STEPS, fitTitle } from "./title-fit";
import type { CurationDocument } from "./document";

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

export type Font = { name: string; data: ArrayBuffer; weight: 400 | 500 | 600 | 700; style: "normal" };

/** A subset of a Google Fonts (SIL OFL) face holding only the characters the card draws. */
export async function googleFont(family: string, weight: number, text: string): Promise<Font | null> {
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

/** A finished cover laid whole on neutral paper at the preview size, nothing cropped and nothing drawn over it. */
async function wholeOnPaper(bytes: Buffer): Promise<string | null> {
  try {
    const png = await sharp(bytes).resize({ width: OG_SIZE.width, height: OG_SIZE.height, fit: "contain", background: "#EDEDEB" }).png().toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return null;
  }
}

export async function remoteImage(url: string): Promise<string | null> {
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
export async function uploadedImage(src: string, exhibitionId: string, whole = false): Promise<string | null> {
  const id = src.match(/^\/api\/curation-assets\/([a-zA-Z0-9_-]+)$/)?.[1];
  if (!id) return null;
  const [asset] = await getDb().select().from(curationAssets).where(eq(curationAssets.id, id));
  if (!asset || asset.exhibitionId !== exhibitionId) return null;
  const bytes = Buffer.from(asset.data, "base64");
  return whole ? wholeOnPaper(bytes) : pngDataUri(bytes, 1200);
}

/** The cover title's faces: the author's own pick, else the title preset, else the typographic cover's Archivo. */
export function coverFace(doc: CurationDocument): { latin: string; latinWeight: number; hangul: string; hangulWeight: number } {
  const own = doc.typography?.roles?.coverTitle?.font;
  const preset = doc.typography?.title && doc.typography.title !== "template" ? FONTS[doc.typography.title] : null;
  return (own && FACES[own]) || preset || TYPE_COVER;
}

export async function curationOgImage(ex: ExhibitionView): Promise<ImageResponse> {
  const doc = curationView(ex);
  const cover = doc.coverPage;
  const headers = { "cache-control": "public, max-age=600, s-maxage=3600" };
  // a finished cover the author made, or a photo the author wants shown alone: the preview is that image, whole, nothing drawn over it
  const plain = cover?.style === "custom" || (!!cover?.plain && cover.style !== "type" && cover.style !== "index");
  if (plain && cover?.image?.src) {
    const own = await uploadedImage(cover.image.src, ex.id, true);
    if (own) {
      return new ImageResponse(
        // eslint-disable-next-line @next/next/no-img-element
        <div style={{ display: "flex", width: "100%", height: "100%" }}><img src={own} alt="" width={OG_SIZE.width} height={OG_SIZE.height} /></div>,
        { ...OG_SIZE, headers },
      );
    }
  }
  const face = cardCover(cover, ex.number);
  if (face.style === "search" || face.style === "swatch") return templateImage(ex, doc, face, headers);
  // the same choice the templates make: the author's photo when there is one, otherwise the typographic cover
  const uploaded = cover?.style !== "type" && cover?.style !== "index" && cover?.image?.src ? await uploadedImage(cover.image.src, ex.id) : null;
  const hero = ex.items[0]?.work;
  const title = doc.title || "Untitled";
  const n = doc.items.length;
  const count = `${n} ${n === 1 ? "work" : "works"}`;
  // a small picture of the first work for the typographic card (never an address typed into the document)
  const thumb = uploaded ? null : hero?.artwork?.url ? await remoteImage(hero.artwork.url) : null;

  const f = coverFace(doc);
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
  return new ImageResponse(body, { ...OG_SIZE, fonts: fonts.length ? fonts : undefined, headers });
}

/** Shown for a link to a draft or a missing curation: the wordmark only, nothing about the draft. */
export function fallbackOgImage(): ImageResponse {
  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%", background: "#1c4286", color: "#fff", alignItems: "flex-end", padding: "56px 64px", fontSize: 120 }}>Lecta</div>,
    OG_SIZE,
  );
}

/**
 * The search and swatch covers at the preview size. The card is square, the preview wide, so the layout turns:
 * search keeps its field across the top with the title under it; swatch puts the colour chip on the left half and the
 * band with the code, title and curator on the right, like a colour reference card on its side.
 */
async function templateImage(ex: ExhibitionView, doc: ReturnType<typeof curationView>, face: ReturnType<typeof cardCover>, headers: Record<string, string>) {
  const dark = face.mode === "dark";
  const theme = coverTheme(ex.number, ex.items.slice(0, 3).map((item) => item.work));
  const color = cardColour(face, recommendColours([...theme.chips, theme.hex]), ex.number);
  const title = doc.title || "Untitled";
  const n = doc.items.length;
  const bg = dark ? "#121212" : "#ffffff", fg = dark ? "#f2f1ed" : "#111111", wk = dark ? "#8f8d86" : "#8a8882", hair = dark ? "#2b2b2a" : "#e7e4df";
  const code = colourLabel(color);
  const text = `${title}${doc.curator}LECTA Lecta CURATION Curated by CURATED BY works WORKS ${code.hex}${code.name} 0123456789`;
  const fonts = (await Promise.all([googleFont("Hahmlet", 400, text), googleFont("Barlow", 500, text), googleFont("Barlow", 700, text), googleFont("IBM Plex Sans KR", 500, text)]))
    .filter((x): x is Font => !!x);
  const label = { display: "flex", fontFamily: `"Barlow", "IBM Plex Sans KR"`, fontSize: 20, letterSpacing: 3, textTransform: "uppercase" as const, color: wk };
  const curator = doc.curator ? (
    <div style={{ display: "flex", alignItems: "baseline", gap: 14, fontFamily: `"IBM Plex Sans KR"`, fontSize: 26, color: fg }}>
      <span style={label}>Curated by</span><span>{doc.curator}</span>
    </div>
  ) : <div style={{ display: "flex" }} />;
  const titleStyle = (px: number) => ({ display: "flex", flexWrap: "wrap" as const, wordBreak: "keep-all" as const, fontFamily: `"Hahmlet", "IBM Plex Sans KR"`, fontSize: px, lineHeight: 1.14, letterSpacing: -0.02 * px, color: fg });
  const count = `${n} ${n === 1 ? "work" : "works"}`;
  let body;
  if (face.style === "search") {
    // box 1104 x 330 px; the steps are in cqw of a square card, so scale them to the preview height
    const px = fitTitle(title, TITLE_STEPS.search.map((x) => x * 1.3), 1104 / 6.3, 330 / 6.3, 0.12) * 6.3;
    body = (
      <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", padding: "48px 48px", background: bg, color: fg, border: dark ? "none" : `2px solid ${hair}` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20, height: 70, borderBottom: `3px solid ${fg}` }}>
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke={fg} strokeWidth="1.6"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" /></svg>
          <div style={{ ...label, flex: 1 }}>Lecta</div>
        </div>
        <div style={{ display: "flex", flex: 1, alignItems: "center", paddingTop: 16 }}>
          <div style={titleStyle(px)}>{title}<span style={{ display: "flex", width: Math.max(3, px * 0.05), height: px * 0.92, marginLeft: px * 0.07, background: caretColour(color, dark), alignSelf: "flex-end", marginBottom: px * 0.14 }} /></div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", paddingTop: 18, borderTop: `1px solid ${hair}`, marginBottom: 28 }}>
          <span style={label}>Curation</span><span style={label}>{count}</span>
        </div>
        {curator}
      </div>
    );
  } else {
    const px = fitTitle(title, TITLE_STEPS.swatch.map((x) => x * 1.6), 504 / 6.3, 300 / 6.3) * 6.3;
    const inset = dark ? 0 : 24;
    body = (
      <div style={{ display: "flex", width: "100%", height: "100%", background: bg, color: fg, padding: inset, border: dark ? "none" : `2px solid ${hair}` }}>
        <div style={{ display: "flex", width: 600 - inset * 1.5, height: "100%", background: color }} />
        <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: dark ? "56px 48px 48px" : "32px 24px 24px 48px" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 16, fontFamily: `"Barlow"`, fontWeight: 700, fontSize: 24, letterSpacing: 3, color: fg }}>
            {`LECTA ${code.hex.slice(1)}`}{code.name ? <span style={{ ...label, fontWeight: 500, letterSpacing: 1 }}>{code.name}</span> : null}
          </div>
          <div style={{ display: "flex", flex: 1, alignItems: "flex-start", paddingTop: 40 }}><div style={titleStyle(px)}>{title}</div></div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>{curator}<span style={label}>{count}</span></div>
        </div>
      </div>
    );
  }
  return new ImageResponse(body, { ...OG_SIZE, fonts, headers });
}
