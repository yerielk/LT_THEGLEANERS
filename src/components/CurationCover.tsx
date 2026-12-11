import type { CoverWork } from "./WorkCover";
import { cardCover, type CoverLike } from "@/lib/curation/card-cover";
import type { CurationCard } from "@/lib/curation/document";
import { PosterCard } from "./PosterCard";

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
 * A curation's card where curations are gathered: the poster card the curator set in the editor (list, rebus or
 * specimen, see lecta-card.js), or the uploaded cover photo when they chose the photo card. Curator and Lecta stay
 * off the card; they belong to the cover inside the curation.
 */
export function CurationCover({ number, title, works, cover, card, subtitle, curator, className = "" }: {
  number: number; title: string; works?: HungWork[]; cover?: CoverLike; card?: CurationCard | null; subtitle?: string | null; curator?: string | null; className?: string;
}) {
  const displayTitle = curationDisplayTitle(title);
  const list = works ?? [];
  const label = `${displayTitle}${curator ? `, curated by ${curator}` : ""}`;
  const face = cardCover(cover);
  if (card?.style === "photo" && face.image) {
    return <div className={`curation-cover curation-mag cc-photo ${className}`} role="img" aria-label={label}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="cc-bg" src={face.image} alt="" loading="lazy" decoding="async" />
    </div>;
  }
  return <PosterCard className={`curation-cover-poster ${className}`} number={number} title={displayTitle} subtitle={subtitle} label={label}
    works={list.map((i) => ({ title: i.work.title, medium: i.work.medium }))} card={card} />;
}
