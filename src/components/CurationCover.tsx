import type { CSSProperties, ReactNode } from "react";
import { wallFor } from "@/lib/design";
import { coverTheme } from "@/lib/curation/cover-theme";
import { WorkImage } from "./WorkImage";
import type { CoverWork } from "./WorkCover";
import { cardCover, type CoverLike } from "@/lib/curation/card-cover";
import { CoverReceipt } from "./CoverReceipt";
import { caretColour, colourLabel, recommendColours } from "@/lib/curation/material";
import { TITLE_STEPS, fitTitle } from "@/lib/curation/title-fit";

/** Latin runs inside a Hangul title are set in their own face (.lat); the Hangul stays as it is. */
export function mixLatin(text: string) {
  return text.split(/([A-Za-z0-9][A-Za-z0-9 .,'’&:()\-]*[A-Za-z0-9.)]|[A-Za-z0-9])/).map((part, i) =>
    i % 2 ? <span key={i} className="lat">{part}</span> : part);
}

const SEARCH_ICON = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" /></svg>;

/**
 * The search and swatch cards. Search: a quiet search field, the title typed in below it with a caret blinking in the
 * cover colour, the result count and the curator at the foot. Swatch: a colour reference card, the chip on top and a
 * band with the colour code and name, the title, the curator and the count. White or dark.
 */
function TemplateCard({ kind, mode, color, title, count, curator, cls, style, label, slip }: {
  kind: "search" | "swatch"; mode: "light" | "dark"; color: string; title: string; count: number; curator?: string | null;
  cls: string; style: CSSProperties; label: string; slip: ReactNode;
}) {
  const dark = mode === "dark";
  const cur = curator ? <p className="cs-cur"><span className="cs-cb">Curated by</span>{mixLatin(curator)}</p> : null;
  if (kind === "search") {
    const fs = fitTitle(title, TITLE_STEPS.search, 84, 53, 0.12);
    return <div className={`curation-cover curation-mag cc-search cs-${mode} ${cls}`} style={{ ...style, "--c": caretColour(color, dark), "--fs": `${fs}cqw` } as CSSProperties} role="img" aria-label={label}>
      <div className="cs-field" aria-hidden>{SEARCH_ICON}<span className="cs-q">Lecta</span><span className="cs-k">↵</span></div>
      <div className="cs-box"><span className="cs-ttl">{mixLatin(title)}<span className="cs-caret" aria-hidden /></span></div>
      <p className="cs-res" aria-hidden><span>Curation</span><span><b>{count}</b> {count === 1 ? "work" : "works"}</span></p>
      {cur}
      {slip}
    </div>;
  }
  const code = colourLabel(color);
  const fs = fitTitle(title, TITLE_STEPS.swatch, 84, dark ? 26 : 23);
  return <div className={`curation-cover curation-mag cc-swatch cs-${mode} ${cls}`} style={{ ...style, "--c": color, "--fs": `${fs}cqw` } as CSSProperties} role="img" aria-label={label}>
    <span className="cs-chip" aria-hidden />
    <p className="cs-code" aria-hidden>LECTA {code.hex.slice(1)}{code.name && <span>{code.name}</span>}</p>
    <div className="cs-box"><span className="cs-ttl">{mixLatin(title)}</span></div>
    {cur}
    <p className="cs-n" aria-hidden>{count} {count === 1 ? "work" : "works"}</p>
    {slip}
  </div>;
}

export function curationDisplayTitle(title: string | null | undefined) {
  return typeof title === "string" && title.trim() && title.trim().toLowerCase() !== "undefined"
    ? title.trim()
    : "Untitled curation";
}

/** Shared curation identity used by the exhibition entrance wall and compact cover views. */
export function CurationIdentity({ number, title, description, status, headingAs = "h1" }: {
  number: number;
  title: string;
  description?: string | null;
  status?: string;
  headingAs?: "h1" | "span";
}) {
  const Heading = headingAs;
  const displayTitle = curationDisplayTitle(title);
  return <>
    <span className="room-no">
      <span className="nobr">Room {String(number).padStart(2, "0")}</span>
      {status && <> / <span className="nobr">{status}</span></>}
    </span>
    <div>
      <Heading className="room-title">{displayTitle}</Heading>
      {description && <p className="standfirst">{description}</p>}
    </div>
  </>;
}

type HungWork = { workId: string; work: CoverWork & { id?: string } };

/**
 * A curation's card is a small copy of its cover page: the typographic cover (title set large on pale paper, the
 * first work's picture in the lower right) or, when the author uploaded a photo for a photo cover, that photo with
 * the title over it, or for a custom cover the author's finished image as it is. Pass the curation's coverPage;
 * without one the card is typographic.
 */
export function CurationCover({ number, title, works, cover, curator, receipt = false, className = "" }: {
  number: number; title: string; works?: HungWork[]; cover?: CoverLike; curator?: string | null;
  /** Show the works as a receipt over the blurred cover on hover (1:1 cards on the home page). */
  receipt?: boolean; className?: string;
}) {
  const displayTitle = curationDisplayTitle(title);
  const list = works ?? [];
  const face = cardCover(cover);
  const theme = list.length ? coverTheme(number, list.slice(0, 3).map((item) => item.work)) : wallFor(number);
  const style = { "--room": theme.hex, "--room-ink": theme.ink } as CSSProperties;
  const label = `${displayTitle}${curator ? `, curated by ${curator}` : ""}`;
  const len = [...displayTitle].reduce((n, c) => n + (/[ㄱ-힣]/.test(c) ? 1.6 : 1), 0);
  const size = len <= 8 ? "xl" : len <= 16 ? "lg" : len <= 30 ? "md" : "sm";
  const hero = list.find((item) => item.work.artwork)?.work.artwork ?? null;
  const hk = /[ㄱ-힣]/.test(displayTitle) ? " hk" : "";
  const tags = <span className="cc-tags" aria-hidden><span>Lecta</span><span>{list.length} works</span></span>;
  const slip = receipt && list.length > 0
    ? <CoverReceipt number={number} title={displayTitle} curator={curator} works={list.map((item) => item.work)} />
    : null;
  const cls = slip ? `${className} has-receipt`.trim() : className;
  if (face.style === "search" || face.style === "swatch") {
    const color = face.color ?? recommendColours([...("chips" in theme ? theme.chips : []), theme.hex])[0].hex;
    return <TemplateCard kind={face.style} mode={face.mode ?? "light"} color={color} title={displayTitle} count={list.length}
      curator={curator} cls={cls} style={style} label={label} slip={slip} />;
  }
  if (face.style === "custom" && face.image) {
    // the author's own finished cover: shown whole, nothing laid over it
    return <div className={`curation-cover curation-mag cc-custom ${cls}`} style={style} role="img" aria-label={label}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="cc-own" src={face.image} alt="" loading="lazy" decoding="async" />
      {slip}
    </div>;
  }
  if (face.style === "photo" && face.image) {
    return <div className={`curation-cover curation-mag cc-photo ${cls}`} style={style} role="img" aria-label={label}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="cc-bg" src={face.image} alt="" loading="lazy" decoding="async" />
      {tags}
      <span className={`cc-title${hk}`} data-size={size}>{displayTitle}</span>
      {slip}
    </div>;
  }
  return <div className={`curation-cover curation-mag cc-type ${cls}`} style={style} role="img" aria-label={label}>
    {tags}
    <span className={`cc-title${hk}`} data-size={size}>{displayTitle}</span>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {hero && <img className="cc-hero" src={hero.url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" style={{ aspectRatio: `${hero.width} / ${hero.height}` }} />}
    {slip}
  </div>;
}
