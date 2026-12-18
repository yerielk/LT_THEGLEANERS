/**
 * What a curation card shows where curations are gathered (home, search, my page) and in the link preview.
 * With an uploaded photo: the photo (with the title, or alone when the author asked for that), or the author's own
 * finished cover (custom). Without one the card is always the search or the swatch cover, whatever the cover page
 * inside is: the cover page's own search or swatch when it is one, otherwise the author's pick for outside (outer),
 * otherwise one of the two by the curation's number so neighbouring cards differ. White or dark (mode) and the colour
 * (color, unset: recommended from the works) are shared with the cover page. Safe to import from client components.
 */
export interface CardCover {
  style: "photo" | "custom" | "search" | "swatch";
  image: string | null;
  /** search and swatch only */
  mode?: "light" | "dark";
  /** search and swatch only: the author's colour code, or null to recommend one from the works */
  color?: string | null;
}

export type CoverLike = {
  style?: string | null; plain?: boolean | null; mode?: string | null; color?: string | null; outer?: string | null;
  image?: { src?: string | null } | null;
} | null | undefined;

export const defaultTemplate = (number: number): "search" | "swatch" => (Math.abs(number | 0) % 2 ? "search" : "swatch");

/** Cover page styles that are type only: an uploaded photo is kept for later but never shown on their card. */
const TYPE_ONLY = new Set(["type", "index", "search", "swatch"]);
const isTemplate = (v: unknown): v is "search" | "swatch" => v === "search" || v === "swatch";

export function cardCover(cover: CoverLike, number = 0): CardCover {
  const style = cover?.style ?? null;
  const src = cover?.image?.src || null;
  if (src && style === "custom") return { style: "custom", image: src };
  if (src && !TYPE_ONLY.has(style ?? "")) {
    // the author asked for the photo alone outside: shown like a finished cover, nothing over it
    return cover?.plain ? { style: "custom", image: src } : { style: "photo", image: src };
  }
  const color = typeof cover?.color === "string" && /^#[0-9a-fA-F]{6}$/.test(cover.color) ? cover.color : null;
  const kind = isTemplate(style) ? style : isTemplate(cover?.outer) ? cover.outer : defaultTemplate(number);
  return { style: kind, image: null, mode: cover?.mode === "dark" ? "dark" : "light", color };
}
