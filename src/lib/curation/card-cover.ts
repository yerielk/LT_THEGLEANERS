/**
 * What a curation card shows, read from the curation's own cover setting so the card matches the cover readers see:
 * the author's finished cover image as it is (custom), the uploaded photo for the photo covers, the search or swatch
 * cover in white or dark with its colour, otherwise the typographic cover. Safe to import from client components.
 */
export interface CardCover {
  style: "type" | "photo" | "custom" | "search" | "swatch";
  image: string | null;
  /** search and swatch only */
  mode?: "light" | "dark";
  /** search and swatch only: the author's colour code, or null to recommend one from the works */
  color?: string | null;
}

export type CoverLike = {
  style?: string | null; plain?: boolean | null; mode?: string | null; color?: string | null;
  image?: { src?: string | null } | null;
} | null | undefined;

/** Styles that are type only: an uploaded photo is kept for later but never shown on them. */
const TYPE_ONLY = new Set(["type", "index", "search", "swatch"]);

export function cardCover(cover: CoverLike): CardCover {
  const style = cover?.style ?? null;
  if (style === "search" || style === "swatch") {
    const color = typeof cover?.color === "string" && /^#[0-9a-fA-F]{6}$/.test(cover.color) ? cover.color : null;
    return { style, image: null, mode: cover?.mode === "dark" ? "dark" : "light", color };
  }
  const src = cover?.image?.src || null;
  if (src && style === "custom") return { style: "custom", image: src };
  // the author asked for the photo alone outside: shown like a finished cover, nothing over it
  if (src && cover?.plain && !TYPE_ONLY.has(style ?? "")) return { style: "custom", image: src };
  const photo = !!src && !TYPE_ONLY.has(style ?? "");
  return photo ? { style: "photo", image: src } : { style: "type", image: null };
}
